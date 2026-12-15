import "server-only";
import { XMLParser } from "fast-xml-parser";
import { ApiError } from "./api";
import { formatArticle, joCode, parseArticle } from "@/lib/domain/safety";

/* =====================================================================
 * 국가법령정보센터 Open API(DRF) 클라이언트 — 서버 전용
 *  - 법령 검색: lawSearch.do?target=law&type=XML&query=
 *  - 법령 본문: lawService.do?target=law&type=XML&MST=
 *  - 인증: OC(open.law.go.kr 신청 계정). 신청 시 등록한 서버 도메인/IP에서만 응답한다.
 *  - 실제 API 응답 형식은 운영 전 연결 테스트로 확인할 것(E2E는 모의 서버로 검증).
 * ===================================================================== */

export function lawApiConfigured(): boolean {
  return Boolean(process.env.LAW_API_OC);
}

function baseUrl() {
  return (process.env.LAW_API_BASE_URL || "https://www.law.go.kr/DRF").replace(/\/$/, "");
}

function requireOc(): string {
  const oc = process.env.LAW_API_OC;
  if (!oc) {
    throw new ApiError(
      503,
      "LAW_API_NOT_CONFIGURED",
      "국가법령정보센터 Open API가 설정되지 않았습니다.",
      "open.law.go.kr에서 OPEN API 사용을 신청하고 서버 환경변수 LAW_API_OC에 발급 ID를 입력하세요. 그 전에는 법령을 직접 등록(원문 붙여넣기·URL)할 수 있습니다.",
    );
  }
  return oc;
}

const ARRAYS = new Set(["law", "조문단위", "항", "호", "목"]);
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  parseTagValue: false,
  trimValues: true,
  isArray: (name) => ARRAYS.has(name),
});

export function parseLawXml(xml: string): Record<string, unknown> {
  return parser.parse(xml) as Record<string, unknown>;
}

function textOf(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number") return String(v).trim();
  if (Array.isArray(v)) return v.map(textOf).filter(Boolean).join("\n");
  if (typeof v === "object" && "#text" in (v as Record<string, unknown>)) return textOf((v as Record<string, unknown>)["#text"]);
  return "";
}

/** YYYYMMDD → YYYY-MM-DD */
export function ymd(s: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(s.trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
}

async function call(path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  const oc = requireOc();
  const url = `${baseUrl()}/${path}?${new URLSearchParams({ OC: oc, ...params, type: "XML" })}`;
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { accept: "application/xml,text/xml" }, cache: "no-store" });
  } catch (e) {
    throw new ApiError(502, "LAW_API_UNREACHABLE", `국가법령정보센터에 연결하지 못했습니다: ${(e as Error).message}`, "네트워크 상태를 확인하고 잠시 후 다시 시도하세요.");
  }
  const body = await res.text();
  if (!res.ok) throw new ApiError(502, "LAW_API_ERROR", `국가법령정보센터 응답 오류(${res.status})`, "잠시 후 다시 시도하세요.");
  if (!/^\s*<\?xml|^\s*<[A-Za-z가-힣]/.test(body) || /<html/i.test(body.slice(0, 500))) {
    throw new ApiError(
      502,
      "LAW_API_REJECTED",
      "국가법령정보센터가 법령 데이터 대신 안내 페이지를 반환했습니다.",
      "LAW_API_OC 값과 Open API 신청 시 등록한 서버 도메인·IP가 현재 서버와 일치하는지 확인하세요.",
    );
  }
  try {
    return parseLawXml(body);
  } catch (e) {
    throw new ApiError(502, "LAW_API_PARSE", `법령 데이터를 해석하지 못했습니다: ${(e as Error).message}`, "잠시 후 다시 시도하세요.");
  }
}

export interface LawSearchHit {
  mst: string;
  lawId: string;
  name: string;
  kind: string;
  ministry: string;
  promulgatedAt: string;
  effectiveAt: string;
  revisionType: string;
  current: boolean;
}

export function parseLawSearch(doc: Record<string, unknown>): { total: number; hits: LawSearchHit[] } {
  const root = (doc.LawSearch ?? {}) as Record<string, unknown>;
  const laws = (root.law as Record<string, unknown>[] | undefined) ?? [];
  return {
    total: Number(textOf(root.totalCnt)) || laws.length,
    hits: laws.map((l) => ({
      mst: textOf(l["법령일련번호"]),
      lawId: textOf(l["법령ID"]),
      name: textOf(l["법령명한글"]),
      kind: textOf(l["법령구분명"]),
      ministry: textOf(l["소관부처명"]),
      promulgatedAt: ymd(textOf(l["공포일자"])),
      effectiveAt: ymd(textOf(l["시행일자"])),
      revisionType: textOf(l["제개정구분명"]),
      current: !textOf(l["현행연혁코드"]) || textOf(l["현행연혁코드"]) === "현행",
    })),
  };
}

