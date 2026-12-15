import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";
import * as Docx from "docx";
import { composeEduSlides, composeQuizPages, composeTbmPage, composeEbookCover, tableLayers, SLIDE_W, SLIDE_H, A4_W, A4_H } from "@/lib/design/education";
import { BUILTIN_TEMPLATES } from "@/lib/design/templates";
import { buildPptx, collectTables } from "@/lib/export/pptx";
import { buildDocx } from "@/lib/export/docx";
import { assessmentBlocks, handoutBlocks, instructorBlocks, lessonPlanBlocks, tbmBlocks } from "@/lib/export/edu-docs";
import { normalizeMaterial, EducationSchema } from "@/lib/content/edu-schemas";
import { riskGrade, riskScore, timeCoverage, type EducationBasics, type EducationMaterial, type TbmBasics, type TbmSheet } from "@/lib/domain/education";
import { DEFAULT_EBOOK_BASICS, DEFAULT_EDUCATION_BASICS, DEFAULT_TBM_BASICS } from "@/lib/data/content";
import { contentReviewText } from "@/lib/content/text";
import type { BrandProfile } from "@/lib/domain/types";
import type { EducationContent } from "@/lib/domain/content";

const BASICS: EducationBasics = { ...DEFAULT_EDUCATION_BASICS, title: "지게차 안전작업", durationMin: 30, eduType: "risk-assessment", audience: "물류센터 근로자" };
const empty = { headers: [], rows: [] };
export const MATERIAL: EducationMaterial = {
  lessonPlan: { objectives: ["지게차 위험요인 이해"], preparation: ["빔프로젝터"], timeline: [{ minutes: 5, activity: "도입", method: "강의" }] },
  instructorGuide: "질문으로 시작합니다.",
  slides: [
    { layout: "cover", title: "지게차 안전작업", bullets: [], notes: "인사", minutes: 1, table: empty, imagePrompt: "" },
    { layout: "bullets", title: "지게차 주요 위험", bullets: ["후진 시 충돌", "화물 낙하"], notes: "후진할 때 사각지대가 큽니다.", minutes: 4, table: empty, imagePrompt: "forklift" },
    { layout: "table", title: "점검표", bullets: [], notes: "점검 항목 설명", minutes: 3, table: { headers: ["항목", "기준"], rows: [{ cells: ["브레이크", "정상"] }, { cells: ["경광등", "점등"] }] }, imagePrompt: "" },
    { layout: "hazards", title: "위험요인과 대책", bullets: [], notes: "", minutes: 4, table: empty, imagePrompt: "" },
    { layout: "risk", title: "위험성평가", bullets: [], notes: "", minutes: 4, table: empty, imagePrompt: "" },
    { layout: "compare", title: "작업방법 비교", bullets: [], notes: "", minutes: 3, table: empty, imagePrompt: "" },
    { layout: "case", title: "재해사례", bullets: [], notes: "", minutes: 3, table: empty, imagePrompt: "" },
    { layout: "law", title: "관련 법령", bullets: [], notes: "", minutes: 2, table: empty, imagePrompt: "" },
    { layout: "quiz", title: "확인 문제", bullets: [], notes: "정답 ②", minutes: 2, table: empty, imagePrompt: "" },
    { layout: "summary", title: "핵심 요약", bullets: [], notes: "", minutes: 2, table: empty, imagePrompt: "" },
  ],
  hazards: [{ hazard: "후진 중 보행자 충돌", cause: "사각지대", likelihood: 4, severity: 4, controls: ["유도자 배치", "후방 카메라"] }],
  comparisons: [{ situation: "화물 운반", wrong: "포크를 높이 든 채 주행", right: "포크를 낮추고 주행" }],
  cases: [{ title: "[가상 예시] 후진 충돌", summary: "후진 중 충돌", causes: ["유도자 없음"], lesson: "유도자 배치", caseId: "", fromDb: false, verified: false, sourceName: "" }],
  laws: [{ lawName: "산업안전보건기준에 관한 규칙", article: "제172조", summary: "접촉 방지", obligation: "mandatory", appliesTo: "차량계 하역운반기계", effectiveAt: "", matchedRefId: null, verified: false }],
  mcq: [{ question: "지게차 주행 시 포크 높이는?", choices: ["최대한 높게", "지면에서 낮게", "상관없음", "중간"], answer: 1, explanation: "낮게" }],
  ox: [{ statement: "지게차에 사람을 태워도 된다.", answer: false, explanation: "탑승 금지" }],
  activities: [{ kind: "discussion", title: "우리 현장 사각지대", minutes: 2, guide: "도면에 표시", questions: ["어디가 위험한가?"] }],
  summary: ["유도자 배치", "포크 낮게"],
  handout: { title: "지게차 안전수칙", intro: "핵심만", points: ["유도자"], dos: ["안전벨트"], donts: ["탑승 금지"], emergency: "즉시 정지 후 보고" },
};
const BRAND = { id: "b1", companyName: "안전물류(주)", footerText: "안전보건팀", primaryColor: "#0F766E", secondaryColor: "#F59E0B", logo: { path: "orgs/o/brand/logo.png", url: "u" } } as unknown as BrandProfile;

