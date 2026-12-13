import { NextResponse } from "next/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { ApiError, handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { generateText } from "@/server/ai/openai";
import { loadReviewTarget, mergeReview, ruleChecks } from "@/server/review";
import { parseJsonOutput } from "@/lib/webtoon/ai-schemas";
import { REVIEW_JSON_SCHEMA, ReviewOutputSchema } from "@/lib/knowledge/ai-schemas";
import { REVIEW_DISCLAIMER, REVIEW_ITEMS, REVIEW_VERDICTS, worstVerdict } from "@/lib/domain/safety";

export const maxDuration = 180;

const MAX_IMAGE_CHARS = 1_400_000; // data URL 1장 약 1MB 이하

const Body = z.object({
  projectId: z.string().min(1).max(100),
  /** 브라우저에서 렌더링한 검토용 이미지(JPEG data URL, 최대 4장) */
  images: z
    .array(
      z
        .string()
        .max(MAX_IMAGE_CHARS, "검토 이미지가 너무 큽니다.")
        .refine((u) => /^data:image\/(jpeg|png|webp);base64,/.test(u), "이미지 형식이 올바르지 않습니다."),
    )
    .max(4, "이미지는 최대 4장까지 검토할 수 있습니다.")
    .default([]),
  confirm: z.literal(true),
  force: z.boolean().optional(),
});

const INSTRUCTIONS = `당신은 산업안전보건 콘텐츠 검토 전문가입니다. 교육·홍보용 안전보건 콘텐츠를 아래 17개 항목으로 검토하고 JSON으로 답합니다.
항목 key: ${REVIEW_ITEMS.map((i) => `${i.key}(${i.label})`).join(", ")}
판정 verdict: ${REVIEW_VERDICTS.map((v) => `${v.value}(${v.label})`).join(", ")}
규칙:
- 모든 항목(17개)을 한 번씩 포함하세요. findings는 구체적인 근거(어느 문장·어느 컷/쪽)를 적고, suggestion은 사람이 직접 고칠 수 있는 개선안을 적으세요. 콘텐츠를 직접 다시 쓰지 마세요.
- 법령 정확성: 법령 DB 대조 결과와 검증 조문만 근거로 판단하고, 확인할 수 없는 조문은 "확인 필요" 또는 "전문가 검토 필요"로 판정하세요. 조문 내용을 추측해 단정하지 마세요.
- 의무/권고 구분: 법적 의무가 아닌 내용을 "반드시 법으로" 등으로 단정하면 수정 권장.
- 재해사례 사실관계: 원소스 자료와 다른 사실·과장된 표현을 찾으세요.
- 이미지가 제공된 경우에만 안전모·턱끈, 안전화·보호구, 기계·설비 구조, 이미지-설명 일치, 캐릭터 일관성을 이미지로 판단하세요. 이미지가 없으면 "확인 필요"로 두고 이유를 적으세요.
- 한글 오탈자는 실제 틀린 표기만 지적하세요.
- 사람의 생명·법적 책임과 관련해 판단이 어려우면 "전문가 검토 필요"를 사용하세요.
- summary: 전체 검토 요약 3~5문장. 한국어로 작성하세요.`;

/** AI 콘텐츠 검토 실행(결과는 서버가 기록, 콘텐츠는 수정하지 않음) */
export const POST = handler(async (req: Request) => {
  const s = await requirePermission(req, "review.run");
  const b = Body.parse(await readJson(req));
  const t = await loadReviewTarget(s, b.projectId);
  const rules = await ruleChecks(s, t, b.images.length);
  const input = [`[검토 대상] ${t.kind} — ${t.title}`, `[콘텐츠 내용]\n${t.text}`, rules.context, b.images.length ? `[첨부 이미지] ${b.images.length}장(순서대로 페이지/컷 렌더링)` : "[첨부 이미지] 없음"].filter(Boolean).join("\n\n");
  const r = await generateText(s, {
    feature: `review.${t.kind}`,
    instructions: INSTRUCTIONS,
    input,
    images: b.images,
    maxOutputTokens: 6000,
    projectId: t.projectId,
    force: b.force,
    jsonSchema: { name: "content_review", schema: REVIEW_JSON_SCHEMA },
  });
  let out;
  try {
    out = parseJsonOutput(r.text, ReviewOutputSchema);
  } catch (e) {
    throw new ApiError(502, "AI_OUTPUT_INVALID", `AI 검토 결과를 해석하지 못했습니다: ${(e as Error).message}`, "다시 시도하세요.");
  }
  const items = mergeReview(out.items, rules.items);
  const overall = worstVerdict(items.map((i) => i.verdict));
  const ref = adminDb().collection("reviewRecords").doc();
  await ref.set({
    orgId: s.orgId,
    projectId: t.projectId,
    target: { kind: t.kind, id: t.id, title: t.title },
    overall,
    summary: out.summary,
    items,
    imagesReviewed: b.images.length,
    model: r.model,
    costUsd: r.estimatedCostUsd,
    disclaimer: REVIEW_DISCLAIMER,
    decisions: {},
    createdBy: s.uid,
    createdByName: s.profile.displayName,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return NextResponse.json({ id: ref.id, overall, cached: r.cached });
});
