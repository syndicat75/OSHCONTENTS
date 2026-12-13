/**
 * 전자책 쪽 배치(순수 함수): 표지 · 머리말 · 자동 목차 · 챕터 본문 · 참고문헌·출처 · 판권 페이지
 * 글은 글자 수로 줄 수를 추정해 쪽을 나누고, 이미지는 본문 폭에 맞춰 넣는다.
 * 결과는 편집 문서(EditorDoc) 목록이며 브라우저에서 그려 PDF로 저장한다.
 */
import { estimateLines } from "@/lib/design/education";
import { scaleDoc, type FileRef, type TemplateColors } from "@/lib/design/templates";
import { rect, text } from "@/lib/design/layers";
import { layerId } from "@/lib/webtoon/layout";
import type { EbookBasics } from "@/lib/domain/education";
import type { EditorDoc, EditorLayer, ImageLayer } from "@/lib/domain/webtoon";

export type BookBlock =
  | { type: "h2"; text: string }
  | { type: "p"; text: string }
  | { type: "bullet"; text: string }
  | { type: "note"; text: string }
  | { type: "image"; key: string; width: number; height: number; caption?: string };

export interface BookChapter {
  title: string;
  blocks: BookBlock[];
}

export interface BookLayoutInput {
  meta: EbookBasics;
  width: number;
  height: number;
  colors: TemplateColors;
  logo: FileRef | null;
  company: string;
  cover: EditorDoc | null;
  preface: string;
  chapters: BookChapter[];
  /** 참고문헌(사용자 입력)과 수록 콘텐츠 출처(자동) */
  references: string[];
  sources: string[];
}

export interface BookPage {
  label: string;
  /** 쪽 번호(표지 = 1, 표시하지 않음) */
  number: number;
  doc: EditorDoc;
}

export interface BookLayout {
  pages: BookPage[];
  toc: { title: string; page: number }[];
}

const LH = 1.45;

function metrics(W: number, H: number) {
  const M = Math.round(W * 0.1);
  return { M, CW: W - 2 * M, top: Math.round(H * 0.085), bottom: Math.round(H * 0.895), body: Math.max(14, Math.round(W * 0.0235)), h2: Math.round(W * 0.031), chapter: Math.round(W * 0.052) };
}

const blockHeight = (value: string, width: number, fs: number) => Math.ceil(estimateLines(value, width, fs) * fs * LH + 14);

/** 한 문단을 남은 높이에 맞는 앞부분과 나머지로 나눈다(글자 단위 추정, 줄 경계 여유 1줄) */
export function splitToFit(value: string, width: number, fs: number, availH: number): [string, string] {
  const perLine = Math.max(1, Math.floor(Math.max(10, width - 16) / (fs * 0.92)));
  const maxLines = Math.floor((availH - 14) / (fs * LH)) - 1;
  if (maxLines < 1) return ["", value];
  const chars = [...value];
  const take = Math.min(chars.length, maxLines * perLine);
  // 가능하면 공백에서 자른다
  let cut = take;
  if (take < chars.length) {
    const sp = chars.slice(0, take).lastIndexOf(" ");
    if (sp > take * 0.6) cut = sp + 1;
  }
  return [chars.slice(0, cut).join("").trimEnd(), chars.slice(cut).join("").trimStart()];
}