describe("위험성평가(가능성 5 × 중대성 4)", () => {
  it("점수와 등급을 계산하고 범위를 보정한다", () => {
    expect(riskScore(4, 4)).toBe(16);
    expect(riskScore(9, 0)).toBe(5);
    expect(riskGrade(16).tone).toBe("critical");
    expect(riskGrade(12).tone).toBe("high");
    expect(riskGrade(6).tone).toBe("mid");
    expect(riskGrade(4).tone).toBe("low");
  });
  it("AI 출력의 범위를 보정한다(가능성·중대성·정답 번호·첫 장 표지)", () => {
    const raw = EducationSchema.parse({ ...MATERIAL, slides: MATERIAL.slides.slice(1), hazards: [{ ...MATERIAL.hazards[0], likelihood: 9, severity: 0 }], mcq: [{ ...MATERIAL.mcq[0], answer: 7 }] });
    const m = normalizeMaterial(raw);
    expect(m.slides[0].layout).toBe("cover");
    expect(m.hazards[0]).toMatchObject({ likelihood: 5, severity: 1 });
    expect(m.mcq[0].answer).toBe(3);
  });
  it("교육시간 충족 여부(±15%)", () => {
    const c = timeCoverage(MATERIAL, 30);
    expect(c.total).toBe(30);
    expect(c.ok).toBe(true);
    expect(timeCoverage(MATERIAL, 60).ok).toBe(false);
  });
});

