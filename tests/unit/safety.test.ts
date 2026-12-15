import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/firebase-admin", () => ({ adminDb: () => { throw new Error("no db in unit tests"); }, adminAuth: () => null, adminStorage: () => null }));

import {
  applyExtraction,
  diffWords,
  EMPTY_CASE,
  findSimilar,
  joCode,
  lawPublicUrl,
  matchKeywords,
  matchLawText,
  normalizeFieldStates,
  normalizeUrl,
  parseArticle,
  raiseVerdict,
  REVIEW_ITEMS,
  riskLevel,
  titleSimilarity,
  worstVerdict,
  type CorpusItem,
} from "@/lib/domain/safety";
import { hostAllowed, isPrivateAddress } from "@/server/safe-fetch";
import { parseFeed, toIsoDate } from "@/server/intel";
import { parseLawSearch, parseLawService, parseLawXml, pickArticle } from "@/server/law-api";
import { extractLawMentions, mergeReview } from "@/server/review";

describe("법령 조문 처리", () => {
  it("조문 번호 파싱·코드·공개 URL", () => {
    expect(parseArticle("제38조")).toEqual({ num: 38, branch: 0 });
    expect(parseArticle("제 38 조의 2")).toEqual({ num: 38, branch: 2 });
    expect(parseArticle("38")).toEqual({ num: 38, branch: 0 });
    expect(parseArticle("부칙")).toBeNull();
    expect(joCode({ num: 38, branch: 2 })).toBe("003802");
    expect(lawPublicUrl("산업안전보건법", "제38조")).toBe(`https://www.law.go.kr/법령/${encodeURIComponent("산업안전보건법")}/${encodeURIComponent("제38조")}`);
  });

  it("법령 언급 대조: 시행령과 법률을 혼동하지 않음", () => {
    const refs = [
      { id: "a", lawName: "산업안전보건법", article: "제38조", source: null as never },
      { id: "b", lawName: "산업안전보건법 시행령", article: "제38조", source: null as never },
    ];
    expect(matchLawText("산업안전보건법 제38조", refs)).toMatchObject({ ref: { id: "a" }, exact: true });
    expect(matchLawText("산업안전보건법 시행령 제38조", refs)).toMatchObject({ ref: { id: "b" }, exact: true });
    expect(matchLawText("산업안전보건법 제39조", refs)).toBeNull();
    expect(matchLawText("중대재해처벌법 제4조", refs)).toBeNull();
  });

  it("개정 전후 단어 비교", () => {
    const d = diffWords("사업주는 안전모를 지급하여야 한다", "사업주는 안전모와 안전대를 지급하여야 한다");
    expect(d.filter((p) => p.type === "del").map((p) => p.text.trim())).toEqual(["안전모를"]);
    expect(d.filter((p) => p.type === "add").map((p) => p.text).join("")).toContain("안전대를");
    expect(d.filter((p) => p.type !== "add").map((p) => p.text).join("")).toBe("사업주는 안전모를 지급하여야 한다");
  });
});

describe("재해사례 AI 추출 적용", () => {
  it("빈 값은 미확인, 기존 값은 덮어쓰지 않음(선택 시만)", () => {
    const cur = { ...EMPTY_CASE, title: "기존 제목" };
    const { fields, states } = applyExtraction(cur, { title: "AI 제목", overview: "개요", directCauses: ["원인1", " "], location: "" }, false);
    expect(fields.title).toBe("기존 제목");
    expect(states.title).toBe("confirmed");
    expect(fields.overview).toBe("개요");
    expect(states.overview).toBe("extracted");
    expect(fields.directCauses).toEqual(["원인1"]);
    expect(states.location).toBe("missing");
    expect(applyExtraction(cur, { title: "AI 제목" }, true).fields.title).toBe("AI 제목");
  });
  it("저장 시 상태 정리", () => {
    const s = normalizeFieldStates({ ...EMPTY_CASE, title: "t", overview: "o" }, { title: "extracted" });
    expect(s.title).toBe("extracted");
    expect(s.overview).toBe("confirmed");
    expect(s.result).toBe("missing");
  });
});