export function layoutBook(input: BookLayoutInput): BookLayout {
  const { width: W, height: H, meta, colors } = input;
  const m = metrics(W, H);
  const pages: BookPage[] = [];
  const headerText = meta.header.trim() || meta.title;

  const chrome = (n: number, withHeader: boolean): EditorLayer[] => {
    const out: EditorLayer[] = [];
    if (withHeader && headerText) {
      out.push(text(undefined, "머리글", m.M, Math.round(H * 0.03), m.CW, Math.round(H * 0.035), headerText, Math.round(m.body * 0.75), { fill: "#6B7280", align: "right" }));
      out.push(rect("머리글 선", m.M, Math.round(H * 0.066), m.CW, 1, "#D1D5DB"));
    }
    const fy = Math.round(H * 0.925);
    const fh = Math.round(H * 0.04);
    if (meta.footer.trim()) out.push(text(undefined, "바닥글", m.M, fy, m.CW * 0.38, fh, meta.footer, Math.round(m.body * 0.7), { fill: "#6B7280" }));
    if (meta.pageNumbers) out.push(text(undefined, "쪽 번호", W / 2 - 60, fy, 120, fh, String(n), Math.round(m.body * 0.8), { fill: "#374151", align: "center" }));
    if (meta.showLogo && input.logo) {
      const lw = Math.round(W * 0.16);
      out.push({ rotation: 0, locked: false, visible: true, id: layerId("logo"), type: "logo", name: "회사 로고(원본)", slot: "logo", x: W - m.M - lw, y: fy, width: lw, height: fh, path: input.logo.path, url: input.logo.url });
    }
    return out;
  };

  let layers: EditorLayer[] = [];
  let y = m.top;
  let label = "";
  let withHeader = true;
  const flush = () => {
    const n = pages.length + 1;
    pages.push({ label, number: n, doc: { width: W, height: H, background: "#FFFFFF", layers: [...layers, ...chrome(n, withHeader)] } });
    layers = [];
    y = m.top;
  };
  const newPage = (l: string, header = true) => {
    if (layers.length) flush();
    label = l;
    withHeader = header;
  };
  const ensure = (h: number) => {
    if (y + h > m.bottom && layers.length) {
      const l = label;
      flush();
      label = l;
    }
  };

  const writeText = (value: string, fs: number, o: Partial<{ bold: boolean; color: string; bg: string; indent: number }> = {}) => {
    const x = m.M + (o.indent ?? 0);
    const w = m.CW - (o.indent ?? 0);
    let rest = value;
    let guard = 0;
    while (rest && guard++ < 200) {
      const h = blockHeight(rest, w, fs);
      if (y + h <= m.bottom) {
        layers.push(text(undefined, "본문", x, y, w, h, rest, fs, { fill: o.color ?? "#111827", fontWeight: o.bold ? "bold" : "normal", background: o.bg ?? "" }));
        y += h + Math.round(fs * 0.4);
        return;
      }
      const [head, tail] = splitToFit(rest, w, fs, m.bottom - y);
      if (head) {
        const hh = blockHeight(head, w, fs);
        layers.push(text(undefined, "본문", x, y, w, hh, head, fs, { fill: o.color ?? "#111827", fontWeight: o.bold ? "bold" : "normal", background: o.bg ?? "" }));
      }
      const l = label;
      flush();
      label = l;
      rest = tail;
    }
  };

  // 1. 표지
  if (input.cover) {
    pages.push({ label: "표지", number: 1, doc: scaleDoc(input.cover, W, H) });
  } else {
    pages.push({
      label: "표지",
      number: 1,
      doc: {
        width: W,
        height: H,
        background: colors.primary,
        layers: [text("title", "책 제목", m.M, H * 0.3, m.CW, H * 0.2, meta.title, m.chapter * 1.3, { fontWeight: "bold", fill: "#FFFFFF" }), text("subtitle", "부제목", m.M, H * 0.5, m.CW, H * 0.08, meta.subtitle, m.h2, { fill: "#E0E7FF" })],
      },
    });
  }

  // 2. 머리말
  if (input.preface.trim()) {
    newPage("머리말");
    layers.push(text(undefined, "머리말 제목", m.M, y, m.CW, m.chapter * 1.6, "머리말", m.chapter, { fontWeight: "bold", fill: colors.primary }));
    y += Math.round(m.chapter * 2.2);
    for (const para of input.preface.split(/\n{2,}|\n/).filter((x) => x.trim())) writeText(para.trim(), m.body);
  }

  // 3. 목차(쪽 번호는 본문 배치 후 채움)
  const tocPerPage = Math.max(5, Math.floor((m.bottom - m.top - m.chapter * 2.2) / (m.body * 2.1)));
  const tocEntries = input.chapters.length + (input.references.length || input.sources.length ? 1 : 0) + 1;
  const tocPageCount = Math.max(1, Math.ceil(tocEntries / tocPerPage));
  const tocStart = pages.length + (layers.length ? 1 : 0);
  if (layers.length) flush();
  for (let i = 0; i < tocPageCount; i++) pages.push({ label: "목차", number: pages.length + 1, doc: { width: W, height: H, background: "#FFFFFF", layers: [] } });

  // 4. 챕터
  const toc: { title: string; page: number }[] = [];
  input.chapters.forEach((ch, ci) => {
    newPage(`${ci + 1}장`);
    toc.push({ title: `${ci + 1}. ${ch.title}`, page: pages.length + 1 });
    layers.push(rect("장 표시 막대", m.M, y, Math.round(W * 0.08), 8, colors.secondary));
    y += 22;
    layers.push(text(undefined, "장 번호", m.M, y, m.CW, m.h2 * 1.6, `CHAPTER ${ci + 1}`, m.h2, { fill: colors.primary, fontWeight: "bold" }));
    y += Math.round(m.h2 * 1.8);
    const th = blockHeight(ch.title, m.CW, m.chapter);
    layers.push(text(undefined, "장 제목", m.M, y, m.CW, th, ch.title, m.chapter, { fontWeight: "bold" }));
    y += th + Math.round(m.body * 1.5);
    for (const b of ch.blocks) {
      if (b.type === "h2") {
        ensure(blockHeight(b.text, m.CW, m.h2) + m.body * 3);
        y += Math.round(m.body * 0.6);
        writeText(b.text, m.h2, { bold: true, color: colors.primary });
      } else if (b.type === "p") writeText(b.text, m.body);
      else if (b.type === "bullet") writeText(`• ${b.text}`, m.body, { indent: Math.round(m.body * 0.6) });
      else if (b.type === "note") writeText(b.text, Math.round(m.body * 0.85), { color: "#92400E", bg: "#FEF3C7" });
      else if (b.type === "image") {
        const capH = b.caption ? blockHeight(b.caption, m.CW, Math.round(m.body * 0.8)) : 0;
        const maxH = m.bottom - m.top - capH - 10;
        let w = m.CW;
        let h = Math.round((w * b.height) / Math.max(1, b.width));
        if (h > maxH) {
          h = maxH;
          w = Math.round((h * b.width) / Math.max(1, b.height));
        }
        ensure(h + capH + 10);
        const img: ImageLayer = { rotation: 0, locked: false, visible: true, id: layerId("image"), type: "image", name: "수록 이미지", x: Math.round(m.M + (m.CW - w) / 2), y, width: w, height: h, path: b.key, url: "", fit: "fill" };
        layers.push(img);
        y += h + 6;
        if (b.caption) {
          layers.push(text(undefined, "그림 설명", m.M, y, m.CW, capH, b.caption, Math.round(m.body * 0.8), { fill: "#6B7280", align: "center" }));
          y += capH;
        }
        y += Math.round(m.body * 0.8);
      }
    }
  });

  // 5. 참고문헌·출처
  if (input.references.length || input.sources.length) {
    newPage("참고문헌·출처");
    toc.push({ title: "참고문헌 및 출처", page: pages.length + 1 });
    layers.push(text(undefined, "제목", m.M, y, m.CW, m.chapter * 1.6, "참고문헌 및 출처", m.chapter, { fontWeight: "bold", fill: colors.primary }));
    y += Math.round(m.chapter * 2.2);
    if (input.references.length) {
      writeText("참고문헌", m.h2, { bold: true });
      input.references.forEach((r, i) => writeText(`[${i + 1}] ${r}`, Math.round(m.body * 0.9)));
    }
    if (input.sources.length) {
      writeText("수록 콘텐츠 출처", m.h2, { bold: true });
      input.sources.forEach((r) => writeText(`• ${r}`, Math.round(m.body * 0.9)));
    }
  }

  // 6. 판권 페이지
  newPage("판권", false);
  toc.push({ title: "판권", page: pages.length + 1 });
  const lines = [
    meta.title,
    meta.subtitle,
    "",
    `${meta.edition || "초판"} 발행  ${meta.publishedAt}`,
    meta.author && `지은이  ${meta.author}`,
    `펴낸곳  ${meta.publisher || input.company || "-"}`,
    "",
    meta.copyright,
    "",
    "이 책에는 AI 도구로 작성·생성한 문구와 이미지가 포함되어 있으며, 발행기관이 내용을 검토했습니다. 법령·사례는 발행 시점 기준이므로 최신 원문을 확인하세요.",
  ];
  const ch = blockHeight(lines.join("\n"), m.CW, Math.round(m.body * 0.85));
  layers.push(rect("판권 구분선", m.M, m.bottom - ch - 20, m.CW, 2, "#9CA3AF"));
  layers.push(text(undefined, "판권", m.M, m.bottom - ch, m.CW, ch, lines.join("\n"), Math.round(m.body * 0.85), { fill: "#374151" }));
  flush();

  // 목차 채우기
  for (let p = 0; p < tocPageCount; p++) {
    const entries = toc.slice(p * tocPerPage, (p + 1) * tocPerPage);
    const ls: EditorLayer[] = [];
    let ty = m.top;
    if (p === 0) {
      ls.push(text(undefined, "목차 제목", m.M, ty, m.CW, m.chapter * 1.6, "목차", m.chapter, { fontWeight: "bold", fill: colors.primary }));
      ty += Math.round(m.chapter * 2.2);
    }
    for (const e of entries) {
      const rowH = Math.round(m.body * 2.1);
      ls.push(text(undefined, "목차 항목", m.M, ty, m.CW - 100, rowH, e.title, m.body));
      ls.push(text(undefined, "목차 쪽", W - m.M - 100, ty, 100, rowH, String(e.page), m.body, { align: "right", fill: "#374151" }));
      ls.push(rect("목차 점선", m.M, ty + rowH - 2, m.CW, 1, "#E5E7EB"));
      ty += rowH;
    }
    const idx = tocStart + p;
    pages[idx] = { label: "목차", number: idx + 1, doc: { width: W, height: H, background: "#FFFFFF", layers: [...ls, ...chrome(idx + 1, true)] } };
  }
  return { pages, toc };
}

/** 이미지 레이어가 가리키는 메모리 이미지 키 목록 */
export function memoryKeys(pages: BookPage[]): string[] {
  return [...new Set(pages.flatMap((p) => p.doc.layers.flatMap((l) => (l.type === "image" && l.path.startsWith("mem:") ? [l.path] : []))))];
}
