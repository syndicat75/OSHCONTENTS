import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { layoutBook, splitToFit, type BookLayoutInput } from "@/lib/ebook/paginate";
import { blocksToXhtml, buildEpub, escapeXml } from "@/lib/ebook/epub";
import { ebookPagePx } from "@/lib/design/education";
import { DEFAULT_EBOOK_BASICS } from "@/lib/data/content";

const { width, height } = ebookPagePx("A5");
const longPara = "지게차 운행 전에는 포크·체인·브레이크·경음기를 점검하고, 작업장 내 제한속도를 지키며, 보행자 통로와 분리된 경로로 운행한다. ".repeat(12);

function input(over: Partial<BookLayoutInput> = {}): BookLayoutInput {
  return {
    meta: { ...DEFAULT_EBOOK_BASICS, title: "안전보건 모음집", subtitle: "2026", author: "안전보건팀", publisher: "테스트(주)", footer: "사내 교육용" },
    width,
    height,
    colors: { primary: "#1D4ED8", secondary: "#F59E0B" },
    logo: { path: "orgs/o1/brand/logo.png", url: "" },
    company: "테스트(주)",
    cover: null,
    preface: "이 책을 펴내며 현장의 안전을 생각합니다.",
    chapters: [
      { title: "지게차", blocks: [{ type: "h2", text: "점검" }, ...Array.from({ length: 6 }, () => ({ type: "p" as const, text: longPara }))] },
      { title: "추락", blocks: [{ type: "image", key: "mem:1", width: 800, height: 1100, caption: "웹툰 1/1" }, { type: "bullet", text: "안전대 체결" }, { type: "note", text: "가상 예시" }] },
    ],
    references: ["산업안전보건기준에 관한 규칙"],
    sources: ["웹툰 「추락」 — 사내 제작"],
    ...over,
  };
}

const texts = (doc: { layers: { type: string; text?: string }[] }) => doc.layers.filter((l) => l.type === "text").map((l) => l.text ?? "");

describe("전자책 쪽 배치", () => {
  it("표지·머리말·목차·챕터·참고문헌·판권 순서와 자동 목차 쪽 번호", () => {
    const r = layoutBook(input());
    const labels = r.pages.map((p) => p.label);
    expect(labels[0]).toBe("표지");
    expect(labels[1]).toBe("머리말");
    expect(labels[2]).toBe("목차");
    expect(labels.at(-1)).toBe("판권");
    expect(labels).toContain("참고문헌·출처");
    // 긴 본문은 여러 쪽으로 나뉜다
    expect(labels.filter((l) => l === "1장").length).toBeGreaterThan(1);
    // 목차의 쪽 번호가 실제 챕터 시작 쪽을 가리킨다
    expect(r.toc[0].title).toContain("지게차");
    expect(r.pages[r.toc[0].page - 1].label).toBe("1장");
    expect(r.pages[r.toc[1].page - 1].label).toBe("2장");
    const tocText = texts(r.pages[2].doc).join("\n");
    expect(tocText).toContain("지게차");
    expect(tocText).toContain(String(r.toc[1].page));
    // 쪽 번호·바닥글·로고(본문)
    const body = r.pages[3].doc;
    expect(texts(body)).toContain(String(r.pages[3].number));
    expect(texts(body)).toContain("사내 교육용");
    expect(body.layers.some((l) => l.type === "logo")).toBe(true);
    // 그림 블록은 mem: 키 이미지 레이어
    expect(r.pages.some((p) => p.doc.layers.some((l) => l.type === "image" && (l as { path?: string }).path === "mem:1"))).toBe(true);
    // 판권에 발행 정보
    const colophon = texts(r.pages.at(-1)!.doc).join("\n");
    expect(colophon).toContain("테스트(주)");
    expect(colophon).toContain(DEFAULT_EBOOK_BASICS.edition);
    // 모든 글 레이어가 쪽 안에 있다
    for (const p of r.pages) for (const l of p.doc.layers) expect(l.y + l.height).toBeLessThanOrEqual(height + 1);
  });

  it("쪽 번호·로고 끄기, 머리말 없음", () => {
    const r = layoutBook(input({ preface: "", meta: { ...input().meta, pageNumbers: false, showLogo: false } }));
    expect(r.pages[1].label).toBe("목차");
    const body = r.pages[2].doc;
    expect(body.layers.some((l) => l.type === "logo")).toBe(false);
    expect(texts(body)).not.toContain("3");
  });

  it("splitToFit는 남은 높이에 맞춰 자르고 나머지를 돌려준다", () => {
    const [head, tail] = splitToFit(longPara, 600, 22, 120);
    expect(head.length).toBeGreaterThan(0);
    expect(tail.length).toBeGreaterThan(0);
    expect((head + tail).replace(/\s/g, "")).toBe(longPara.replace(/\s/g, ""));
  });
});

describe("EPUB", () => {
  it("mimetype 첫 항목·무압축, OPF·nav·NCX·이미지 포함", async () => {
    const img = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const zip = await buildEpub(JSZip, {
      identifier: "urn:uuid:test-1",
      title: "안전 <모음집> & 사례",
      author: "안전보건팀",
      publisher: "테스트(주)",
      date: "2026-12-01",
      modified: "2026-12-13T00:00:00Z",
      cover: { id: "cover-image", href: "images/cover.jpg", mime: "image/jpeg", data: img },
      sections: [
        { id: "preface", title: "머리말", inToc: true, html: blocksToXhtml([{ type: "h1", text: "머리말" }, { type: "p", text: "안녕 <b>" }]) },
        { id: "ch1", title: "1. 지게차", inToc: true, html: blocksToXhtml([{ type: "image", href: "images/1.jpg", alt: "그림", caption: "캡션" }, { type: "bullet", text: "점검" }]) },
      ],
      images: [{ id: "img1", href: "images/1.jpg", mime: "image/jpeg", data: img }],
    });
    const buf = await zip.generateAsync({ type: "uint8array" });
    // 첫 로컬 파일 헤더: 이름 mimetype, 압축 방식 0(STORE)
    expect(new TextDecoder().decode(buf.slice(30, 38))).toBe("mimetype");
    expect(buf[8] | (buf[9] << 8)).toBe(0);
    const z = await JSZip.loadAsync(buf);
    expect(await z.file("mimetype")!.async("string")).toBe("application/epub+zip");
    expect(await z.file("META-INF/container.xml")!.async("string")).toContain("content.opf");
    const opfPath = Object.keys(z.files).find((f) => f.endsWith("content.opf"))!;
    const opf = await z.file(opfPath)!.async("string");
    expect(opf).toContain('version="3.0"');
    expect(opf).toContain("안전 &lt;모음집&gt; &amp; 사례");
    expect(opf).toContain('properties="cover-image"');
    expect(opf).toContain('properties="nav"');
    expect(opf).toMatch(/<itemref idref="preface"/);
    const files = Object.keys(z.files);
    expect(files.some((f) => f.endsWith("nav.xhtml"))).toBe(true);
    expect(files.some((f) => f.endsWith("toc.ncx"))).toBe(true);
    expect(files.some((f) => f.endsWith("images/1.jpg"))).toBe(true);
    const nav = await z.file(files.find((f) => f.endsWith("nav.xhtml"))!)!.async("string");
    expect(nav).toContain("1. 지게차");
    const pre = await z.file(files.find((f) => f.endsWith("preface.xhtml"))!)!.async("string");
    expect(pre).toContain("안녕 &lt;b&gt;");
  });

  it("escapeXml은 제어 문자를 제거한다", () => {
    expect(escapeXml("a\u0001b<")).toBe("ab&lt;");
  });
});
