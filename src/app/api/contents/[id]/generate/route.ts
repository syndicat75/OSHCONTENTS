import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { generateText } from "@/server/ai/openai";
import { assertCanEdit } from "@/server/webtoon";
import { loadContent, topicContextFor } from "@/server/content";
import { eduKnowledge, verifyEduCases, verifyEduLaws } from "@/server/education";
import { detectHighRisk } from "@/lib/privacy/anonymize";
import { parseJsonOutput } from "@/lib/webtoon/ai-schemas";
import {
  EDUCATION_JSON_SCHEMA,
  EducationSchema,
  normalizeMaterial,
  normalizeQuiz,
  PREFACE_JSON_SCHEMA,
  PrefaceSchema,
  QUIZ_JSON_SCHEMA,
  QuizSchema,
  TBM_JSON_SCHEMA,
  TbmSchema,
} from "@/lib/content/edu-schemas";
import { sectionsToText, contentSections } from "@/lib/content/text";
import { EDU_DIFFICULTIES, EDU_METHODS, eduTypeLabel, SLIDE_LAYOUTS, type EducationMaterial } from "@/lib/domain/education";
import type { ContentItem } from "@/lib/domain/content";
import { ACCIDENT_TYPES, INDUSTRIES, labelOf } from "@/lib/domain/constants";

export const maxDuration = 300;

const Body = z.object({
  mode: z.enum(["create", "revise"]),
  instruction: z.string().trim().max(2000).optional(),
  /** 화면에서 고친 현재 내용(수정 지시의 기준) */
  current: z.unknown().optional(),
  confirm: z.literal(true),
  force: z.boolean().optional(),
});

const COMMON = `- 한국 산업현장 근로자가 이해하기 쉬운 한국어로 작성하세요.
- 법령 조문 번호·시행일·통계·사고 사실은 제공된 자료에 있는 경우에만 사용하고, 없으면 비워 두거나 "확인 필요"로 표시하세요. 추측해서 만들지 마세요.
- 법적 의무사항과 권고사항을 구분하세요(권고는 "권장"으로 표현).
- 실명·실제 회사명·연락처를 만들지 마세요.
- [현장에 없는 설비·작업]에 적힌 설비·작업은 교육 내용에서 빼거나 현장에 있는 것으로 바꾸세요.`;

const EDU_INSTRUCTIONS = `당신은 산업안전보건 교육 전문 강사이자 교안 설계자입니다. 주어진 설정으로 실제 교육에 쓸 교육자료 전체를 JSON으로 작성합니다.
- slides: 요청한 슬라이드 수(±2) 안에서 구성하고 첫 장은 layout=cover입니다. layout 종류: ${SLIDE_LAYOUTS.map((l) => `${l.value}(${l.label})`).join(", ")}.
  · 본문(bullets)은 슬라이드에 표시할 짧은 핵심 문장 3~6개(각 40자 이내)입니다.
  · notes는 강사가 실제로 말할 상세 설명(4~8문장)으로, 슬라이드 본문과 겹치지 않게 사례·이유·질문을 덧붙이세요.
  · minutes는 각 슬라이드 진행 시간(분)이며, slides의 minutes 합계 + activities의 minutes 합계가 교육시간과 같아야 합니다(교육시간을 채울 분량으로 작성).
  · table layout이면 table.headers·rows를 채우고, 아니면 headers·rows를 빈 배열로 두세요.
  · imagePrompt는 그 슬라이드 이미지 장면(업종에 맞는 현장, 올바른 개인보호구 착용 상태를 구체적으로, 글자·로고 없이). 이미지가 필요 없으면 빈 문자열.
  · hazards·compare·risk·case·law·quiz·activity·summary layout은 아래 해당 배열의 내용을 보여 주는 슬라이드입니다. 해당 배열을 반드시 채우세요.
- hazards: 유해·위험요인과 원인, likelihood(가능성·빈도 1~5), severity(중대성·강도 1~4), 위험성 감소대책(controls). 위험성평가 교육이면 risk 슬라이드를 꼭 넣으세요.
- comparisons: 같은 작업 상황의 불안전한 작업방법(wrong)과 올바른 작업방법(right) 비교 2~4건.
- cases: [재해사례 DB]에 있는 사례만 caseId와 함께 요약하세요. 목록에 없으면 실제 사례를 만들지 말고, 필요하면 caseId="" 인 가상 예시 1건(제목에 [가상 예시])만 작성하세요.
- laws: lawName, article, summary(요지), obligation(mandatory=법적 의무, recommended=권고), appliesTo(적용대상), effectiveAt(시행일, 모르면 빈 문자열). 검증된 조문 목록에 없는 조문 번호는 추측하지 말고 article을 빈 문자열로 두세요.
- mcq: 객관식 5문항 내외(choices 4개, answer는 0부터 시작하는 정답 번호, explanation 해설), ox: OX 5문항 내외.
- activities: 실습 또는 토론 활동 1~2개(진행 방법 guide, 질문 questions, 소요 minutes).
- lessonPlan: 학습목표, 준비물, 시간 계획표(timeline: 분·활동·방법). instructorGuide: 강사 진행 요령.
- summary: 교육 핵심 요약 3~6개. handout: 근로자 배포용 1쪽 요약(points 핵심, dos 해야 할 것, donts 하지 말 것, emergency 비상시 조치).
- AI는 법정 교육시간·교육내용 충족 여부를 확정할 수 없습니다. 그런 단정 문구를 쓰지 마세요.
${COMMON}`;