describe("교육 슬라이드 자동 구성", () => {
  const pages = composeEduSlides({ basics: BASICS, material: MATERIAL, brand: BRAND, templates: [] });
  it("슬라이드 수·크기가 맞고 표지를 제외한 모든 슬라이드에 하단 중앙 로고가 있다", () => {
    expect(pages).toHaveLength(MATERIAL.slides.length);
    expect(pages.every((p) => p.doc.width === SLIDE_W && p.doc.height === SLIDE_H)).toBe(true);
    expect(pages[0].doc.layers.some((l) => l.type === "logo")).toBe(false);
    for (const p of pages.slice(1)) {
      const logo = p.doc.layers.find((l) => l.type === "logo");
      expect(logo && logo.type === "logo" && logo.path).toBe("orgs/o/brand/logo.png");
      expect(Math.abs(logo!.x + logo!.width / 2 - SLIDE_W / 2)).toBeLessThan(2);
      expect(logo!.y).toBeGreaterThan(SLIDE_H * 0.85);
    }
  });
  it("위험요인과 감소대책을 색으로 구분하고, 사례·법령은 출처·검증 상태를 표시한다", () => {
    const hz = pages[3].doc.layers;
    expect(hz.some((l) => l.type === "rect" && l.fill === "#FEF2F2")).toBe(true);
    expect(hz.some((l) => l.type === "rect" && l.fill === "#F0FDF4")).toBe(true);
    const caseText = pages[6].doc.layers.map((l) => (l.type === "text" ? l.text : "")).join(" ");
    expect(caseText).toContain("가상 예시");
    const lawText = pages[7].doc.layers.map((l) => (l.type === "text" ? l.text : "")).join(" ");
    expect(lawText).toContain("법적 의무");
    expect(lawText).toContain("미검증");
    expect(lawText).toContain("미확인");
  });
  it("위험성평가 표에 점수와 등급이 들어간다", () => {
    const t = pages[4].doc.layers.map((l) => (l.type === "text" ? l.text : "")).join(" ");
    expect(t).toContain("16 매우 높음");
  });
  it("다시 구성해도 페이지 ID와 넣어 둔 이미지를 유지한다", () => {
    const withImg = pages.map((p) => ({ ...p, doc: { ...p.doc, layers: p.doc.layers.map((l) => (l.slot === "image" && l.type === "image" ? { ...l, path: "x.png", url: "x" } : l)) } }));
    const again = composeEduSlides({ basics: BASICS, material: MATERIAL, brand: BRAND, templates: [], previous: withImg });
    expect(again.map((p) => p.id)).toEqual(pages.map((p) => p.id));
    const img = again[1].doc.layers.find((l) => l.slot === "image");
    expect(img && img.type === "image" && img.path).toBe("x.png");
  });
  it("모든 교육·TBM·전자책 내장 템플릿이 존재하고 템플릿을 바꿔도 구성된다", () => {
    for (const key of ["edu-clean", "edu-band", "edu-dark"]) {
      const p = composeEduSlides({ basics: { ...BASICS, templateKey: key }, material: MATERIAL, brand: null, templates: [] });
      expect(p[1].doc.layers.some((l) => l.slot === "title")).toBe(true);
    }
    expect(BUILTIN_TEMPLATES.filter((t) => t.kind === "education")).toHaveLength(3);
    expect(BUILTIN_TEMPLATES.filter((t) => t.kind === "tbm")).toHaveLength(2);
    expect(BUILTIN_TEMPLATES.filter((t) => t.kind === "ebook")).toHaveLength(2);
  });
});

describe("표 레이어", () => {
  it("행·열 슬롯을 만들고 영역을 넘으면 글자를 줄인다", () => {
    const data = [["a", "b"], ...Array.from({ length: 10 }, () => ["긴 내용 ".repeat(20), "x"])];
    const t = tableLayers("T1", { x: 0, y: 0, w: 800, h: 400 }, data, { headerFill: "#000000", fontSize: 30 });
    expect(t.layers.filter((l) => l.slot?.startsWith("cell:T1:"))).toHaveLength(22);
    expect(t.overflow).toBe(true);
    const fs = (t.layers.find((l) => l.slot === "cell:T1:1:0") as { fontSize: number }).fontSize;
    expect(fs).toBeLessThan(30);
    const fit = tableLayers("T2", { x: 0, y: 0, w: 800, h: 400 }, [["a", "b"], ...Array.from({ length: 4 }, () => ["내용 ".repeat(15), "x"])], { headerFill: "#000000", fontSize: 30 });
    expect(fit.overflow).toBe(false);
    expect(fit.height).toBeLessThanOrEqual(400);
  });
});

