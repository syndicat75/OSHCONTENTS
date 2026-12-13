/**
 * 4단계 E2E 모의 응답·서버(실제 외부 호출 없음)
 *  - OpenAI 모의 응답: accident_case_extract / plan_recommendations / content_plan / content_review
 *  - 국가법령정보센터 DRF 모의 서버(lawSearch.do · lawService.do, XML)
 *  - RSS 모의 서버(정보수집 테스트)
 */
import http from "node:http";

const ids = (input, kind) => [...input.matchAll(new RegExp(`\\[[^\\]]*basedOn kind=${kind}\\]\\n([\\s\\S]*?)(?:\\n\\n|$)`, "g"))].flatMap((m) => [...m[1].matchAll(/id=([A-Za-z0-9_-]+) \| ([^|]+)/g)].map((x) => ({ id: x[1], title: x[2].trim() })));

export const SAFETY_RESPONSES = {
  accident_case_extract: () => ({
    title: "레미콘 믹서트럭 슈트 정리 중 끼임",
    occurredAt: "2026-11-03",
    location: "",
    industry: "remicon",
    accidentType: "caught",
    workType: "슈트 청소",
    overview: "근로자A가 회전 중인 슈트를 정리하다 손이 끼였다.",
    result: "",
    directCauses: ["회전 중 슈트에 손 접근"],
    indirectCauses: [],
    rootCauses: [],
    humanFactors: ["작업 서두름"],
    materialFactors: [],
    managementFactors: ["운전 정지 절차 미준수"],
    hazards: ["회전체 끼임"],
    preventions: ["운전 정지 후 청소", "잠금·표지(LOTO)"],
    laws: ["산업안전보건기준에 관한 규칙 제92조"],
    unverifiedNotes: ["발생 장소가 문서에 없음"],
  }),
  plan_recommendations: (input) => {
    const cases = ids(input, "accidentCase");
    const laws = ids(input, "legalReference");
    const fake = { kind: "accidentCase", id: "FAKE_NOT_EXIST", title: "존재하지 않는 사례" };
    return {
      recommendations: [
        {
          title: "슈트 청소 전 반드시 정지! 끼임 예방",
          topic: "레미콘 믹서트럭 슈트 청소 중 끼임 사고 예방",
          reason: "최근 등록된 끼임 사례와 법령 개정을 반영",
          criteria: ["recentCases", "repeated"],
          contentType: "webtoon",
          industry: "remicon",
          accidentType: "caught",
          basedOn: [...cases.slice(0, 1).map((c) => ({ kind: "accidentCase", ...c })), ...laws.slice(0, 1).map((c) => ({ kind: "legalReference", ...c })), fake],
        },
        { title: "겨울철 결빙 미끄럼 주의", topic: "동절기 출하장 결빙", reason: "계절 위험", criteria: ["season"], contentType: "poster", industry: "remicon", accidentType: "fall", basedOn: [] },
        { title: "신규 근로자 TBM", topic: "신규 근로자 교육", reason: "교육 필요", criteria: ["education"], contentType: "tbm", industry: "", accidentType: "", basedOn: [] },
      ],
    };
  },
  content_plan: () => ({
    title: "슈트 청소 전 반드시 정지! 끼임 예방",
    purpose: "슈트 청소 중 끼임 사고 예방",
    background: "최근 등록된 끼임 사례",
    audience: "레미콘 운전원",
    keyMessage: "멈추고, 잠그고, 청소한다",
    accidentTypes: ["끼임"],
    lawCandidates: [
      { lawName: "산업안전보건기준에 관한 규칙", article: "제92조", reason: "정비 등의 작업 시 운전 정지" },
      { lawName: "가상의 법률", article: "제999조", reason: "AI가 만든 후보" },
    ],
    contentTypes: ["웹툰", "포스터"],
    volume: "웹툰 6컷",
    characters: ["김안전 반장", "신입 근로자"],
    storyline: ["도입", "위험 상황", "정지", "교훈"],
    coreRules: ["운전 정지", "잠금·표지", "청소 도구 사용"],
    slogans: ["멈추고 잠그고 청소"],
    distribution: ["TBM", "게시판"],
  }),
  content_review: (input) => ({
    summary: "전반적으로 양호하나 법령 표기 확인이 필요합니다.",
    items: [
      { key: "lawAccuracy", verdict: "ok", findings: [], suggestion: "" },
      { key: "spelling", verdict: "recommend", findings: ["'반드시' 반복"], suggestion: "중복 표현 정리" },
      { key: "ppe", verdict: /input_image/.test(input) ? "ok" : "check", findings: [], suggestion: "" },
      { key: "privacy", verdict: "ok", findings: [], suggestion: "" },
    ],
  }),
};

