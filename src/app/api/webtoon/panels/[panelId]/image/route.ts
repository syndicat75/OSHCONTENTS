import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { ApiError, handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { generateImage } from "@/server/ai/image";
import { readOrgFile, saveBuffer } from "@/server/storage";
import { compositeMasked, decodeDataUrl, imageSize, prepareMask, toApiPng } from "@/server/image-tools";
import { assertCanEdit, characterReferencePath, loadBackgrounds, loadCharacters, loadEpisode, loadPanel } from "@/server/webtoon";
import { detectHighRisk } from "@/lib/privacy/anonymize";
import { currentImage, formatSize, type PanelImage } from "@/lib/domain/webtoon";

export const maxDuration = 300;

const Body = z.object({
  mode: z.enum(["generate", "edit"]),
  quality: z.enum(["low", "medium", "high"]),
  /** 부분 수정 지시(edit) 또는 프롬프트 직접 지정(generate). 없으면 컷에 저장된 프롬프트 사용 */
  prompt: z.string().trim().max(4000).optional(),
  useReferences: z.boolean().default(true),
  referencePanelId: z.string().max(100).nullable().optional(),
  mask: z.string().max(6_000_000).optional(),
  confirmedEstimateUsd: z.number().min(0),
  force: z.boolean().optional(),
});

/**
 * STEP 6 컷 이미지 생성 / 마스크 기반 부분 수정.
 * - 생성 결과는 컷의 새 버전으로 추가(기존 버전 보존, 언제든 복원 가능)
 * - 부분 수정은 선택 영역 밖 픽셀을 원본으로 합성해 보존
 */
export const POST = handler(async (req: Request, ctx: RouteContext<"/api/webtoon/panels/[panelId]/image">) => {
  const s = await requirePermission(req, "ai.generate");
  const { panelId } = await ctx.params;
  const panel = await loadPanel(s, panelId);
  const ep = await loadEpisode(s, panel.episodeId);
  assertCanEdit(s, ep.ownerId);
  const body = Body.parse(await readJson(req));
  const size = formatSize(ep.basics.format);

  const images: { name: string; data: Buffer }[] = [];
  const refPaths: string[] = [];
  let prompt: string;
  let mask: Buffer | undefined;
  let alpha: Buffer | undefined;
  let base: { data: Buffer; width: number; height: number } | undefined;

  if (body.mode === "edit") {
    const cur = currentImage(panel);
    if (!cur) throw new ApiError(400, "NO_BASE_IMAGE", "수정할 컷 이미지가 없습니다.", "먼저 이미지를 생성하거나 업로드하세요.");
    if (!body.mask) throw new ApiError(400, "MASK_REQUIRED", "수정할 영역을 선택하세요.");
    if (!body.prompt) throw new ApiError(400, "EDIT_PROMPT_REQUIRED", "수정 내용을 입력하세요.", "예: '안전모를 노란색으로 바꿔 주세요'");
    const orig = await readOrgFile(s.orgId, cur.path);
    const dims = await imageSize(orig.data);
    base = { data: orig.data, ...dims };
    const [w, h] = size.split("x").map(Number);
    const baseForApi = await toApiPng(orig.data, Math.max(w, h));
    const apiDims = await imageSize(baseForApi);
    const prepared = await prepareMask(decodeDataUrl(body.mask), apiDims.width, apiDims.height);
    mask = prepared.png;
    // 합성용 알파는 원본 크기 기준
    alpha = (await prepareMask(decodeDataUrl(body.mask), dims.width, dims.height)).alpha;
    images.push({ name: "base.png", data: baseForApi });
    refPaths.push(cur.path);
    prompt = `Edit only the transparent masked area of the image. ${body.prompt}\nKeep the art style, characters and everything else unchanged. Do not add any text.`;
  } else {
    prompt = body.prompt || panel.prompt;
    if (!prompt?.trim()) throw new ApiError(400, "PROMPT_EMPTY", "이미지 프롬프트가 비어 있습니다.", "콘티에서 장면을 입력하거나 [프롬프트 자동 구성]을 실행하세요.");
    if (body.useReferences) {
      const [chars, bgs] = await Promise.all([
        loadCharacters(s.orgId, panel.characterIds ?? []),
        loadBackgrounds(s.orgId, panel.backgroundId ? [panel.backgroundId] : []),
      ]);
      const notes: string[] = [];
      for (const c of chars.slice(0, 3)) {
        const p = characterReferencePath(c);
        if (p) {
          refPaths.push(p);
          notes.push(`character design of ${c.name}`);
        }
      }
      const bgPath = bgs[0]?.file?.path;
      if (bgPath) {
        refPaths.push(bgPath);
        notes.push(`background location (${bgs[0].name})`);
      }
      if (body.referencePanelId) {
        const refPanel = await loadPanel(s, body.referencePanelId);
        const img = refPanel.episodeId === ep.id ? currentImage(refPanel) : null;
        if (img) {
          refPaths.push(img.path);
          notes.push("previous panel for visual continuity (same characters, colors and location)");
        }
      }
      for (const [i, p] of refPaths.entries()) {
        const f = await readOrgFile(s.orgId, p);
        images.push({ name: `ref${i + 1}.png`, data: await toApiPng(f.data, 1024) });
      }
      if (notes.length) prompt += `\nReference images: ${notes.map((n, i) => `#${i + 1} ${n}`).join(", ")}. Match them closely.`;
    }
  }
  if (detectHighRisk(prompt).length) {
    throw new ApiError(422, "PII_DETECTED", "프롬프트에 개인정보로 보이는 항목이 있어 전송을 차단했습니다.", "전화번호·이메일·주민번호 등을 제거하세요.");
  }

  const out = await generateImage<PanelImage>(s, {
    feature: body.mode === "edit" ? "webtoon.panelEdit" : "webtoon.panelImage",
    mode: body.mode,
    prompt,
    size,
    quality: body.quality,
    images,
    mask,
    projectId: ep.projectId,
    confirmedEstimateUsd: body.confirmedEstimateUsd,
    force: body.force,
    idempotencyPayload: { panelId: panel.id, refPaths, mask: body.mask ? body.mask.length + ":" + body.mask.slice(-64) : null },
    persist: async ({ data, model, costUsd }) => {
      let finalPng = data;
      let dims = await imageSize(data);
      if (body.mode === "edit" && base && alpha) {
        finalPng = await compositeMasked(base.data, data, alpha, base.width, base.height);
        dims = { width: base.width, height: base.height };
      }
      const id = randomUUID();
      const file = await saveBuffer(
        `orgs/${s.orgId}/projects/${ep.projectId}/webtoon/${ep.id}/${panel.id}/${Date.now()}_${body.mode}.png`,
        finalPng,
        "image/png",
        `panel-${panel.order + 1}-${body.mode}.png`,
      );
      const record: PanelImage = {
        id,
        path: file.path,
        url: file.url,
        kind: body.mode,
        prompt: body.mode === "edit" ? body.prompt ?? "" : prompt,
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
        .collection("webtoonPanels")
        .doc(panel.id)
        .update({ images: FieldValue.arrayUnion(record), currentImageId: id, updatedAt: FieldValue.serverTimestamp(), updatedBy: s.uid });
      return record;
    },
  });
  return NextResponse.json({ image: out.result, cached: out.cached, costUsd: out.costUsd, model: out.model, references: refPaths.length });
});