export async function searchLaws(query: string, page = 1): Promise<{ total: number; hits: LawSearchHit[] }> {
  const q = query.trim();
  if (q.length < 2) throw new ApiError(400, "QUERY_TOO_SHORT", "검색어를 2자 이상 입력하세요.");
  return parseLawSearch(await call("lawSearch.do", { target: "law", query: q, display: "20", page: String(page) }));
}

export interface LawArticle {
  num: number;
  branch: number;
  label: string;
  title: string;
  text: string;
  effectiveAt: string;
}

export interface LawDocument {
  mst: string;
  lawId: string;
  name: string;
  kind: string;
  ministry: string;
  promulgatedAt: string;
  effectiveAt: string;
  articles: LawArticle[];
}

/** 조문단위 → 사람이 읽는 원문(조문내용 + 항·호·목) */
function articleText(u: Record<string, unknown>): string {
  const lines: string[] = [];
  const head = textOf(u["조문내용"]);
  if (head) lines.push(head);
  for (const h of (u["항"] as Record<string, unknown>[] | undefined) ?? []) {
    const ht = textOf(h["항내용"]);
    if (ht) lines.push(ht);
    for (const ho of (h["호"] as Record<string, unknown>[] | undefined) ?? []) {
      const t = textOf(ho["호내용"]);
      if (t) lines.push(`  ${t}`);
      for (const mok of (ho["목"] as Record<string, unknown>[] | undefined) ?? []) {
        const mt = textOf(mok["목내용"]);
        if (mt) lines.push(`    ${mt}`);
      }
    }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function parseLawService(doc: Record<string, unknown>, mst: string): LawDocument {
  const root = (doc["법령"] ?? {}) as Record<string, unknown>;
  const info = (root["기본정보"] ?? {}) as Record<string, unknown>;
  const units = (((root["조문"] ?? {}) as Record<string, unknown>)["조문단위"] as Record<string, unknown>[] | undefined) ?? [];
  const articles: LawArticle[] = [];
  for (const u of units) {
    if (textOf(u["조문여부"]) && textOf(u["조문여부"]) !== "조문") continue; // 장·절 제목 제외
    const num = Number(textOf(u["조문번호"]));
    if (!num) continue;
    const branch = Number(textOf(u["조문가지번호"])) || 0;
    articles.push({ num, branch, label: formatArticle({ num, branch }), title: textOf(u["조문제목"]), text: articleText(u), effectiveAt: ymd(textOf(u["조문시행일자"])) });
  }
  const name = textOf(info["법령명_한글"]) || textOf(info["법령명한글"]);
  if (!name) throw new ApiError(404, "LAW_NOT_FOUND", "법령 본문을 찾지 못했습니다.", "검색 결과에서 법령을 다시 선택하세요.");
  return {
    mst,
    lawId: textOf(info["법령ID"]),
    name,
    kind: textOf(info["법종구분"]),
    ministry: textOf(info["소관부처"]),
    promulgatedAt: ymd(textOf(info["공포일자"])),
    effectiveAt: ymd(textOf(info["시행일자"])),
    articles,
  };
}

const cache = new Map<string, { at: number; doc: LawDocument }>();

export async function fetchLaw(mst: string, opts: { fresh?: boolean } = {}): Promise<LawDocument> {
  if (!/^\d{1,12}$/.test(mst)) throw new ApiError(400, "INVALID_MST", "법령 일련번호가 올바르지 않습니다.");
  const hit = cache.get(mst);
  if (!opts.fresh && hit && Date.now() - hit.at < 10 * 60_000) return hit.doc;
  const doc = parseLawService(await call("lawService.do", { target: "law", MST: mst }), mst);
  cache.set(mst, { at: Date.now(), doc });
  if (cache.size > 30) cache.delete(cache.keys().next().value!);
  return doc;
}

/** 현행 법령 일련번호 다시 찾기(개정되면 MST가 바뀜): 법령 ID가 같은 현행 법령 */
export async function findCurrentMst(lawName: string, lawId: string): Promise<LawSearchHit | null> {
  const { hits } = await searchLaws(lawName);
  return hits.find((h) => h.current && (lawId ? h.lawId === lawId : h.name === lawName)) ?? hits.find((h) => h.name === lawName) ?? null;
}

export function pickArticle(doc: LawDocument, article: string): LawArticle | null {
  const a = parseArticle(article);
  if (!a) return null;
  return doc.articles.find((x) => x.num === a.num && x.branch === a.branch) ?? null;
}

export { joCode };