describe("PowerPoint 내보내기", () => {
  it("편집 가능한 글상자·도형·표·발표자 노트를 만든다", async () => {
    const pages = composeEduSlides({ basics: BASICS, material: MATERIAL, brand: BRAND, templates: [] });
    const tables = collectTables(pages[2].doc).tables;
    expect(tables).toHaveLength(1);
    expect(tables[0]).toMatchObject({ rows: 3, cols: 2 });
    const pptx = await buildPptx(PptxGenJS, pages.map((p, i) => ({ doc: p.doc, notes: MATERIAL.slides[i].notes })), {
      title: "지게차",
      company: "안전물류(주)",
      loadImage: async () => "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    });
    const buf = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
    const zip = await JSZip.loadAsync(buf);
    const slideFiles = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
    expect(slideFiles).toHaveLength(MATERIAL.slides.length);
    const s3 = await zip.file("ppt/slides/slide3.xml")!.async("string");
    expect(s3).toContain("<a:tbl>");
    expect(s3).toContain("브레이크");
    expect(s3).toContain("Noto Sans KR");
    const notes = Object.keys(zip.files).filter((f) => /notesSlide\d+\.xml$/.test(f));
    expect(notes.length).toBeGreaterThan(0);
    const n2 = await zip.file("ppt/notesSlides/notesSlide2.xml")!.async("string");
    expect(n2).toContain("사각지대");
    const s2 = await zip.file("ppt/slides/slide2.xml")!.async("string");
    expect(s2).toContain("<p:pic>");
  });
});

describe("Word 내보내기", () => {
  it("교안·강사용·배포용·평가문제·TBM 문서를 만든다", async () => {
    const docs = [
      lessonPlanBlocks(BASICS, MATERIAL, "안전물류(주)"),
      instructorBlocks(BASICS, MATERIAL),
      handoutBlocks(BASICS, MATERIAL),
      assessmentBlocks("지게차", { mcq: MATERIAL.mcq, ox: MATERIAL.ox }),
    ];
    for (const blocks of docs) {
      const d = buildDocx(Docx, { title: "t", blocks });
      const buf = await Docx.Packer.toBuffer(d);
      const xml = await (await JSZip.loadAsync(buf)).file("word/document.xml")!.async("string");
      expect(xml.length).toBeGreaterThan(500);
    }
    const lp = await (await JSZip.loadAsync(await Docx.Packer.toBuffer(buildDocx(Docx, { title: "t", blocks: docs[0] })))).file("word/document.xml")!.async("string");
    expect(lp).toContain("법적 의무");
    expect(lp).toContain("미검증");
    expect(lp).toContain("AI가 작성한 초안");
    const ins = await (await JSZip.loadAsync(await Docx.Packer.toBuffer(buildDocx(Docx, { title: "t", blocks: docs[1] })))).file("word/document.xml")!.async("string");
    expect(ins).toContain("후진할 때 사각지대가 큽니다.");
    const as = await (await JSZip.loadAsync(await Docx.Packer.toBuffer(buildDocx(Docx, { title: "t", blocks: docs[3] })))).file("word/document.xml")!.async("string");
    expect(as.indexOf("정답 및 해설")).toBeGreaterThan(as.indexOf("지게차 주행 시 포크 높이는?"));
  });
});

describe("TBM·퀴즈·전자책 구성", () => {
  const tb: TbmBasics = { ...DEFAULT_TBM_BASICS, title: "고소작업", workName: "고소작업대 배관 작업", workContent: "천장 배관 교체", participantRows: 10 };
  const sheet: TbmSheet = { hazards: ["추락"], checks: ["안전대 점검"], controls: ["안전대 체결"], ppe: ["안전모"], emergency: ["119 신고"], discussion: ["오늘 위험한 곳은?"], keyMessage: "안전대는 생명줄", script: [{ time: "0:00~1:00", text: "인사" }] };
  it("TBM A4 양식: 10개 항목과 참여자 확인란", () => {
    const p = composeTbmPage({ basics: tb, sheet, brand: BRAND, templates: [], templateKey: tb.templateKey });
    expect(p.doc.width).toBe(A4_W);
    expect(p.doc.height).toBe(A4_H);
    const all = p.doc.layers.map((l) => (l.type === "text" ? l.text : "")).join("|");
    for (const k of ["작업명", "작업 내용", "주요 유해·위험요인", "작업 전 확인사항", "위험성 감소대책", "개인보호구 착용사항", "비상시 조치사항", "근로자 토의사항", "핵심 안전 메시지", "참여자 확인란"]) expect(all).toContain(k);
    expect(p.doc.layers.every((l) => l.y + l.height <= A4_H + 1)).toBe(true);
    const sign = collectTables(p.doc).tables.find((t) => t.cols === 8);
    expect(sign?.rows).toBe(6);
  });
  it("TBM Word 문서", async () => {
    const buf = await Docx.Packer.toBuffer(buildDocx(Docx, { title: "t", blocks: tbmBlocks(tb, sheet) }));
    const xml = await (await JSZip.loadAsync(buf)).file("word/document.xml")!.async("string");
    expect(xml).toContain("참여자 확인란");
    expect(xml).toContain("TBM 진행 대본");
  });
  it("퀴즈 A4: 문제지와 정답지를 나누고 많으면 여러 쪽", () => {
    const many = { mcq: Array.from({ length: 20 }, () => MATERIAL.mcq[0]), ox: Array.from({ length: 10 }, () => MATERIAL.ox[0]) };
    const pages = composeQuizPages({ title: "퀴즈", set: many, brand: null });
    const q = pages.filter((p) => p.role === "questions");
    const a = pages.filter((p) => p.role === "answers");
    expect(q.length).toBeGreaterThan(1);
    expect(a.length).toBeGreaterThan(0);
    for (const p of pages) expect(p.doc.layers.every((l) => l.y + l.height <= A4_H)).toBe(true);
  });
  it("전자책 표지: 판형 크기와 제목·저자·발행기관", () => {
    const c = composeEbookCover({ basics: { ...DEFAULT_EBOOK_BASICS, title: "안전 웹툰 모음", author: "안전보건팀", publisher: "안전물류(주)" }, brand: BRAND, templates: [], templateKey: "ebook-classic", image: null });
    expect(c.doc.width).toBe(874);
    const t = c.doc.layers.map((l) => (l.type === "text" ? l.text : "")).join("|");
    expect(t).toContain("안전 웹툰 모음");
    expect(t).toContain("지은이 안전보건팀");
  });
});

describe("AI 검토 입력(교육자료)", () => {
  it("교육 설정·법령 구분·사례 구분·강사 설명을 포함한다", () => {
    const c = { kind: "education", basics: BASICS, copy: MATERIAL, pages: [], images: [] } as unknown as EducationContent;
    const { text, lawTexts } = contentReviewText(c);
    expect(text).toContain("위험성평가 교육");
    expect(text).toContain("법적 의무");
    expect(text).toContain("가상 예시");
    expect(lawTexts[0]).toContain("제172조");
  });
});

/** Firestore는 배열 안의 배열을 저장할 수 없다 */
function nestedArrayPath(v: unknown, path = "$"): string | null {
  if (Array.isArray(v)) {
    for (const [i, x] of v.entries()) {
      if (Array.isArray(x)) return `${path}[${i}]`;
      const r = nestedArrayPath(x, `${path}[${i}]`);
      if (r) return r;
    }
  } else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      const r = nestedArrayPath(x, `${path}.${k}`);
      if (r) return r;
    }
  }
  return null;
}

