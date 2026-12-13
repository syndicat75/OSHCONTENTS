import { describe, expect, it } from "vitest";
import { BUILTIN_TEMPLATES, buildFromBuiltin, fillSlots, fitFontSize, scaleDoc, SAMPLE_SLOTS } from "@/lib/design/templates";
import { composeCardPages, composePoster, readTextSlots, slotImage, splitBullets, REAL_CASE_NOTICE } from "@/lib/design/compose";
import { buildPostHtml, EMPTY_POST, postPlainText, safeUrl, escapeHtml, cardnewsImagePlan } from "@/lib/content/publishing";
import { changedTopicFields, imageSizeFor, mmToPx, needsSourceUpdate, paperMm, paperPx, rolesForCount, type CardCopy, type CardnewsBasics, type PosterBasics, type TopicFields } from "@/lib/domain/content";
import { buildGridLayout } from "@/lib/webtoon/layout";
import type { EditorDoc, TextLayer, WebtoonPanel } from "@/lib/domain/webtoon";

const EMPTY_TOPIC: TopicFields = { title: "", topic: "", industry: "", accidentType: "", workType: "", summary: "", hazards: [], causes: [], preventions: [], rules: [], keyMessage: "", laws: [], notes: "" };

const POSTER: PosterBasics = {
  title: "3점 지지",
  topic: "믹서트럭 하차",
  posterType: "prevention",
  design: "illustration",
  paper: "A4",
  orientation: "portrait",
  customMm: { w: 210, h: 297 },
  brandId: null,
  characterIds: [],
  industry: "",
  accidentType: "",
  message: "",
  templateKey: "poster-classic",
  basedOnRealAccident: true,
};

describe("규격 계산", () => {
  it("A4·A3·가로·사용자 지정 크기를 150DPI 픽셀로 바꾼다", () => {
    expect(paperMm(POSTER)).toEqual({ w: 210, h: 297 });
    expect(paperPx(POSTER)).toEqual({ width: mmToPx(210), height: mmToPx(297) });
    expect(paperPx({ ...POSTER, paper: "A3" }).width).toBe(mmToPx(297));
    expect(paperMm({ ...POSTER, paper: "A3", orientation: "landscape" })).toEqual({ w: 420, h: 297 });
    expect(paperMm({ ...POSTER, paper: "custom", customMm: { w: 500, h: 700 } })).toEqual({ w: 500, h: 700 });
    // 300DPI 출력 = 2배
    expect(Math.round(((paperPx(POSTER).width * 2) / 210) * 25.4)).toBeGreaterThanOrEqual(299);
  });
  it("이미지 생성 크기는 가장 가까운 비율", () => {
    expect(imageSizeFor(1240, 1754)).toBe("1024x1536");
    expect(imageSizeFor(1200, 630)).toBe("1536x1024");
    expect(imageSizeFor(1080, 1080)).toBe("1024x1024");
  });
  it("카드뉴스 기본 8장 구성과 페이지 수 조정", () => {
    expect(rolesForCount(8)).toEqual(["cover", "problem", "case", "hazards", "causes", "method", "rules", "closing"]);
    const r5 = rolesForCount(5);
    expect(r5).toHaveLength(5);
    expect(r5[0]).toBe("cover");
    expect(r5[r5.length - 1]).toBe("closing");
    const r10 = rolesForCount(10);
    expect(r10).toHaveLength(10);
    expect(r10.at(-1)).toBe("closing");
    expect(rolesForCount(99)).toHaveLength(20);
    expect(rolesForCount(1)).toHaveLength(3);
  });
});

