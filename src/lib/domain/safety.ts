import type { StoredFile, TimestampLike } from "./types";

/* =====================================================================
 * 4단계 안전보건 전문 기능 도메인
 *  - 산업재해 사례(accidentCases), 법령(legalReferences), 안전수칙(safetyRules),
 *    업종별 유해·위험요인(industryHazards), 정보수집(infoSources·collectedItems),
 *    AI 기획(contentPlans), AI 검토(reviewRecords)
 *  - 모든 법령·재해사례 정보는 출처·검증 메타데이터(SourceMeta)를 가진다.
 * ===================================================================== */

export const VERIFICATION_STATUSES = [
  { value: "unverified", label: "미검증", tone: "warning" },
  { value: "needsRecheck", label: "재확인 필요", tone: "warning" },
  { value: "verified", label: "검증 완료", tone: "success" },
  { value: "outdated", label: "개정·폐지됨", tone: "destructive" },
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number]["value"];

export const SOURCE_ORGS = [
  { value: "law", label: "국가법령정보센터" },
  { value: "moel", label: "고용노동부" },
  { value: "kosha", label: "한국산업안전보건공단" },
  { value: "datago", label: "공공데이터포털" },
  { value: "otherGov", label: "기타 공식기관" },
  { value: "internal", label: "사내자료" },
  { value: "other", label: "기타(비공식)" },
] as const;
export type SourceOrg = (typeof SOURCE_ORGS)[number]["value"];

/** 출처·검증 메타데이터(요청서 17항: 출처 기관·원문 URL·게시일·시행일·수집일·최종 검증일·검증 상태) */
export interface SourceMeta {
  org: SourceOrg | "";
  orgName: string;
  url: string;
  /** YYYY-MM-DD */
  publishedAt: string;
  effectiveAt: string;
  collectedAt: string;
  lastVerifiedAt: string;
  status: VerificationStatus;
  verifiedBy: string;
  /** 검증 방법 메모(예: "국가법령정보센터 API 원문 일치") */
  verifyNote: string;
}

export const EMPTY_SOURCE: SourceMeta = {
  org: "",
  orgName: "",
  url: "",
  publishedAt: "",
  effectiveAt: "",
  collectedAt: "",
  lastVerifiedAt: "",
  status: "unverified",
  verifiedBy: "",
  verifyNote: "",
};

