import { z } from "zod";
import { REVIEW_ITEMS } from "@/lib/domain/safety";
import { ACCIDENT_TYPES, INDUSTRIES } from "@/lib/domain/constants";

const INDUSTRY_ENUM = ["", ...INDUSTRIES.map((i) => i.value)];
const ACCIDENT_ENUM = ["", ...ACCIDENT_TYPES.map((i) => i.value)];

/* 4단계 AI 구조화 출력 스키마 (OpenAI strict JSON Schema + 서버 측 zod 재검증) */

const str = { type: "string" } as const;
const strArr = { type: "array", items: str } as const;
const obj = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties }) as const;
const zs = (n: number) => z.string().max(n);
const za = (n = 20, len = 500) => z.array(z.string().max(len)).max(n);

/* ---------- 사고경위서 → 재해사례 추출 ---------- */
export const CASE_EXTRACT_JSON_SCHEMA = obj({
  title: str,
  occurredAt: str,
  location: str,
  industry: { type: "string", enum: INDUSTRY_ENUM },
  accidentType: { type: "string", enum: ACCIDENT_ENUM },
  workType: str,
  overview: str,
  result: str,
  directCauses: strArr,
  indirectCauses: strArr,
  rootCauses: strArr,
  humanFactors: strArr,
  materialFactors: strArr,
  managementFactors: strArr,
  hazards: strArr,
  preventions: strArr,
  laws: strArr,
  unverifiedNotes: strArr,
});

export const CaseExtractSchema = z.object({
  title: zs(150),
  occurredAt: zs(20),
  location: zs(200),
  industry: zs(40),
  accidentType: zs(40),
  workType: zs(100),
  overview: zs(10000),
  result: zs(1000),
  directCauses: za(),
  indirectCauses: za(),
  rootCauses: za(),
  humanFactors: za(),
  materialFactors: za(),
  managementFactors: za(),
  hazards: za(),
  preventions: za(),
  laws: za(),
  unverifiedNotes: za(),
});

/* ---------- 기획실: 주제 추천 ---------- */
const BASED_ON = { type: "array", items: obj({ kind: { type: "string", enum: ["accidentCase", "legalReference", "collectedItem"] }, id: str, title: str }) };
const RECOMMENDATION = obj({
  title: str,
  topic: str,
  reason: str,
  criteria: strArr,
  contentType: { type: "string", enum: ["webtoon", "poster", "cardnews", "education", "tbm", "publishing"] },
  industry: { type: "string", enum: INDUSTRY_ENUM },
  accidentType: { type: "string", enum: ACCIDENT_ENUM },
  basedOn: BASED_ON,
});
export const RECOMMEND_JSON_SCHEMA = obj({ recommendations: { type: "array", items: RECOMMENDATION } });

const RecommendationSchema = z.object({
  title: zs(150),
  topic: zs(300),
  reason: zs(1000),
  criteria: za(15, 40),
  contentType: zs(20),
  industry: zs(40),
  accidentType: zs(40),
  basedOn: z.array(z.object({ kind: z.enum(["accidentCase", "legalReference", "collectedItem"]), id: zs(100), title: zs(200) })).max(10),
});
export const RecommendSchema = z.object({ recommendations: z.array(RecommendationSchema).min(1).max(10) });

/* ---------- 기획실: 제작 계획 ---------- */
export const PLAN_JSON_SCHEMA = obj({
  title: str,
  purpose: str,
  background: str,
  audience: str,
  keyMessage: str,
  accidentTypes: strArr,
  lawCandidates: { type: "array", items: obj({ lawName: str, article: str, reason: str }) },
  contentTypes: strArr,
  volume: str,
  characters: strArr,
  storyline: strArr,
  coreRules: strArr,
  slogans: strArr,
  distribution: strArr,
});

export const PlanOutputSchema = z.object({
  title: zs(150),
  purpose: zs(2000),
  background: zs(3000),
  audience: zs(500),
  keyMessage: zs(500),
  accidentTypes: za(10, 60),
  lawCandidates: z.array(z.object({ lawName: zs(150), article: zs(40), reason: zs(500) })).max(10),
  contentTypes: za(8, 40),
  volume: zs(500),
  characters: za(10, 300),
  storyline: za(20, 500),
  coreRules: za(10, 300),
  slogans: za(5, 200),
  distribution: za(10, 300),
});

/* ---------- AI 콘텐츠 검토 ---------- */
const VERDICTS = ["ok", "check", "recommend", "critical", "expert"];
export const REVIEW_JSON_SCHEMA = obj({
  summary: str,
  items: {
    type: "array",
    items: obj({ key: { type: "string", enum: REVIEW_ITEMS.map((i) => i.key) }, verdict: { type: "string", enum: VERDICTS }, findings: strArr, suggestion: str }),
  },
});

export const ReviewOutputSchema = z.object({
  summary: zs(3000),
  items: z
    .array(
      z.object({
        key: z.enum(REVIEW_ITEMS.map((i) => i.key) as [string, ...string[]]),
        verdict: z.enum(VERDICTS as [string, ...string[]]),
        findings: za(10, 600),
        suggestion: zs(1500),
      }),
    )
    .max(40),
});