const TBM_INSTRUCTIONS = `당신은 현장 관리감독자의 TBM(Tool Box Meeting, 작업 전 안전점검 회의) 진행을 돕는 안전관리자입니다. 주어진 작업 정보로 A4 1쪽 TBM 자료를 JSON으로 작성합니다.
- 항목: hazards(주요 유해·위험요인), checks(작업 전 확인사항), controls(위험성 감소대책), ppe(개인보호구 착용사항), emergency(비상시 조치사항), discussion(근로자에게 물어볼 토의사항), keyMessage(핵심 안전 메시지 한 문장, 30자 이내).
- 항목별 개수: 3분 TBM은 2~3개, 5분은 3~5개, 10분은 4~6개. 각 항목은 35자 이내의 짧은 문장.
- script: 진행 대본을 시간 구간별로(예: "0:00~1:00") 나누어, 리더가 그대로 읽을 수 있는 말투로 작성하세요. 구간 합계가 TBM 시간과 같아야 합니다.
- 장비·작업에 맞는 보호구를 구체적으로(예: 안전대 체결 위치, 턱끈 체결) 쓰세요.
${COMMON}`;

const QUIZ_INSTRUCTIONS = `당신은 산업안전보건 교육 평가문항 출제자입니다. 주어진 주제와 자료로 문제를 JSON으로 작성합니다.
- mcq: 요청한 개수의 객관식(choices 4개, 정답은 1개, answer는 0부터 시작하는 정답 번호, explanation에 해설과 근거). 오답 선택지도 그럴듯하게 만드세요.
- ox: 요청한 개수의 OX 문항(answer true=O, false=X, explanation 해설).
- 법령 조문 번호를 묻는 문제는 제공된 자료에 조문이 있을 때만 출제하세요. 난이도에 맞추고, 같은 내용을 반복하지 마세요.
${COMMON}`;

const PREFACE_INSTRUCTIONS = `당신은 기업 안전보건 전자책 편집자입니다. 책 정보와 목차를 바탕으로 머리말(preface)을 400~800자로 작성합니다.
- 발간 목적, 활용 방법, 독자에게 전하는 안전 메시지를 담고, 통계·수치·사고 사실을 새로 만들지 마세요.
- 발행기관 명의의 정중한 문체로 작성하고, 서명 줄은 넣지 마세요.`;

async function educationSource(s: Parameters<typeof loadContent>[0], id: string | null): Promise<string> {
  if (!id) return "";
  try {
    const e = await loadContent(s, id);
    if (e.kind !== "education" || !e.copy) return "";
    return `[연결한 교육자료: ${e.basics.title}]\n${sectionsToText(contentSections(e)).slice(0, 6000)}`;
  } catch {
    return "";
  }
}

