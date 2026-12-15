import { z } from "zod";
import { SLIDE_LAYOUTS, type EducationMaterial, type QuizSet, type TbmSheet } from "@/lib/domain/education";

/* 5단계 AI 구조화 출력 스키마 (OpenAI strict JSON Schema + 서버 측 zod 재검증) */

const str = { type: "string" } as const;
const int = { type: "integer" } as const;
const bool = { type: "boolean" } as const;
const strArr = { type: "array", items: str } as const;
const arr = (items: unknown) => ({ type: "array", items }) as const;
const obj = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties }) as const;

const LAYOUTS = SLIDE_LAYOUTS.map((l) => l.value);

const MCQ = obj({ question: str, choices: strArr, answer: int, explanation: str });
const OX = obj({ statement: str, answer: bool, explanation: str });

export const EDUCATION_JSON_SCHEMA = obj({
  lessonPlan: obj({ objectives: strArr, preparation: strArr, timeline: arr(obj({ minutes: int, activity: str, method: str })) }),
  instructorGuide: str,
  slides: arr(obj({ layout: { type: "string", enum: LAYOUTS }, title: str, bullets: strArr, notes: str, minutes: int, table: obj({ headers: strArr, rows: arr(strArr) }), imagePrompt: str })),
  hazards: arr(obj({ hazard: str, cause: str, likelihood: int, severity: int, controls: strArr })),
  comparisons: arr(obj({ situation: str, wrong: str, right: str })),
  cases: arr(obj({ title: str, summary: str, causes: strArr, lesson: str, caseId: str })),
  laws: arr(obj({ lawName: str, article: str, summary: str, obligation: { type: "string", enum: ["mandatory", "recommended"] }, appliesTo: str, effectiveAt: str })),
  mcq: arr(MCQ),
  ox: arr(OX),
  activities: arr(obj({ kind: { type: "string", enum: ["practice", "discussion"] }, title: str, minutes: int, guide: str, questions: strArr })),
  summary: strArr,
  handout: obj({ title: str, intro: str, points: strArr, dos: strArr, donts: strArr, emergency: str }),
});

const s = (n: number) => z.string().max(n);
const list = (n: number, len = 300) => z.array(z.string().max(len)).max(n);
const McqSchema = z.object({ question: s(400), choices: list(6, 200), answer: z.number().int(), explanation: s(600) });
const OxSchema = z.object({ statement: s(400), answer: z.boolean(), explanation: s(600) });

export const EducationSchema = z.object({
  lessonPlan: z.object({ objectives: list(10), preparation: list(15), timeline: z.array(z.object({ minutes: z.number().int(), activity: s(300), method: s(100) })).max(30) }),
  instructorGuide: s(4000),
  slides: z
    .array(
      z.object({
        layout: z.enum(LAYOUTS as [string, ...string[]]),
        title: s(120),
        bullets: list(10, 300),
        notes: s(3000),
        minutes: z.number().int(),
        // AI는 string[][]로, 저장본(수정 요청 시 current)은 { cells }로 온다
        table: z.object({ headers: list(8, 100), rows: z.array(z.union([list(8, 300), z.object({ cells: list(8, 300) }).transform((r) => r.cells)])).max(12) }),
        imagePrompt: s(2000),
      }),
    )
    .min(1)
    .max(60),
  hazards: z.array(z.object({ hazard: s(300), cause: s(300), likelihood: z.number().int(), severity: z.number().int(), controls: list(8) })).max(15),
  comparisons: z.array(z.object({ situation: s(200), wrong: s(400), right: s(400) })).max(10),
  cases: z.array(z.object({ title: s(200), summary: s(2000), causes: list(8), lesson: s(600), caseId: s(100) })).max(6),
  laws: z.array(z.object({ lawName: s(100), article: s(60), summary: s(600), obligation: z.enum(["mandatory", "recommended"]), appliesTo: s(300), effectiveAt: s(40) })).max(15),
  mcq: z.array(McqSchema).max(30),
  ox: z.array(OxSchema).max(30),
  activities: z.array(z.object({ kind: z.enum(["practice", "discussion"]), title: s(150), minutes: z.number().int(), guide: s(2000), questions: list(8) })).max(6),
  summary: list(12),
  handout: z.object({ title: s(150), intro: s(800), points: list(12), dos: list(10), donts: list(10), emergency: s(600) }),
});

export const TBM_JSON_SCHEMA = obj({
  hazards: strArr,
  checks: strArr,
  controls: strArr,
  ppe: strArr,
  emergency: strArr,
  discussion: strArr,
  keyMessage: str,
  script: arr(obj({ time: str, text: str })),
});
export const TbmSchema = z.object({
  hazards: list(10),
  checks: list(10),
  controls: list(10),
  ppe: list(10),
  emergency: list(8),
  discussion: list(6),
  keyMessage: s(150),
  script: z.array(z.object({ time: s(30), text: s(1500) })).max(20),
});

export const QUIZ_JSON_SCHEMA = obj({ mcq: arr(MCQ), ox: arr(OX) });
export const QuizSchema = z.object({ mcq: z.array(McqSchema).max(30), ox: z.array(OxSchema).max(30) });

export const PREFACE_JSON_SCHEMA = obj({ preface: str });
export const PrefaceSchema = z.object({ preface: s(4000) });

/* ---------------- 정규화(범위 보정) ---------------- */

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(v)) || lo));

export function normalizeMcq<T extends { choices: string[]; answer: number }>(q: T): T {
  const choices = q.choices.filter((c) => c.trim()).slice(0, 5);
  while (choices.length < 2) choices.push("");
  return { ...q, choices, answer: clamp(q.answer, 0, choices.length - 1) };
}

export function normalizeQuiz(q: QuizSet): QuizSet {
  return { mcq: q.mcq.map(normalizeMcq), ox: q.ox };
}

export function normalizeMaterial(m: z.infer<typeof EducationSchema>): EducationMaterial {
  const slides = m.slides.map((x) => ({
    ...x,
    minutes: clamp(x.minutes, 0, 120),
    layout: x.layout as EducationMaterial["slides"][number]["layout"],
    table: { headers: x.table.headers, rows: x.table.rows.map((cells) => ({ cells })) },
  }));
  if (slides[0] && slides[0].layout !== "cover") slides[0] = { ...slides[0], layout: "cover" };
  return {
    ...m,
    slides,
    lessonPlan: { ...m.lessonPlan, timeline: m.lessonPlan.timeline.map((t) => ({ ...t, minutes: clamp(t.minutes, 0, 480) })) },
    hazards: m.hazards.map((h) => ({ ...h, likelihood: clamp(h.likelihood, 1, 5), severity: clamp(h.severity, 1, 4) })),
    mcq: m.mcq.map(normalizeMcq),
    activities: m.activities.map((a) => ({ ...a, minutes: clamp(a.minutes, 0, 120) })),
  };
}

export function emptyTbm(): TbmSheet {
  return { hazards: [], checks: [], controls: [], ppe: [], emergency: [], discussion: [], keyMessage: "", script: [] };
}