describe("템플릿 슬롯", () => {
  it("모든 내장 템플릿이 규격 안에 내용 자리를 만든다", () => {
    for (const t of BUILTIN_TEMPLATES) {
      for (const role of [undefined, "cover", "body", "closing"]) {
        const d = buildFromBuiltin(t.key, t.width, t.height, undefined, role);
        expect(d.layers.length).toBeGreaterThan(0);
        // 장식 도형은 가장자리 밖으로 나갈 수 있으나, 내용 자리(슬롯)는 규격 안에 있어야 한다
        for (const l of d.layers.filter((x) => x.slot)) {
          expect(l.x).toBeGreaterThanOrEqual(0);
          expect(l.y).toBeGreaterThanOrEqual(0);
          expect(l.x + l.width).toBeLessThanOrEqual(t.width + 1);
          expect(l.y + l.height).toBeLessThanOrEqual(t.height + 1);
        }
      }
    }
  });

  it("긴 문구는 글자 크기를 줄여 상자에 맞춘다", () => {
    expect(fitFontSize("짧은 제목", 600, 100, 40)).toBe(40);
    const small = fitFontSize("아주 긴 제목 ".repeat(30), 600, 100, 40);
    expect(small).toBeLessThan(40);
    expect(small).toBeGreaterThanOrEqual(10);
  });

  it("fillSlots: 글자·수칙·로고(원본)·안내문을 채우고 원래 크기 기준으로 다시 맞춘다", () => {
    const d = buildFromBuiltin("poster-classic", 1240, 1754);
    const logo = { path: "orgs/o/brands/logo.png", url: "u" };
    const filled = fillSlots(d, { ...SAMPLE_SLOTS, logo, notice: null });
    const t = readTextSlots(filled);
    expect(t.title).toBe(SAMPLE_SLOTS.title);
    expect(splitBullets(t.rules)).toEqual(SAMPLE_SLOTS.rules);
    const logoLayer = filled.layers.find((l) => l.slot === "logo");
    expect(logoLayer && "path" in logoLayer && logoLayer.path).toBe(logo.path);
    expect(filled.layers.some((l) => l.slot === "notice")).toBe(false);
    // 긴 제목 → 줄어듦 → 다시 짧은 제목 → 원래 크기 복귀
    const longT = fillSlots(d, { title: "긴 제목 ".repeat(40) });
    const shortT = fillSlots(longT, { title: "짧게" });
    const size = (doc: EditorDoc) => (doc.layers.find((l) => l.slot === "title") as TextLayer).fontSize;
    expect(size(longT)).toBeLessThan(size(d));
    expect(size(shortT)).toBe(size(d));
  });

  it("로고 없음(null)이면 로고 자리를 제거하고, 이미지 null은 빈 자리로 둔다", () => {
    const d = buildFromBuiltin("poster-classic", 1240, 1754);
    const f = fillSlots(d, { logo: null, image: null });
    expect(f.layers.some((l) => l.slot === "logo")).toBe(false);
    expect(slotImage(f)).toBeNull();
    const withImg = fillSlots(f, { image: { path: "p.png", url: "u" } });
    expect(slotImage(withImg)?.path).toBe("p.png");
  });

  it("scaleDoc: A4 → A3 비례 조정", () => {
    const d = buildFromBuiltin("poster-rules", 1240, 1754);
    const s = scaleDoc(d, 1754, 2480);
    expect(s.width).toBe(1754);
    const a = d.layers.find((l) => l.slot === "title") as TextLayer;
    const b = s.layers.find((l) => l.slot === "title") as TextLayer;
    expect(b.fontSize).toBeGreaterThan(a.fontSize);
    expect(Math.abs(b.width / a.width - 1754 / 1240)).toBeLessThan(0.01);
  });
});

describe("포스터·카드뉴스 구성", () => {
  it("실제 사례 기반이면 안내문 포함, 로고는 원본 경로", () => {
    const brand = { id: "b", companyName: "ㅇㅇ레미콘", footerText: "안전제일", primaryColor: "#123456", secondaryColor: "#abcdef", logo: { path: "orgs/o/brands/l.png", url: "u", name: "l.png", size: 1, contentType: "image/png" } } as never;
    const page = composePoster({ basics: POSTER, copy: { title: "T", subtitle: "S", slogan: "G", rules: ["a", "b"], causes: [], body: "", imagePrompt: "" }, brand, image: null, templates: [] });
    const t = readTextSlots(page.doc);
    expect(t.title).toBe("T");
    expect(page.doc.layers.find((l) => l.slot === "notice" && "text" in l && l.text === REAL_CASE_NOTICE)).toBeTruthy();
    expect(page.doc.layers.find((l) => l.type === "logo" || l.slot === "logo")).toMatchObject({ path: "orgs/o/brands/l.png" });
    expect(page.doc.width).toBe(paperPx(POSTER).width);
  });

  it("카드뉴스: 페이지 수만큼 만들고 다시 구성해도 페이지 ID·이미지를 유지", () => {
    const basics: CardnewsBasics = { title: "C", topic: "t", pageCount: 8, roles: rolesForCount(8), size: "portrait", design: "illustration", brandId: null, characterIds: [], industry: "", accidentType: "", message: "", templateKey: "card-clean", basedOnRealAccident: false };
    const copy: CardCopy[] = basics.roles.map((role, i) => ({ role, title: `제목${i + 1}`, body: "본문", bullets: ["하나", "둘"], imagePrompt: "" }));
    const pages = composeCardPages({ basics, copy, brand: null, templates: [] });
    expect(pages).toHaveLength(8);
    expect(pages[0].doc.width).toBe(1080);
    expect(pages[0].doc.height).toBe(1350);
    expect(readTextSlots(pages[3].doc).pageNo).toBe("4 / 8");
    const withImg = pages.map((p, i) => (i === 2 && p.doc.layers.some((l) => l.slot === "image") ? { ...p, doc: fillSlots(p.doc, { image: { path: "img.png", url: "u" } }) } : p));
    const again = composeCardPages({ basics, copy: copy.map((c) => ({ ...c, title: c.title + "!" })), brand: null, templates: [], previous: withImg });
    expect(again.map((p) => p.id)).toEqual(pages.map((p) => p.id));
    if (withImg[2].doc.layers.some((l) => l.slot === "image")) expect(slotImage(again[2].doc)?.path).toBe("img.png");
    expect(readTextSlots(again[1].doc).title).toBe("제목2!");
  });

  it("게시 이미지 계획: 카드 페이지마다 1장", () => {
    expect(cardnewsImagePlan(null, 3)).toHaveLength(3);
  });
});