function eduBasicsLines(c: Extract<ContentItem, { kind: "education" }>): string[] {
  const b = c.basics;
  return [
    `[교육명] ${b.title}`,
    `[교육 종류] ${eduTypeLabel(b)}`,
    `[교육 대상] ${b.audience}`,
    `[교육시간] ${b.durationMin}분 (slides minutes + activities minutes 합계를 이 시간에 맞출 것)`,
    `[슬라이드 수] ${b.slideCount}장 내외`,
    b.purpose && `[교육 목적] ${b.purpose}`,
    b.topic && `[교육 주제] ${b.topic}`,
    b.industry && `[업종] ${labelOf(INDUSTRIES, b.industry)}`,
    b.accidentType && `[재해 유형] ${labelOf(ACCIDENT_TYPES, b.accidentType)}`,
    `[난이도] ${labelOf(EDU_DIFFICULTIES, b.difficulty)}`,
    `[교육 방식] ${labelOf(EDU_METHODS, b.method)}`,
    b.lawsNote && `[관련 법령(사용자 입력, 원문 확인 필요)] ${b.lawsNote}`,
    b.excluded && `[현장에 없는 설비·작업(제외 또는 대체)] ${b.excluded}`,
    b.references && `[첨부 참고자료(익명화됨)]\n${b.references.slice(0, 12000)}`,
  ].filter(Boolean) as string[];
}