describe("Firestore 저장 형식", () => {
  it("AI 결과 정규화·자동 구성 결과에 배열 안의 배열이 없다", () => {
    const m = normalizeMaterial(EducationSchema.parse({ ...MATERIAL, slides: MATERIAL.slides.map((s) => ({ ...s, table: { headers: s.table.headers, rows: s.table.rows.map((r) => r.cells) } })) }));
    expect(m.slides[2].table.rows[0]).toEqual({ cells: ["브레이크", "정상"] });
    expect(nestedArrayPath(m)).toBeNull();
    expect(nestedArrayPath(composeEduSlides({ basics: BASICS, material: m, brand: BRAND, templates: [] }))).toBeNull();
    const tb = { ...DEFAULT_TBM_BASICS, title: "TBM", workName: "배관", workContent: "교체" };
    const sheet: TbmSheet = { hazards: ["추락"], checks: ["발판"], controls: ["안전대"], ppe: ["안전모"], emergency: ["119"], discussion: ["?"], keyMessage: "걸고 일한다", script: [{ time: "0:00", text: "시작" }] };
    expect(nestedArrayPath(composeTbmPage({ basics: tb, sheet, brand: BRAND, templates: [], templateKey: tb.templateKey }))).toBeNull();
    expect(nestedArrayPath(composeQuizPages({ title: "퀴즈", set: { mcq: m.mcq, ox: m.ox }, brand: BRAND }))).toBeNull();
  });
});