/* ---------------- 국가법령정보센터 DRF 모의 ---------------- */
export const LAW_STATE = { version: 1 };
const art = (num, title, text, branch = "") =>
  `<조문단위><조문번호>${num}</조문번호>${branch ? `<조문가지번호>${branch}</조문가지번호>` : ""}<조문여부>조문</조문여부><조문제목>${title}</조문제목><조문내용>제${num}조${branch ? `의${branch}` : ""}(${title})</조문내용><항><항내용>${text}</항내용></항></조문단위>`;

function lawXml() {
  const v = LAW_STATE.version;
  const a92 = v === 1 ? "사업주는 기계의 정비·청소 작업을 하는 경우 운전을 정지하여야 한다." : "사업주는 기계의 정비·청소·급유 작업을 하는 경우 운전을 정지하고 잠금장치를 하여야 한다.";
  return `<?xml version="1.0" encoding="UTF-8"?><법령><기본정보><법령ID>007363</법령ID><법령명_한글><![CDATA[산업안전보건기준에 관한 규칙]]></법령명_한글><법종구분>고용노동부령</법종구분><소관부처>고용노동부</소관부처><공포일자>2026010${v}</공포일자><시행일자>2026020${v}</시행일자></기본정보><조문><조문단위><조문번호>1</조문번호><조문여부>전문</조문여부><조문내용>제1편 총칙</조문내용></조문단위>${art(91, "고장난 기계의 정비 등", "사업주는 고장난 기계를 정비하여야 한다.")}${art(92, "정비 등의 작업 시의 운전정지 등", a92)}</조문></법령>`;
}

export function startMockLaw(port = 3198) {
  const log = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    log.push({ path: u.pathname, params: Object.fromEntries(u.searchParams) });
    if (u.searchParams.get("OC") !== "mock-oc") {
      res.writeHead(200, { "content-type": "text/html" });
      return res.end("<html><body>등록되지 않은 사용자입니다</body></html>");
    }
    res.writeHead(200, { "content-type": "application/xml; charset=utf-8" });
    const mst = `10000${LAW_STATE.version}`;
    if (u.pathname.endsWith("/lawSearch.do")) {
      return res.end(
        `<?xml version="1.0" encoding="UTF-8"?><LawSearch><totalCnt>1</totalCnt><law id="1"><법령일련번호>${mst}</법령일련번호><현행연혁코드>현행</현행연혁코드><법령명한글><![CDATA[산업안전보건기준에 관한 규칙]]></법령명한글><법령ID>007363</법령ID><공포일자>2026010${LAW_STATE.version}</공포일자><시행일자>2026020${LAW_STATE.version}</시행일자><법령구분명>고용노동부령</법령구분명><소관부처명>고용노동부</소관부처명><제개정구분명>일부개정</제개정구분명></law></LawSearch>`,
      );
    }
    if (u.pathname.endsWith("/lawService.do")) return res.end(lawXml());
    res.end("<x/>");
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, log })));
}

/* ---------------- RSS 모의 ---------------- */
export function startMockRss(port = 3197) {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/rss+xml; charset=utf-8" });
    res.end(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>모의 보도자료</title>
<item><title>레미콘 공장 끼임 사망사고 발생, 감독 착수</title><link>http://127.0.0.1:${port}/news/1?utm_source=rss</link><description>믹서트럭 슈트 청소 중 끼임</description><pubDate>Tue, 01 Dec 2026 09:00:00 +0900</pubDate></item>
<item><title>레미콘 공장 끼임 사망 사고 발생, 감독 착수</title><link>http://127.0.0.1:${port}/news/2</link><description>같은 보도 다른 주소</description><pubDate>Tue, 01 Dec 2026 10:00:00 +0900</pubDate></item>
<item><title>겨울철 한랭질환 예방 가이드 배포</title><link>http://127.0.0.1:${port}/news/3</link><description>한파 대비</description><pubDate>Wed, 02 Dec 2026 09:00:00 +0900</pubDate></item>
</channel></rss>`);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server })));
}
