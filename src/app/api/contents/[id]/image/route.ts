import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { ApiError, handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { generateImage } from "@/server/ai/image";
import { readOrgFile, saveBuffer } from "@/server/storage";
import { imageSize, toApiPng } from "@/server/image-tools";
import { assertCanEdit, characterReferencePath } from "@/server/webtoon";
import { loadContent, loadContentCharacters } from "@/server/content";
import { detectHighRisk } from "@/lib/privacy/anonymize";
import { IMAGE_POLICY, characterDescriptor } from "@/lib/webtoon/prompt";
import { CARD_SIZES, DESIGN_STYLES, imageSizeFor, paperPx, type ContentImage } from "@/lib/domain/content";

export const maxDuration = 300;

const Body = z.object({
  /** 이미지를 넣을 대상: 포스터는 main, 카드뉴스·썸네일은 페이지 ID */
  target: z.string().min(1).max(100),
  prompt: z.string().trim().max(4000).optional(),
  quality: z.enum(["low", "medium", "high"]),
  useReferences: z.boolean().default(true),
  confirmedEstimateUsd: z.number().min(0),
  force: z.boolean().optional(),
});

/**
 * 포스터 대표 이미지·카드뉴스 페이지 이미지·홈페이지 썸네일 배경 생성.
 * 결과는 콘텐츠 이미지 목록에 추가만 하고, 디자인에 넣는 것은 사용자가 선택한다.
 * 회사 로고는 참조·생성에 사용하지 않는다(로고는 원본 이미지를 편집 레이어로만 삽입).
 */
export const POST = handler(async (req: Request, ctx: RouteContext<"/api/contents/[id]/image">) => {
  const s = await requirePermission(req, "ai.generate");
  const { id } = await ctx.params;
  const c = await loadContent(s, id);
  assertCanEdit(s, c.ownerId);
  const body = Body.parse(await readJson(req));

  let size;
  let basePrompt = body.prompt ?? "";
  let style = "";
  let characterIds: string[] = [];
  if (c.kind === "poster") {
    if (body.target !== "main") throw new ApiError(400, "INVALID_TARGET", "포스터 이미지 대상이 올바르지 않습니다.");
    const px = paperPx(c.basics);
    size = imageSizeFor(px.width, px.height);
    basePrompt ||= c.copy?.imagePrompt ?? "";
    style = DESIGN_STYLES.find((d) => d.value === c.basics.design)?.prompt ?? "";
    characterIds = c.basics.characterIds ?? [];
  } else if (c.kind === "cardnews") {
    const idx = c.pages.findIndex((p) => p.id === body.target);
    if (idx < 0) throw new ApiError(400, "INVALID_TARGET", "이미지를 넣을 페이지를 찾을 수 없습니다.", "페이지 구성을 먼저 적용하세요.");
    const cs = CARD_SIZES.find((x) => x.value === c.basics.size) ?? CARD_SIZES[1];
    size = imageSizeFor(cs.width, cs.height * 0.45);
    basePrompt ||= c.copy?.[idx]?.imagePrompt ?? "";
    style = DESIGN_STYLES.find((d) => d.value === c.basics.design)?.prompt ?? "";
    characterIds = c.basics.characterIds ?? [];
  } else if (c.kind === "education") {
    const idx = c.pages.findIndex((p) => p.id === body.target);
    if (idx < 0) throw new ApiError(400, "INVALID_TARGET", "이미지를 넣을 슬라이드를 찾을 수 없습니다.", "교육자료를 먼저 슬라이드로 구성하세요.");
    const slot = c.pages[idx].doc.layers.find((l) => l.slot === "image");
    size = slot ? imageSizeFor(slot.width, slot.height) : "1536x1024";
    basePrompt ||= c.copy?.slides[idx]?.imagePrompt ?? "";
    style = DESIGN_STYLES.find((d) => d.value === c.basics.design)?.prompt ?? "";
    basePrompt += basePrompt ? "\nShow correct personal protective equipment worn properly for this industry. Do not show equipment that is not part of this work." : "";
  } else if (c.kind === "ebook") {
    const page = c.pages.find((p) => p.id === body.target);
    if (!page) throw new ApiError(400, "INVALID_TARGET", "표지를 찾을 수 없습니다.", "표지 단계에서 표지를 먼저 만드세요.");
    const slot = page.doc.layers.find((l) => l.slot === "image");
    size = slot ? imageSizeFor(slot.width, slot.height) : imageSizeFor(page.doc.width, page.doc.height);
    basePrompt ||= `Book cover illustration for an occupational safety and health e-book titled "${c.basics.title}"`;
  } else if (c.kind === "publishing") {
    const page = c.pages.find((p) => p.id === body.target);
    if (!page) throw new ApiError(400, "INVALID_TARGET", "썸네일을 찾을 수 없습니다.");
    size = imageSizeFor(page.doc.width, page.doc.height);
    basePrompt ||= c.copy ? `Thumbnail background image for an occupational safety article: ${c.copy.title}` : "";
  } else {
    throw new ApiError(400, "IMAGE_NOT_SUPPORTED", "이 콘텐츠 유형은 AI 이미지 생성을 지원하지 않습니다.", "직접 촬영·제작한 이미지를 편집기에서 넣으세요.");
  }
  if (!basePrompt.trim()) throw new ApiError(400, "PROMPT_EMPTY", "이미지 설명(프롬프트)이 비어 있습니다.", "AI 문구를 먼저 생성하거나 이미지 설명을 직접 입력하세요.");

  const images: { name: string; data: Buffer }[] = [];
  const notes: string[] = [];
  let prompt = basePrompt.trim();
  if (body.useReferences && characterIds.length) {
    const chars = await loadContentCharacters(s, characterIds);
    for (const ch of chars.slice(0, 2)) {
      const p = characterReferencePath(ch);
      if (!p) continue;
      const f = await readOrgFile(s.orgId, p);
      images.push({ name: `ref${images.length + 1}.png`, data: await toApiPng(f.data, 1024) });
      notes.push(`#${images.length} character design of ${characterDescriptor(ch)}`);
    }
  }
  if (notes.length) prompt += `\nReference images: ${notes.join(", ")}. Keep the characters consistent with them.`;
  if (style) prompt += `\nStyle: ${style}.`;
  prompt += `\nLeave calm empty space for a title area. ${IMAGE_POLICY}`;
  if (detectHighRisk(prompt).length) {
    throw new ApiError(422, "PII_DETECTED", "프롬프트에 개인정보로 보이는 항목이 있어 전송을 차단했습니다.", "전화번호·이메일·주민번호 등을 제거하세요.");
  }

  const out = await generateImage<ContentImage>(s, {
    feature: `${c.kind}.image`,
    mode: "generate",
    prompt,
    size,
    quality: body.quality,
    images,
    projectId: c.projectId,
    confirmedEstimateUsd: body.confirmedEstimateUsd,
    force: body.force,
    idempotencyPayload: { contentId: c.id, target: body.target },
    persist: async ({ data, model, costUsd }) => {
      const dims = await imageSize(data);
      const file = await saveBuffer(`orgs/${s.orgId}/projects/${c.projectId}/contents/${c.id}/${Date.now()}_${body.target.replace(/[^\w-]/g, "")}.png`, data, "image/png", `${c.kind}-${body.target}.png`);
      const record: ContentImage = {
        id: randomUUID(),
        path: file.path,
        url: file.url,
        kind: "generate",
        target: body.target,
        prompt: basePrompt,
        model,
        quality: body.quality,
        size,
        width: dims.width,
        height: dims.height,
        costUsd,
        createdAt: new Date().toISOString(),
        createdBy: s.uid,
      };
      await adminDb()
        .collection("contents")
        .doc(c.id)
        .update({ images: FieldValue.arrayUnion(record), updatedAt: FieldValue.serverTimestamp(), updatedBy: s.uid });
      return record;
    },
  });
  return NextResponse.json({ image: out.result, cached: out.cached, costUsd: out.costUsd, model: out.model, references: images.length });
});