export function todayIso(d = new Date()): string {
  const z = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

/** 검증 상태 표시용: 검증 완료가 아니면 경고 */
export function isVerified(s: { status?: string } | null | undefined): boolean {
  return s?.status === "verified";
}

interface KnowledgeBase {
  id: string;
  orgId: string;
  ownerId: string;
  ownerName: string;
  source: SourceMeta;
  tags: string[];
  deleted: boolean;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  updatedBy: string;
}

/* ---------------- 산업재해 사례 ---------------- */

export const CASE_LIST_FIELDS = [
  "directCauses",
  "indirectCauses",
  "rootCauses",
  "humanFactors",
  "materialFactors",
  "managementFactors",
  "hazards",
  "preventions",
  "laws",
] as const;
export const CASE_TEXT_FIELDS = ["title", "occurredAt", "location", "industry", "accidentType", "workType", "overview", "result"] as const;
export type CaseListField = (typeof CASE_LIST_FIELDS)[number];
export type CaseTextField = (typeof CASE_TEXT_FIELDS)[number];
export type CaseField = CaseListField | CaseTextField;

export const CASE_FIELD_LABELS: Record<CaseField, string> = {
  title: "사고명",
  occurredAt: "발생일",
  location: "발생장소",
  industry: "업종",
  accidentType: "재해 유형",
  workType: "작업 유형",
  overview: "사고 개요",
  directCauses: "직접 원인",
  indirectCauses: "간접 원인",
  rootCauses: "근본 원인",
  humanFactors: "인적 요인",
  materialFactors: "물적 요인",
  managementFactors: "관리적 요인",
  hazards: "유해·위험요인",
  result: "재해 결과",
  preventions: "재발방지대책",
  laws: "관련 법령",
};

/**
 * 항목별 확인 상태
 *  - missing: 자료에서 확인되지 않음(미확인) — 임의 작성 금지
 *  - extracted: AI가 자료에서 추출(사용자 확인 전)
 *  - confirmed: 사용자가 확인·직접 입력
 */
export type FieldState = "missing" | "extracted" | "confirmed";
export const FIELD_STATE_LABELS: Record<FieldState, string> = { missing: "미확인", extracted: "AI 추출·확인 필요", confirmed: "확인됨" };

export type CaseFields = { [K in CaseTextField]: string } & { [K in CaseListField]: string[] };

export interface AccidentCase extends KnowledgeBase, CaseFields {
  fieldStates: Partial<Record<CaseField, FieldState>>;
  /** 개인정보 익명화 여부 */
  anonymized: boolean;
  attachments: StoredFile[];
  extraction: { model: string; at: string; fileName: string; unverifiedNotes: string[] } | null;
}

export const EMPTY_CASE: CaseFields = {
  title: "",
  occurredAt: "",
  location: "",
  industry: "",
  accidentType: "",
  workType: "",
  overview: "",
  result: "",
  directCauses: [],
  indirectCauses: [],
  rootCauses: [],
  humanFactors: [],
  materialFactors: [],
  managementFactors: [],
  hazards: [],
  preventions: [],
  laws: [],
};

export function isEmptyValue(v: string | string[] | undefined): boolean {
  return Array.isArray(v) ? v.filter((x) => x.trim()).length === 0 : !v?.trim();
}

/** 저장 시 항목 상태 정리: 비어 있으면 미확인, 값이 있으면 기존 상태(없으면 확인됨) */
export function normalizeFieldStates(f: CaseFields, states: Partial<Record<CaseField, FieldState>>): Record<CaseField, FieldState> {
  const out = {} as Record<CaseField, FieldState>;
  for (const k of Object.keys(CASE_FIELD_LABELS) as CaseField[]) {
    out[k] = isEmptyValue(f[k]) ? "missing" : states[k] === "extracted" ? "extracted" : "confirmed";
  }
  return out;
}

/** AI 추출 결과 → 양식 값과 항목 상태(빈 값은 미확인으로 남김) */
export function applyExtraction(current: CaseFields, extracted: Partial<CaseFields>, overwrite: boolean) {
  const next = { ...current } as CaseFields;
  const states: Partial<Record<CaseField, FieldState>> = {};
  for (const k of Object.keys(CASE_FIELD_LABELS) as CaseField[]) {
    const v = extracted[k];
    const has = !isEmptyValue(v as string | string[] | undefined);
    if (has && (overwrite || isEmptyValue(current[k]))) {
      (next as Record<string, unknown>)[k] = Array.isArray(v) ? v.map((x) => x.trim()).filter(Boolean) : String(v).trim();
      states[k] = "extracted";
    } else {
      states[k] = isEmptyValue(next[k]) ? "missing" : "confirmed";
    }
  }
  return { fields: next, states };
}

/** 재해사례 → AI 입력·원소스용 텍스트 */
export function caseContext(c: Partial<CaseFields>): string {
  const L = (k: CaseField) => CASE_FIELD_LABELS[k];
  const lines: string[] = [];
  for (const k of Object.keys(CASE_FIELD_LABELS) as CaseField[]) {
    const v = c[k];
    if (isEmptyValue(v as string | string[] | undefined)) continue;
    lines.push(`${L(k)}: ${Array.isArray(v) ? v.join("; ") : v}`);
  }
  return lines.join("\n");
}

/* ---------------- 법령 ---------------- */

export const LAW_TYPES = [
  { value: "act", label: "법률" },
  { value: "decree", label: "시행령" },
  { value: "rule", label: "시행규칙" },
  { value: "notice", label: "고시·예규·훈령" },
  { value: "guide", label: "지침·가이드(KOSHA GUIDE 등)" },
  { value: "other", label: "기타" },
] as const;

/** 법적 의무사항과 권고사항 구분 */
export const OBLIGATIONS = [
  { value: "mandatory", label: "법적 의무" },
  { value: "recommended", label: "권고·지침" },
  { value: "reference", label: "참고" },
] as const;
export type Obligation = (typeof OBLIGATIONS)[number]["value"];

export interface LawRevision {
  /** 개정(확인) 시점 */
  at: string;
  by: string;
  effectiveAt: string;
  text: string;
  note: string;
}

export interface LegalReference extends KnowledgeBase {
  lawName: string;
  lawType: string;
  /** 조문 번호(예: 제38조, 제38조의2) — 비우면 법령 전체 */
  article: string;
  articleTitle: string;
  text: string;
  summary: string;
  obligation: Obligation;
  industries: string[];
  keywords: string[];
  /** 국가법령정보센터 연결 정보(공식 API로 가져온 경우) */
  api: { lawId: string; mst: string; jo: string } | null;
  /** 이전 원문(개정 전후 비교용, 최근 20개) */
  revisions: LawRevision[];
}

/** "제38조의2" → { num: 38, branch: 2 } */
export function parseArticle(s: string): { num: number; branch: number } | null {
  const m = /제?\s*(\d+)\s*조(?:\s*의\s*(\d+))?/.exec(s.replace(/\s+/g, ""));
  if (!m) {
    const n = /^(\d+)$/.exec(s.trim());
    return n ? { num: Number(n[1]), branch: 0 } : null;
  }
  return { num: Number(m[1]), branch: Number(m[2] ?? 0) };
}

export function formatArticle(a: { num: number; branch: number }): string {
  return `제${a.num}조${a.branch ? `의${a.branch}` : ""}`;
}

/** 국가법령정보센터 조문 번호 파라미터(JO, 6자리: 조 4자리 + 가지 2자리) */
export function joCode(a: { num: number; branch: number }): string {
  return `${String(a.num).padStart(4, "0")}${String(a.branch).padStart(2, "0")}`;
}

/** 국가법령정보센터 공개 URL(사람이 여는 링크) */
export function lawPublicUrl(lawName: string, article?: string): string {
  const a = article ? parseArticle(article) : null;
  return `https://www.law.go.kr/법령/${encodeURIComponent(lawName.trim())}${a ? `/${encodeURIComponent(formatArticle(a))}` : ""}`;
}

/** "산업안전보건법 제38조" 같은 문자열을 법령 DB 항목과 대조 */
export function matchLawText(text: string, refs: Pick<LegalReference, "id" | "lawName" | "article" | "source">[]) {
  const norm = (s: string) => s.replace(/\s+/g, "").replace(/[「」『』()（）]/g, "");
  const t = norm(text);
  const art = parseArticle(text);
  let best: { ref: (typeof refs)[number]; exact: boolean } | null = null;
  for (const r of refs) {
    if (!r.lawName || !t.includes(norm(r.lawName))) continue;
    const ra = r.article ? parseArticle(r.article) : null;
    // 짧은 법령명이 긴 법령명에 포함되는 경우(예: 산업안전보건법 ⊂ 산업안전보건법 시행령) 방지
    const longer = refs.some((o) => o !== r && o.lawName.length > r.lawName.length && t.includes(norm(o.lawName)) && norm(o.lawName).includes(norm(r.lawName)));
    if (longer) continue;
    if (art && ra && art.num === ra.num && art.branch === ra.branch) return { ref: r, exact: true };
    if (!ra && !best) best = { ref: r, exact: !art };
  }
  return best;
}

/* ---------------- 단어 단위 비교(개정 전후) ---------------- */

export type DiffPart = { type: "same" | "add" | "del"; text: string };

/** 단어 단위 LCS 비교(최대 4,000단어, 넘으면 줄 단위) */
export function diffWords(a: string, b: string): DiffPart[] {
  const tok = (s: string) => s.split(/(\s+)/).filter((x) => x.length);
  let A = tok(a);
  let B = tok(b);
  if (A.length * B.length > 4_000_000) {
    A = a.split(/(\n)/);
    B = b.split(/(\n)/);
  }
  const n = A.length;
  const m = B.length;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: DiffPart[] = [];
  const push = (type: DiffPart["type"], text: string) => {
    const last = out[out.length - 1];
    if (last && last.type === type) last.text += text;
    else out.push({ type, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      push("same", A[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) push("del", A[i++]);
    else push("add", B[j++]);
  }
  while (i < n) push("del", A[i++]);
  while (j < m) push("add", B[j++]);
  return out;
}

/* ---------------- 안전수칙·업종별 위험요인 ---------------- */

export interface SafetyRule extends KnowledgeBase {
  title: string;
  industry: string;
  workType: string;
  accidentTypes: string[];
  rules: string[];
  obligation: Obligation;
  laws: string[];
  notes: string;
}

export interface IndustryHazard extends KnowledgeBase {
  industry: string;
  process: string;
  hazard: string;
  accidentType: string;
  /** 가능성(1~5) × 중대성(1~4) — 위험성평가 참고값 */
  likelihood: number;
  severity: number;
  controls: string[];
  seasons: string[];
  laws: string[];
  notes: string;
}

export const SEASONS = [
  { value: "spring", label: "봄" },
  { value: "summer", label: "여름" },
  { value: "autumn", label: "가을" },
  { value: "winter", label: "겨울" },
] as const;

export function riskLevel(likelihood: number, severity: number): { score: number; label: string; tone: "success" | "warning" | "destructive" | "secondary" } {
  const score = likelihood * severity;
  if (!score) return { score: 0, label: "미평가", tone: "secondary" };
  if (score >= 12) return { score, label: "높음", tone: "destructive" };
  if (score >= 6) return { score, label: "보통", tone: "warning" };
  return { score, label: "낮음", tone: "success" };
}

/* ---------------- 정보수집센터 ---------------- */

export const INFO_SOURCE_KINDS = [
  { value: "rss", label: "RSS/Atom 피드(자동 수집)" },
  { value: "manual", label: "URL 등록·수동 업로드" },
] as const;

export const INFO_CATEGORIES = [
  { value: "press", label: "보도자료" },
  { value: "accident", label: "재해사례" },
  { value: "law", label: "법령·고시 개정" },
  { value: "guide", label: "지침·자료" },
  { value: "other", label: "기타" },
] as const;

export interface InfoSource {
  id: string;
  orgId: string;
  ownerId: string;
  name: string;
  org: SourceOrg | "";
  kind: "rss" | "manual";
  url: string;
  category: string;
  enabled: boolean;
  lastCollectedAt: string;
  lastResult: { ok: boolean; added: number; duplicates: number; message: string } | null;
  deleted: boolean;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
}

export type CollectedStatus = "new" | "reviewed" | "converted" | "ignored";
export const COLLECTED_STATUSES: { value: CollectedStatus; label: string }[] = [
  { value: "new", label: "새 자료" },
  { value: "reviewed", label: "확인함" },
  { value: "converted", label: "등록·활용함" },
  { value: "ignored", label: "제외" },
];

export interface CollectedItem {
  id: string;
  orgId: string;
  sourceId: string | null;
  sourceName: string;
  title: string;
  url: string;
  summary: string;
  /** 수동 업로드 자료에서 추출한 본문(일부) */
  body: string;
  attachment: StoredFile | null;
  category: string;
  source: SourceMeta;
  matchedKeywords: string[];
  status: CollectedStatus;
  duplicateOf: string | null;
  convertedTo: { kind: "accidentCase" | "legalReference" | "plan"; id: string } | null;
  createdBy: string;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  deleted: boolean;
}

/** URL 정규화(중복 판단용): 프래그먼트·추적 파라미터 제거, 호스트 소문자, 끝 슬래시 제거 */
export function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid)/i.test(k)) u.searchParams.delete(k);
    u.hostname = u.hostname.toLowerCase();
    let s = u.toString();
    if (s.endsWith("/") && u.pathname !== "/") s = s.slice(0, -1);
    return s.replace(/^http:\/\//, "https://");
  } catch {
    return raw.trim();
  }
}

/** 관심 키워드 매칭 */
export function matchKeywords(text: string, keywords: string[]): string[] {
  const t = text.toLowerCase().replace(/\s+/g, "");
  return keywords.filter((k) => k.trim() && t.includes(k.toLowerCase().replace(/\s+/g, "")));
}

/* ---------------- 유사도(중복 검사) ---------------- */

/** 글자 2-gram 집합(한글 형태소 분석 없이 유사도 비교) */
export function bigrams(s: string): Set<string> {
  const t = s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  if (t.length === 1) out.add(t);
  return out;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

export function titleSimilarity(a: string, b: string): number {
  return jaccard(bigrams(a), bigrams(b));
}

/* ---------------- AI 콘텐츠 기획실 ---------------- */

export const PLAN_CRITERIA = [
  { value: "recentAccidents", label: "최근 발생한 산업재해" },
  { value: "repeatedAccidents", label: "반복적으로 발생하는 재해 유형" },
  { value: "lawChanges", label: "산업안전보건 법령 개정" },
  { value: "seasonal", label: "계절별 유해·위험요인" },
  { value: "readyMix", label: "레미콘 업종 위험요인" },
  { value: "quarry", label: "석산 업종 위험요인" },
  { value: "unsafeActs", label: "근로자의 불안전한 행동" },
  { value: "ppe", label: "개인보호구 착용" },
  { value: "nearMiss", label: "아차사고" },
  { value: "riskAssessment", label: "위험성평가" },
  { value: "safetyCulture", label: "안전문화 향상" },
  { value: "supervisor", label: "관리감독자 역할" },
  { value: "participation", label: "근로자 참여" },
  { value: "contractor", label: "협력업체 안전관리" },
  { value: "custom", label: "직접 입력한 주제" },
] as const;

export interface PlanRecommendation {
  title: string;
  topic: string;
  reason: string;
  criteria: string[];
  contentType: string;
  industry: string;
  accidentType: string;
  /** 근거 자료(DB 항목) — 서버에서 존재 여부 확인 */
  basedOn: { kind: "accidentCase" | "legalReference" | "collectedItem"; id: string; title: string }[];
}

export interface PlanLawCandidate {
  lawName: string;
  article: string;
  reason: string;
  /** 법령 DB와 대조 결과 */
  matchedRefId: string | null;
  verified: boolean;
}

export interface ContentPlanBody {
  title: string;
  purpose: string;
  background: string;
  audience: string;
  keyMessage: string;
  accidentTypes: string[];
  lawCandidates: PlanLawCandidate[];
  contentTypes: string[];
  volume: string;
  characters: string[];
  storyline: string[];
  coreRules: string[];
  slogans: string[];
  distribution: string[];
}

export const PLAN_FIELD_LABELS: Record<keyof ContentPlanBody, string> = {
  title: "콘텐츠 제목",
  purpose: "제작 목적",
  background: "제작 배경",
  audience: "주요 독자",
  keyMessage: "핵심 안전 메시지",
  accidentTypes: "관련 산업재해 유형",
  lawCandidates: "관련 법령 후보",
  contentTypes: "권장 콘텐츠 유형",
  volume: "권장 제작 분량",
  characters: "등장인물",
  storyline: "스토리 구성",
  coreRules: "핵심 안전수칙",
  slogans: "추천 슬로건",
  distribution: "활용 및 배포 방법",
};

export const DUPLICATE_DECISIONS = [
  { value: "newTopic", label: "새로운 주제로 변경" },
  { value: "revision", label: "기존 콘텐츠 개정판 제작" },
  { value: "sequel", label: "기존 콘텐츠의 후속편 제작" },
  { value: "differentAngle", label: "기존 콘텐츠와 다른 관점으로 제작" },
  { value: "ignore", label: "중복 여부와 관계없이 제작" },
] as const;
export type DuplicateDecision = (typeof DUPLICATE_DECISIONS)[number]["value"];

export interface SimilarItem {
  kind: "project" | "topic" | "plan";
  id: string;
  title: string;
  score: number;
  reasons: string[];
}

export interface ContentPlan {
  id: string;
  orgId: string;
  ownerId: string;
  ownerName: string;
  status: "draft" | "planned" | "started";
  criteria: string[];
  userTopic: string;
  industry: string;
  accidentType: string;
  recommendation: PlanRecommendation | null;
  plan: ContentPlanBody | null;
  planMeta: { model: string; at: string; verified: boolean } | null;
  duplicates: SimilarItem[];
  duplicateCheckedAt: string;
  duplicateDecision: { value: DuplicateDecision; targetId: string; targetTitle: string; note: string } | null;
  topicId: string | null;
  /** 6단계: 예약 작업(정기 주제 추천)으로 생성된 경우 */
  origin?: { scheduleId: string | null; jobId: string; model: string } | null;
  deleted: boolean;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  updatedBy: string;
}

/** 비교 대상 문서(프로젝트·원소스·기획)를 비교용 텍스트로 */
export interface CorpusItem {
  kind: SimilarItem["kind"];
  id: string;
  title: string;
  topic: string;
  body: string;
  hazards: string[];
  accidentType: string;
  industry: string;
}

/** 기존 콘텐츠와 유사도 비교(제목·주제·내용·위험요인·재해유형) — AI 호출 없음 */
export function findSimilar(
  target: { title: string; topic: string; body: string; hazards: string[]; accidentTypes: string[]; industry: string },
  corpus: CorpusItem[],
  threshold = 0.3,
): SimilarItem[] {
  const tTitle = bigrams(target.title);
  const tTopic = bigrams(`${target.topic} ${target.title}`);
  const tBody = bigrams(target.body);
  const tHaz = bigrams(target.hazards.join(" "));
  const out: SimilarItem[] = [];
  for (const c of corpus) {
    const reasons: string[] = [];
    const sTitle = jaccard(tTitle, bigrams(c.title));
    const sTopic = jaccard(tTopic, bigrams(`${c.topic} ${c.title}`));
    const sBody = c.body && target.body ? jaccard(tBody, bigrams(c.body)) : 0;
    const sHaz = c.hazards.length && target.hazards.length ? jaccard(tHaz, bigrams(c.hazards.join(" "))) : 0;
    const sameType = !!c.accidentType && target.accidentTypes.includes(c.accidentType);
    const sameInd = !!c.industry && !!target.industry && c.industry === target.industry && target.industry !== "general";
    if (sTitle >= 0.35) reasons.push(`제목 유사(${Math.round(sTitle * 100)}%)`);
    if (sTopic >= 0.35) reasons.push(`주제 유사(${Math.round(sTopic * 100)}%)`);
    if (sBody >= 0.25) reasons.push(`내용 유사(${Math.round(sBody * 100)}%)`);
    if (sHaz >= 0.3) reasons.push(`위험요인 유사(${Math.round(sHaz * 100)}%)`);
    if (sameType) reasons.push("같은 재해 유형");
    if (sameInd) reasons.push("같은 업종");
    const score = Math.min(1, sTitle * 0.35 + sTopic * 0.3 + sBody * 0.1 + sHaz * 0.1 + (sameType ? 0.1 : 0) + (sameInd ? 0.05 : 0));
    if (score >= threshold && reasons.some((r) => !r.startsWith("같은"))) out.push({ kind: c.kind, id: c.id, title: c.title, score: Math.round(score * 100) / 100, reasons });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 10);
}

/* ---------------- AI 콘텐츠 검토 ---------------- */

export const REVIEW_ITEMS = [
  { key: "lawAccuracy", label: "산업안전보건 법령 정확성", needsImage: false },
  { key: "dutyVsAdvice", label: "법적 의무사항과 권고사항 구분", needsImage: false },
  { key: "caseFacts", label: "재해사례 사실관계", needsImage: false },
  { key: "hazards", label: "위험요인 적절성", needsImage: false },
  { key: "controls", label: "위험성 감소대책 적절성", needsImage: false },
  { key: "helmet", label: "안전모 및 턱끈 착용상태", needsImage: true },
  { key: "ppe", label: "안전화 등 보호구 착용상태", needsImage: true },
  { key: "workMethod", label: "작업방법의 적절성", needsImage: false },
  { key: "machinery", label: "기계·설비 구조의 오류", needsImage: true },
  { key: "imageText", label: "이미지와 설명의 일치 여부", needsImage: true },
  { key: "characters", label: "캐릭터 일관성", needsImage: true },
  { key: "spelling", label: "한글 오탈자", needsImage: false },
  { key: "logo", label: "회사 로고 적용 여부", needsImage: false },
  { key: "purpose", label: "교육 목적 적합성", needsImage: false },
  { key: "privacy", label: "개인정보 포함 여부", needsImage: false },
  { key: "copyright", label: "저작권 및 이용권한 확인 필요 여부", needsImage: false },
  { key: "sources", label: "출처 누락 여부", needsImage: false },
] as const;
export type ReviewItemKey = (typeof REVIEW_ITEMS)[number]["key"];

export const REVIEW_VERDICTS = [
  { value: "ok", label: "이상 없음", tone: "success", rank: 0 },
  { value: "check", label: "확인 필요", tone: "secondary", rank: 1 },
  { value: "recommend", label: "수정 권장", tone: "warning", rank: 2 },
  { value: "expert", label: "전문가 검토 필요", tone: "warning", rank: 3 },
  { value: "critical", label: "중요 오류", tone: "destructive", rank: 4 },
] as const;
export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number]["value"];

export const REVIEW_DISCLAIMER =
  "AI 검토 결과는 참고용이며 법적 적합성이나 안전성을 보증하지 않습니다. 법령·사실관계는 원문과 담당 전문가의 확인을 거쳐야 하며, AI는 콘텐츠를 자동으로 수정하지 않습니다.";

export function verdictRank(v: ReviewVerdict): number {
  return REVIEW_VERDICTS.find((x) => x.value === v)?.rank ?? 1;
}

export function worstVerdict(vs: ReviewVerdict[]): ReviewVerdict {
  return vs.reduce<ReviewVerdict>((w, v) => (verdictRank(v) > verdictRank(w) ? v : w), "ok");
}

/** 더 심각한 쪽으로만 올림(규칙 기반 점검이 AI 판정을 낮추지 않도록) */
export function raiseVerdict(current: ReviewVerdict, min: ReviewVerdict): ReviewVerdict {
  return verdictRank(current) >= verdictRank(min) ? current : min;
}

export interface ReviewItemResult {
  key: ReviewItemKey;
  verdict: ReviewVerdict;
  findings: string[];
  suggestion: string;
  /** 규칙 기반 점검 결과(서버) */
  checks: string[];
}

export type ReviewDecision = "open" | "accepted" | "dismissed" | "fixed";
export const REVIEW_DECISIONS: { value: ReviewDecision; label: string }[] = [
  { value: "open", label: "미처리" },
  { value: "accepted", label: "수정 예정" },
  { value: "fixed", label: "수정 완료(직접)" },
  { value: "dismissed", label: "해당 없음" },
];

export type ReviewTargetKind = "webtoon" | "poster" | "cardnews" | "publishing" | "education" | "tbm" | "quiz" | "ebook";

export interface ReviewRecord {
  id: string;
  orgId: string;
  projectId: string;
  target: { kind: ReviewTargetKind; id: string; title: string };
  overall: ReviewVerdict;
  summary: string;
  items: ReviewItemResult[];
  imagesReviewed: number;
  model: string;
  costUsd: number;
  disclaimer: string;
  decisions: Partial<Record<ReviewItemKey, { value: ReviewDecision; note: string; by: string; at: string }>>;
  createdBy: string;
  createdByName: string;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
}
