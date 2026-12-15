import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { ApiError, handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { generateImage } from "@/server/ai/image";
import { readOrgFile, saveBuffer } from "@/server/storage";
import { toApiPng } from "@/server/image-tools";
import { assertCanEdit, characterReferencePath, loadCharacter } from "@/server/webtoon";
import { detectHighRisk } from "@/lib/privacy/anonymize";
import { CHARACTER_VIEWS, WEBTOON_STYLES } from "@/lib/domain/webtoon";
import type { StoredFile } from "@/lib/domain/types";
import { characterDescriptor } from "@/lib/webtoon/prompt";

export const maxDuration = 300;

const VIEW_PROMPT: Record<string, string> = {
  front: "front view, upper body to knees, facing the viewer",
  side: "side profile view, full body",
  back: "back view, full body",
  full: "full body standing pose, front three-quarter view",
  expression: "expression sheet with 6 head shots in a grid: neutral, smiling, surprised, worried, angry, determined",
};

const Body = z.object({
  view: z.enum(CHARACTER_VIEWS.map((v) => v.value) as [string, ...string[]]),
  style: z.string().max(40),
  quality: z.enum(["low", "medium", "high"]),
  extra: z.string().trim().max(1000).optional(),
  confirmedEstimateUsd: z.number().min(0),
  force: z.boolean().optional(),
});

/** 캐릭터 참조 이미지 AI 생성(사용자 확인 후). 다른 시점 생성 시 기존 대표 이미지를 참조해 일관성 유지 */
export const POST = handler(async (req: Request, ctx: RouteContext<"/api/characters/[id]/image">) => {
  const s = await requirePermission(req, "ai.generate");
  const { id } = await ctx.params;
  const c = await loadCharacter(s, id);
  assertCanEdit(s, c.ownerId);
  const body = Body.parse(await readJson(req));
  const style = WEBTOON_STYLES.find((x) => x.value === body.style)?.prompt ?? WEBTOON_STYLES[0].prompt;
  const size = body.view === "full" || body.view === "side" || body.view === "back" ? "1024x1536" : "1024x1024";

  const refPath = characterReferencePath(c);
  const useRef = refPath && c.images?.[body.view as keyof typeof c.images]?.path !== refPath;
  const images = useRef ? [{ name: "ref.png", data: await toApiPng((await readOrgFile(s.orgId, refPath)).data, 1024) }] : [];
  const prompt = [
    `Character reference sheet for a Korean industrial safety webtoon. Art style: ${style}.`,
    `Character: ${characterDescriptor(c)}.`,
    `Pose/view: ${VIEW_PROMPT[body.view]}. Plain light gray background, even lighting, no props unless needed for the job.`,
    useRef ? "Keep exactly the same face, hairstyle, outfit, colors and PPE as the reference image." : "",
    body.extra ? `Additional: ${body.extra}` : "",
    "Do not draw any text, letters, logos or watermarks.",
  ]
    .filter(Boolean)
    .join("\n");
  if (detectHighRisk(prompt).length) {
    throw new ApiError(422, "PII_DETECTED", "캐릭터 설정에 개인정보로 보이는 항목이 있어 전송을 차단했습니다.", "전화번호·이메일 등을 제거하세요.");
  }

  const out = await generateImage<StoredFile>(s, {
    feature: "character.image",
    mode: "generate",
    prompt,
    size,
    quality: body.quality,
    images,
    projectId: null,
    confirmedEstimateUsd: body.confirmedEstimateUsd,
    force: body.force,
    idempotencyPayload: { characterId: c.id, view: body.view, refPath: useRef ? refPath : null },
    persist: async ({ data }) => {
      const file = await saveBuffer(`orgs/${s.orgId}/assets/characters/${c.id}/${body.view}_${Date.now()}.png`, data, "image/png", `${c.name}-${body.view}.png`);
      await adminDb()
        .collection("characters")
        .doc(c.id)
        .update({ [`images.${body.view}`]: file, updatedAt: FieldValue.serverTimestamp(), updatedBy: s.uid });
      return file;
    },
  });
  return NextResponse.json({ file: out.result, cached: out.cached, costUsd: out.costUsd, model: out.model });
});