/** 교육자료·TBM·퀴즈·전자책 머리말 AI 생성/수정. 결과는 '제안'으로 반환하고 적용은 사용자가 결정 */
export const POST = handler(async (req: Request, ctx: RouteContext<"/api/contents/[id]/generate">) => {
  const s = await requirePermission(req, "ai.generate");
  const { id } = await ctx.params;
  const c = await loadContent(s, id);
  assertCanEdit(s, c.ownerId);
  const body = Body.parse(await readJson(req));
  if (body.mode === "revise" && !body.instruction) throw new ApiError(400, "REVISE_INPUT_MISSING", "수정 지시를 입력하세요.", "예: '사례 슬라이드를 1장 더 늘려 주세요'");
  const topic = await topicContextFor(s, c.projectId);

  let instructions: string;
  let context: string;
  let schema: { name: string; schema: Record<string, unknown> };
  let maxOutputTokens: number;
  let current: unknown = null;
  let knowledge: Awaited<ReturnType<typeof eduKnowledge>> | null = null;

  if (c.kind === "education") {
    const b = c.basics;
    knowledge = await eduKnowledge(s, { caseIds: b.caseIds ?? [], industry: b.industry, accidentType: b.accidentType });
    instructions = EDU_INSTRUCTIONS;
    context = [...eduBasicsLines(c), topic, knowledge.text].filter(Boolean).join("\n\n");
    schema = { name: "education_material", schema: EDUCATION_JSON_SCHEMA };
    maxOutputTokens = Math.min(28000, 6000 + b.slideCount * 800);
    current = body.current ? EducationSchema.parse(body.current) : c.copy;
  } else if (c.kind === "tbm") {
    const b = c.basics;
    knowledge = await eduKnowledge(s, { caseIds: [], industry: b.industry, accidentType: b.accidentType, maxCases: 1 });
    instructions = TBM_INSTRUCTIONS;
    context = [
      `[TBM 시간] ${b.durationMin}분`,
      `[작업명] ${b.workName}`,
      `[작업 내용] ${b.workContent}`,
      b.location && `[작업 장소] ${b.location}`,
      b.equipment && `[사용 장비·설비] ${b.equipment}`,
      b.industry && `[업종] ${labelOf(INDUSTRIES, b.industry)}`,
      b.accidentType && `[주요 재해 유형] ${labelOf(ACCIDENT_TYPES, b.accidentType)}`,
      b.hazardsHint && `[현장에서 파악한 위험요인] ${b.hazardsHint}`,
      topic,
      await educationSource(s, b.educationId),
      knowledge.text,
    ]
      .filter(Boolean)
      .join("\n\n");
    schema = { name: "tbm_sheet", schema: TBM_JSON_SCHEMA };
    maxOutputTokens = 2500 + b.durationMin * 300;
    current = body.current ? TbmSchema.parse(body.current) : c.copy;
  } else if (c.kind === "quiz") {
    const b = c.basics;
    knowledge = await eduKnowledge(s, { caseIds: [], industry: b.industry, accidentType: b.accidentType, maxCases: 2 });
    instructions = QUIZ_INSTRUCTIONS;
    context = [
      `[퀴즈 제목] ${b.title}`,
      b.topic && `[주제] ${b.topic}`,
      `[대상] ${b.audience}`,
      `[난이도] ${labelOf(EDU_DIFFICULTIES, b.difficulty)}`,
      `[객관식 문항 수] ${b.mcqCount}개`,
      `[OX 문항 수] ${b.oxCount}개`,
      b.industry && `[업종] ${labelOf(INDUSTRIES, b.industry)}`,
      b.accidentType && `[재해 유형] ${labelOf(ACCIDENT_TYPES, b.accidentType)}`,
      topic,
      await educationSource(s, b.educationId),
      knowledge.text,
    ]
      .filter(Boolean)
      .join("\n\n");
    schema = { name: "quiz_set", schema: QUIZ_JSON_SCHEMA };
    maxOutputTokens = 1500 + (b.mcqCount + b.oxCount) * 350;
    current = body.current ? QuizSchema.parse(body.current) : c.copy;
  } else if (c.kind === "ebook") {
    const b = c.basics;
    instructions = PREFACE_INSTRUCTIONS;
    context = [
      `[책 제목] ${b.title}`,
      b.subtitle && `[부제목] ${b.subtitle}`,
      b.publisher && `[발행기관] ${b.publisher}`,
      `[구성 방식] ${b.mode === "image" ? "이미지 중심" : "텍스트 중심"}`,
      `[목차]\n${(c.copy?.chapters ?? []).map((ch, i) => `${i + 1}장 ${ch.title}: ${ch.items.map((x) => x.title).join(", ")}`).join("\n") || "(아직 없음)"}`,
    ]
      .filter(Boolean)
      .join("\n");
    schema = { name: "ebook_preface", schema: PREFACE_JSON_SCHEMA };
    maxOutputTokens = 1800;
    current = c.copy?.preface ? { preface: c.copy.preface } : null;
  } else {
    throw new ApiError(400, "UNSUPPORTED_KIND", "이 콘텐츠는 이 생성 기능을 지원하지 않습니다.");
  }

  let input = context;
  if (body.mode === "revise") {
    if (!current) throw new ApiError(400, "NO_CURRENT_COPY", "수정할 기존 내용이 없습니다.", "먼저 AI 생성 결과를 적용하세요.");
    input += `\n\n[현재 내용(JSON)]\n${JSON.stringify(current)}\n\n[수정 지시]\n${body.instruction}\n\n수정 지시를 반영하세요. 지시와 무관한 부분은 최대한 그대로 유지하세요.`;
  }
  if (detectHighRisk(input).length) {
    throw new ApiError(422, "PII_DETECTED", "입력 내용에 개인정보로 보이는 항목이 있어 전송을 차단했습니다.", "설정·참고자료·수정 지시에서 전화번호·이메일·주민번호 등을 제거하거나 익명화하세요.");
  }

  const r = await generateText(s, {
    feature: `${c.kind}.${c.kind === "ebook" ? "preface" : "generate"}${body.mode === "revise" ? "Revise" : ""}`,
    instructions,
    input,
    maxOutputTokens,
    projectId: c.projectId,
    force: body.force,
    jsonSchema: schema,
  });
  try {
    if (c.kind === "education") {
      const m = normalizeMaterial(parseJsonOutput(r.text, EducationSchema));
      const material: EducationMaterial = { ...m, laws: verifyEduLaws(m.laws, knowledge!.laws), cases: verifyEduCases(m.cases, knowledge!.cases) };
      return NextResponse.json({ result: material, model: r.model, cached: r.cached });
    }
    if (c.kind === "tbm") return NextResponse.json({ result: parseJsonOutput(r.text, TbmSchema), model: r.model, cached: r.cached });
    if (c.kind === "quiz") return NextResponse.json({ result: normalizeQuiz(parseJsonOutput(r.text, QuizSchema)), model: r.model, cached: r.cached });
    return NextResponse.json({ result: parseJsonOutput(r.text, PrefaceSchema), model: r.model, cached: r.cached });
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(502, "AI_OUTPUT_INVALID", `AI 결과를 해석하지 못했습니다: ${(e as Error).message}`, "다시 생성하세요. 반복되면 출력 토큰 한도나 모델 설정을 확인하세요.");
  }
});
