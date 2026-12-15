import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { generateText } from "@/server/ai/openai";
import { detectHighRisk, FINDING_LABELS } from "@/lib/privacy/anonymize";
import { parseJsonOutput } from "@/lib/webtoon/ai-schemas";
import { CASE_EXTRACT_JSON_SCHEMA, CaseExtractSchema } from "@/lib/knowledge/ai-schemas";
import { ACCIDENT_TYPES, INDUSTRIES } from "@/lib/domain/constants";

export const maxDuration = 120;

const Body = z.object({
  text: z.string().trim().min(30, "추출할 자료가 너무 짧습니다(30자 이상).").max(30_000, "자료는 30,000자 이하로 줄여 주세요."),
  fileName: z.string().max(200).optional(),
  /** 사용자가 익명화 결과를 확인하고 외부 AI 전송에 동의함 */
  consent: z.literal(true),
  force: z.boolean().optional(),
});

const INSTRUCTIONS = `당신은 산업안전보건 재해조사 전문가입니다. 사고경위서·재발방지계획서(개인정보는 익명화됨)에서 재해사례 등록 양식 항목을 JSON으로 추출합니다.
반드시 지킬 규칙:
- 자료에 적힌 사실만 옮기세요. 자료에서 확인되지 않는 항목은 빈 문자열("") 또는 빈 배열([])로 두세요. 추측·일반론으로 채우지 마세요.
- occurredAt은 자료에 날짜가 명시된 경우에만 YYYY-MM-DD 형식으로, 연·월만 있으면 빈 문자열로 두고 unverifiedNotes에 적으세요.
- industry 값: ${INDUSTRIES.map((i) => `${i.value}(${i.label})`).join(", ")}, 해당 없으면 "".
- accidentType 값: ${ACCIDENT_TYPES.map((i) => `${i.value}(${i.label})`).join(", ")}, 판단 근거가 부족하면 "".
- directCauses(직접 원인), indirectCauses(간접 원인), rootCauses(근본 원인), humanFactors(인적), materialFactors(물적), managementFactors(관리적)는 자료에 근거가 있는 것만 나누어 적으세요.
- laws: 자료에 법령명·조문이 명시된 경우에만 그대로 적으세요. 조문 번호를 추측하지 마세요.
- unverifiedNotes: 자료가 모호하거나 서로 맞지 않는 부분, 확인이 필요한 사항.
- 익명화 토큰(근로자A, [주소] 등)은 그대로 유지하고 실명을 추정하지 마세요.
- 모든 값은 한국어로 작성하세요.`;

/** 사고경위서 → 재해사례 양식 AI 추출(제안). 저장은 사용자가 확인 후 직접 */
export const POST = handler(async (req: Request) => {
  const s = await requirePermission(req, "ai.generate");
  const body = Body.parse(await readJson(req));
  const risky = detectHighRisk(body.text);
  if (risky.length) {
    throw new ApiError(
      422,
      "PII_DETECTED",
      `개인정보로 보이는 항목이 남아 있어 전송을 차단했습니다: ${risky.map((r) => FINDING_LABELS[r]).join(", ")}`,
      "[자동 익명화]를 다시 실행하거나 해당 내용을 직접 지운 뒤 시도하세요.",
    );
  }
  const r = await generateText(s, {
    feature: "accident.extract",
    instructions: INSTRUCTIONS,
    input: `[자료 파일] ${body.fileName ?? "직접 입력"}\n[자료]\n${body.text}`,
    maxOutputTokens: 5000,
    force: body.force,
    jsonSchema: { name: "accident_case_extract", schema: CASE_EXTRACT_JSON_SCHEMA },
  });
  let out;
  try {
    out = parseJsonOutput(r.text, CaseExtractSchema);
  } catch (e) {
    throw new ApiError(502, "AI_OUTPUT_INVALID", `AI 추출 결과를 해석하지 못했습니다: ${(e as Error).message}`, "다시 시도하세요. 반복되면 모델 설정을 확인하세요.");
  }
  const { unverifiedNotes, ...fields } = out;
  // 날짜 형식이 아니면 비우고 확인 필요로 이동(임의 값 저장 방지)
  if (fields.occurredAt && !/^\d{4}-\d{2}-\d{2}$/.test(fields.occurredAt)) {
    unverifiedNotes.push(`발생일 표기 확인 필요: ${fields.occurredAt}`);
    fields.occurredAt = "";
  }
  return NextResponse.json({ fields, unverifiedNotes, model: r.model, cached: r.cached });
});