describe("정보수집", () => {
  it("URL 정규화·키워드·제목 유사도", () => {
    expect(normalizeUrl("http://WWW.Moel.go.kr/news/1/?utm_source=x#top")).toBe("https://www.moel.go.kr/news/1");
    expect(matchKeywords("레미콘 차량 끼임 사고 발생", ["레미콘", "끼임", "추락"])).toEqual(["레미콘", "끼임"]);
    expect(titleSimilarity("레미콘 공장 끼임 사망사고", "레미콘 공장 끼임 사망 사고")).toBeGreaterThan(0.85);
    expect(titleSimilarity("레미콘 공장 끼임", "건설현장 추락")).toBeLessThan(0.2);
  });
  it("RSS·Atom 파싱", () => {
    const rss = `<?xml version="1.0"?><rss><channel><item><title><![CDATA[<b>추락</b> 사고 보도자료]]></title><link>/news/1</link><description>설명 &amp; 내용</description><pubDate>Tue, 01 Dec 2026 09:00:00 +0900</pubDate></item></channel></rss>`;
    const e = parseFeed(rss, "https://www.moel.go.kr/rss");
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ title: "추락 사고 보도자료", url: "https://www.moel.go.kr/news/1", summary: "설명 & 내용" });
    expect(e[0].publishedAt).toMatch(/^2026-12-0[01]$/);
    const atom = `<feed><entry><title>가이드</title><link rel="alternate" href="https://kosha.or.kr/a"/><updated>2026-11-30T00:00:00Z</updated></entry></feed>`;
    expect(parseFeed(atom, "https://kosha.or.kr/")[0]).toMatchObject({ title: "가이드", url: "https://kosha.or.kr/a", publishedAt: "2026-11-30" });
    expect(() => parseFeed("<html><body>x</body></html>", "https://a.kr")).toThrow();
    expect(toIsoDate("20261201")).toBe("2026-12-01");
  });
  it("SSRF 방지: 허용 도메인·사설 주소", () => {
    expect(hostAllowed("www.moel.go.kr", ["moel.go.kr"])).toBe(true);
    expect(hostAllowed("evilmoel.go.kr", ["moel.go.kr"])).toBe(false);
    expect(hostAllowed("moel.go.kr.evil.com", ["moel.go.kr"])).toBe(false);
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.0.1", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1", "0.0.0.0"]) expect(isPrivateAddress(ip)).toBe(true);
    for (const ip of ["8.8.8.8", "172.32.0.1", "2001:4860::8888"]) expect(isPrivateAddress(ip)).toBe(false);
  });
});

describe("국가법령정보센터 응답 해석", () => {
  it("검색·본문 XML", () => {
    const search = parseLawSearch(
      parseLawXml(`<?xml version="1.0" encoding="UTF-8"?><LawSearch><totalCnt>1</totalCnt><law id="1"><법령일련번호>276853</법령일련번호><현행연혁코드>현행</현행연혁코드><법령명한글><![CDATA[산업안전보건법]]></법령명한글><법령ID>001766</법령ID><공포일자>20250101</공포일자><시행일자>20250601</시행일자><법령구분명>법률</법령구분명><소관부처명>고용노동부</소관부처명><제개정구분명>일부개정</제개정구분명></law></LawSearch>`),
    );
    expect(search.total).toBe(1);
    expect(search.hits[0]).toMatchObject({ mst: "276853", lawId: "001766", name: "산업안전보건법", effectiveAt: "2025-06-01", current: true });
    const doc = parseLawService(
      parseLawXml(
        `<법령><기본정보><법령ID>001766</법령ID><법령명_한글>산업안전보건법</법령명_한글><시행일자>20250601</시행일자></기본정보><조문><조문단위><조문번호>1</조문번호><조문여부>전문</조문여부><조문내용>제1장 총칙</조문내용></조문단위><조문단위><조문번호>38</조문번호><조문여부>조문</조문여부><조문제목>안전조치</조문제목><조문내용>제38조(안전조치)</조문내용><항><항내용>① 사업주는 다음 각 호의 위험을 예방하여야 한다.</항내용><호><호내용>1. 기계로 인한 위험</호내용></호></항></조문단위><조문단위><조문번호>38</조문번호><조문가지번호>2</조문가지번호><조문여부>조문</조문여부><조문내용>제38조의2</조문내용></조문단위></조문></법령>`,
      ),
      "276853",
    );
    expect(doc.name).toBe("산업안전보건법");
    expect(doc.articles.map((a) => a.label)).toEqual(["제38조", "제38조의2"]);
    expect(doc.articles[0].text).toContain("1. 기계로 인한 위험");
    expect(pickArticle(doc, "제38조의2")?.label).toBe("제38조의2");
    expect(() => parseLawService({}, "1")).toThrow();
  });
});