describe("홈페이지 게시 HTML", () => {
  it("모든 값을 이스케이프하고 스크립트를 넣지 않는다", () => {
    const post = { ...EMPTY_POST, title: "<script>alert(1)</script>", intro: "a & b", rules: ['"q"'], laws: [{ name: "산업안전보건법", article: "제38조", note: "<b>" }], hashtags: ["안전", "#추락"] };
    const html = buildPostHtml(post, { images: [{ src: "images/01.jpg", alt: 'x" onerror="1' }], homepageUrl: "javascript:alert(1)", company: "회사" });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('alt="x&quot; onerror=&quot;1"');
    expect(html).not.toContain("javascript:");
    expect(html).toContain("원문에서 최신 내용을 확인");
    expect(html).toContain("#안전 #추락");
    expect(escapeHtml("'")).toBe("&#39;");
  });
  it("safeUrl은 http(s)만 허용", () => {
    expect(safeUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(safeUrl("data:text/html,x")).toBe("");
    expect(safeUrl("not a url")).toBe("");
  });
  it("텍스트 버전은 법령을 '원문 확인 필요'로 표시", () => {
    const txt = postPlainText({ ...EMPTY_POST, title: "T", laws: [{ name: "법", article: "1조", note: "" }] });
    expect(txt).toContain("관련 법령(원문 확인 필요)");
    expect(txt.startsWith("T")).toBe(true);
  });
});

describe("원소스 멀티유즈", () => {
  it("연결 당시보다 새 버전이면 변경 확인 필요", () => {
    expect(needsSourceUpdate({ version: 1 }, { version: 2 })).toBe(true);
    expect(needsSourceUpdate({ version: 2 }, { version: 2 })).toBe(false);
    expect(needsSourceUpdate(null, { version: 2 })).toBe(false);
    expect(needsSourceUpdate({}, { version: 1 })).toBe(true);
  });
  it("바뀐 항목만 찾는다", () => {
    const a = { ...EMPTY_TOPIC, title: "A", rules: ["x"] };
    expect(changedTopicFields(a, { ...a })).toEqual([]);
    expect(changedTopicFields(a, { ...a, rules: ["x", "y"], summary: "s" }).sort()).toEqual(["rules", "summary"]);
  });
});

describe("웹툰 격자 배치", () => {
  const panels = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, order: i, scene: "", dialogue: [{ speaker: "", text: "대사" }], images: [], currentImageId: null }) as unknown as WebtoonPanel);
  it("2열 6컷: 컷 자리 슬롯과 위치", () => {
    const d = buildGridLayout({ basics: { title: "T", series: "", episodeNo: 1, format: "square", basedOnRealAccident: false }, panels, columns: 2 });
    const cells = d.layers.filter((l) => l.type === "panel");
    expect(cells).toHaveLength(6);
    expect(cells.map((c) => c.slot)).toEqual(["panel:0", "panel:1", "panel:2", "panel:3", "panel:4", "panel:5"]);
    expect(cells[0].y).toBe(cells[1].y);
    expect(cells[2].y).toBeGreaterThan(cells[0].y);
    for (const l of d.layers) expect(l.y + l.height).toBeLessThanOrEqual(d.height);
  });
});