describe("기획실 중복 검사", () => {
  const corpus: CorpusItem[] = [
    { kind: "project", id: "p1", title: "레미콘 차량 끼임 사고 예방", topic: "레미콘 믹서 끼임", body: "", hazards: [], accidentType: "caught", industry: "remicon" },
    { kind: "topic", id: "t1", title: "사무실 화재 대피", topic: "화재", body: "", hazards: [], accidentType: "fire", industry: "general" },
  ];
  it("유사 항목과 이유를 반환, 무관한 항목은 제외", () => {
    const r = findSimilar({ title: "레미콘 차량 끼임 사고 예방 수칙", topic: "레미콘 믹서 끼임", body: "", hazards: [], accidentTypes: ["caught"], industry: "remicon" }, corpus);
    expect(r.map((x) => x.id)).toEqual(["p1"]);
    expect(r[0].reasons.some((x) => x.startsWith("제목 유사"))).toBe(true);
    expect(r[0].reasons).toContain("같은 재해 유형");
  });
  it("재해유형만 같으면 중복으로 보지 않음", () => {
    expect(findSimilar({ title: "완전히 다른 주제", topic: "", body: "", hazards: [], accidentTypes: ["fire"], industry: "" }, corpus)).toEqual([]);
  });
});

describe("AI 검토", () => {
  it("판정 집계·상향", () => {
    expect(worstVerdict(["ok", "check", "expert"])).toBe("expert");
    expect(worstVerdict(["ok", "critical", "expert"])).toBe("critical");
    expect(raiseVerdict("ok", "check")).toBe("check");
    expect(raiseVerdict("critical", "check")).toBe("critical");
  });
  it("법령 언급 추출", () => {
    expect(extractLawMentions("「산업안전보건법」 제38조와 산업안전보건기준에 관한 규칙 제 42 조의 2에 따라")).toEqual(["산업안전보건법 제38조", "산업안전보건기준에 관한 규칙 제42조의2"]);
    expect(extractLawMentions("근로자는 산업안전보건법 제32조에 따른 교육을 받는다")).toEqual(["산업안전보건법 제32조"]);
    expect(extractLawMentions("중대재해 처벌 등에 관한 법률 제4조")).toEqual(["중대재해 처벌 등에 관한 법률 제4조"]);
  });
  it("17개 항목 병합: 누락 항목은 확인 필요, 규칙 점검은 판정을 낮추지 않음", () => {
    const items = mergeReview([{ key: "privacy", verdict: "ok", findings: [], suggestion: "" }, { key: "spelling", verdict: "recommend", findings: ["오타"], suggestion: "수정" }], { privacy: { min: "critical", checks: ["주민번호"] }, spelling: { min: "check", checks: ["x"] } });
    expect(items).toHaveLength(REVIEW_ITEMS.length);
    expect(REVIEW_ITEMS).toHaveLength(17);
    expect(items.find((i) => i.key === "privacy")?.verdict).toBe("critical");
    expect(items.find((i) => i.key === "spelling")?.verdict).toBe("recommend");
    expect(items.find((i) => i.key === "logo")).toMatchObject({ verdict: "check" });
  });
  it("위험성 수준", () => {
    expect(riskLevel(0, 4).label).toBe("미평가");
    expect(riskLevel(4, 3).label).toBe("높음");
    expect(riskLevel(2, 3).label).toBe("보통");
    expect(riskLevel(1, 2).label).toBe("낮음");
  });
});
