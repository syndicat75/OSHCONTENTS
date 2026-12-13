"use client";

/**
 * 전자책 만들기(브라우저): 수록 콘텐츠 불러오기 → (이미지 중심) 디자인을 그림으로 그리기 / (텍스트 중심) 글 추출
 * → 쪽 배치 → PDF·EPUB 저장. 원본 콘텐츠는 바꾸지 않는다.
 */
import { doc as fsDoc, getDoc } from "firebase/firestore";
import { firebase } from "@/lib/firebase/client";
import { loadContentOnce, loadEpisodeWithPanels } from "@/lib/data/content";
import { contentSections, type TextSection } from "@/lib/content/text";
import { brandColors } from "@/lib/design/compose";
import { ebookPagePx } from "@/lib/design/education";
import { layoutBook, type BookBlock, type BookLayout } from "@/lib/ebook/paginate";
import { blocksToXhtml, buildEpub, type EpubImage, type EpubSection } from "@/lib/ebook/epub";
import { CONTENT_KIND_LABEL, type EbookContent } from "@/lib/domain/content";
import { EBOOK_SOURCE_KINDS, type EbookItem } from "@/lib/domain/education";
import { CASE_FIELD_LABELS, type AccidentCase } from "@/lib/domain/safety";
import type { BrandProfile } from "@/lib/domain/types";
import type { EditorDoc, WebtoonPanel } from "@/lib/domain/webtoon";

export interface LoadedSource {
  title: string;
  docs: EditorDoc[];
  panels?: WebtoonPanel[];
  sections: TextSection[];
  sourceLine: string;
  notes: string[];
}

const kindLabel = (k: string) => EBOOK_SOURCE_KINDS.find((x) => x.value === k)?.label ?? k;

export async function loadEbookSource(orgId: string, ref: NonNullable<EbookItem["ref"]>): Promise<LoadedSource | null> {
  if (ref.kind === "webtoon") {
    const r = await loadEpisodeWithPanels(orgId, ref.id);
    if (!r || r.ep.deleted) return null;
    const st = r.ep.story;
    const sections: TextSection[] = st
      ? [
          { heading: st.title || r.ep.basics.title, paragraphs: [st.synopsis].filter(Boolean) },
          { heading: "장면", paragraphs: r.panels.map((p, i) => `${i + 1}. ${p.scene}${p.dialogue.length ? ` — ${p.dialogue.map((d) => `${d.speaker}: "${d.text}"`).join(" ")}` : ""}`) },
          { heading: "안전 포인트", paragraphs: st.lesson ? [st.lesson] : [], bullets: st.safetyPoints },
        ]
      : [];
    return {
      title: r.ep.basics.title,
      docs: r.ep.editor ? [r.ep.editor] : [],
      panels: r.panels,
      sections,
      sourceLine: `웹툰 「${r.ep.basics.title}」 — 사내 제작${r.ep.basics.basedOnRealAccident ? "(실제 사례 재구성, 인물·장소 각색)" : ""}`,
      notes: r.ep.basics.basedOnRealAccident ? ["실제 재해 사례를 바탕으로 재구성한 웹툰입니다. 인물·장소·회사명은 각색되었습니다."] : [],
    };
  }
  if (ref.kind === "accidentCase") {
    const { db } = firebase();
    const snap = await getDoc(fsDoc(db, "accidentCases", ref.id));
    const c = snap.exists() ? ({ id: snap.id, ...snap.data() } as AccidentCase) : null;
    if (!c || c.deleted || c.orgId !== orgId) return null;
    const verified = c.source?.status === "verified";
    const sec = (k: keyof typeof CASE_FIELD_LABELS): TextSection | null => {
      const v = c[k];
      if (Array.isArray(v)) return v.length ? { heading: CASE_FIELD_LABELS[k], paragraphs: [], bullets: v } : null;
      return v ? { heading: CASE_FIELD_LABELS[k], paragraphs: [String(v)] } : null;
    };
    return {
      title: c.title,
      docs: [],
      sections: (["overview", "result", "directCauses", "indirectCauses", "hazards", "preventions"] as const).map(sec).filter(Boolean) as TextSection[],
      sourceLine: `재해사례 「${c.title}」 — 출처: ${c.source?.orgName || "미기재"}${c.source?.url ? ` (${c.source.url})` : ""}${c.source?.publishedAt ? `, ${c.source.publishedAt}` : ""} · ${verified ? "검증됨" : "미검증"}`,
      notes: verified ? [] : ["이 사례는 출처 검증이 끝나지 않았습니다. 사실관계를 확인한 뒤 배포하세요."],
    };
  }
  const c = await loadContentOnce(ref.id);
  if (!c || c.deleted || c.kind !== ref.kind) return null;
  const notes: string[] = [];
  if (c.kind === "education" && c.copy) {
    if (c.copy.laws.some((l) => !l.verified)) notes.push("미검증 법령이 포함되어 있습니다. 원문을 확인하세요.");
    if (c.copy.cases.some((x) => !x.fromDb)) notes.push("가상 예시(실제 사고 아님)가 포함되어 있습니다.");
  }
  if ((c.kind === "poster" || c.kind === "cardnews") && c.basics.basedOnRealAccident) notes.push("실제 재해 사례를 바탕으로 재구성하였으며, 인물·장소·회사명 등은 각색되었습니다.");
  return {
    title: c.title,
    docs: c.pages.map((p) => p.doc).filter(Boolean),
    sections: contentSections(c),
    sourceLine: `${CONTENT_KIND_LABEL[c.kind]} 「${c.title}」 — 사내 제작(${c.ownerName})${c.copyMeta?.generatedBy === "ai" ? ", AI 생성 문구 포함" : ""}`,
    notes,
  };
}

export interface BuiltBook {
  layout: BookLayout;
  /** mem:N → 그림 */
  memory: Map<string, { canvas: HTMLCanvasElement; width: number; height: number }>;
  /** EPUB용 챕터 블록 */
  epubChapters: { title: string; blocks: Parameters<typeof blocksToXhtml>[0] }[];
  sources: string[];
  missing: string[];
}

/** 세로로 긴 그림(웹툰)을 쪽 비율에 맞춰 자른다 */
function sliceCanvas(c: HTMLCanvasElement, maxRatio: number): HTMLCanvasElement[] {
  const sliceH = Math.floor(c.width * maxRatio);
  if (c.height <= sliceH * 1.05) return [c];
  const out: HTMLCanvasElement[] = [];
  for (let y = 0; y < c.height; y += sliceH) {
    const h = Math.min(sliceH, c.height - y);
    const s = document.createElement("canvas");
    s.width = c.width;
    s.height = h;
    s.getContext("2d")!.drawImage(c, 0, y, c.width, h, 0, 0, c.width, h);
    out.push(s);
  }
  return out;
}

export async function buildBook(c: EbookContent, brand: BrandProfile | null, onProgress: (msg: string) => void): Promise<BuiltBook> {
  const { renderDoc } = await import("@/components/design/render");
  const book = c.copy ?? { preface: "", chapters: [], references: [] };
  const { width, height } = ebookPagePx(c.basics.trim);
  const contentRatio = (height * 0.78) / (width * 0.8);
  const memory: BuiltBook["memory"] = new Map();
  const sources: string[] = [];
  const missing: string[] = [];
  const chapters: { title: string; blocks: BookBlock[] }[] = [];
  const epubChapters: BuiltBook["epubChapters"] = [];
  let n = 0;
  const total = book.chapters.reduce((a, ch) => a + ch.items.length, 0);
  let done = 0;

  for (const ch of book.chapters) {
    const blocks: BookBlock[] = [];
    const eblocks: BuiltBook["epubChapters"][number]["blocks"] = [];
    for (const item of ch.items) {
      done++;
      onProgress(`${done}/${total} ${item.title || "항목"} 준비 중…`);
      if (item.title) {
        blocks.push({ type: "h2", text: item.title });
        eblocks.push({ type: "h2", text: item.title });
      }
      if (item.type === "text" || !item.ref) {
        for (const para of item.text.split(/\n+/).filter((x) => x.trim())) {
          blocks.push({ type: "p", text: para.trim() });
          eblocks.push({ type: "p", text: para.trim() });
        }
        continue;
      }
      const src = await loadEbookSource(c.orgId, item.ref).catch(() => null);
      if (!src) {
        missing.push(`${kindLabel(item.ref.kind)} 「${item.ref.title}」`);
        blocks.push({ type: "note", text: `수록할 콘텐츠를 찾을 수 없습니다(삭제되었거나 권한 없음): ${item.ref.title}` });
        continue;
      }
      if (!sources.includes(src.sourceLine)) sources.push(src.sourceLine);
      if (item.text.trim()) {
        blocks.push({ type: "p", text: item.text.trim() });
        eblocks.push({ type: "p", text: item.text.trim() });
      }
      for (const note of src.notes) {
        blocks.push({ type: "note", text: note });
        eblocks.push({ type: "note", text: note });
      }
      const display = item.display === "auto" ? c.basics.mode : item.display;
      const wantImage = (display === "image" || display === "both") && src.docs.length > 0;
      const wantText = display === "text" || display === "both" || !src.docs.length;
      if (wantImage) {
        for (const [i, d] of src.docs.slice(0, 40).entries()) {
          const canvas = await renderDoc(d, { panels: src.panels, pixelRatio: Math.min(1.5, 1400 / d.width) });
          for (const part of sliceCanvas(canvas, contentRatio)) {
            const key = `mem:${++n}`;
            memory.set(key, { canvas: part, width: part.width, height: part.height });
            const caption = src.docs.length > 1 ? `${src.title} (${i + 1}/${src.docs.length})` : undefined;
            blocks.push({ type: "image", key, width: part.width, height: part.height, caption });
            eblocks.push({ type: "image", href: `images/${key.slice(4)}.jpg`, alt: `${src.title} ${i + 1}`, caption });
          }
        }
      }
      if (wantText) {
        for (const s of src.sections) {
          if (s.heading) {
            blocks.push({ type: "p", text: `■ ${s.heading}` });
            eblocks.push({ type: "p", text: `■ ${s.heading}` });
          }
          for (const p of s.paragraphs.filter(Boolean)) {
            blocks.push({ type: "p", text: p });
            eblocks.push({ type: "p", text: p });
          }
          for (const b of (s.bullets ?? []).filter(Boolean)) {
            blocks.push({ type: "bullet", text: b });
            eblocks.push({ type: "bullet", text: b });
          }
        }
      }
    }
    chapters.push({ title: ch.title, blocks });
    epubChapters.push({ title: ch.title, blocks: eblocks });
  }
  onProgress("쪽 배치 중…");
  const layout = layoutBook({
    meta: c.basics,
    width,
    height,
    colors: brandColors(brand),
    logo: brand?.logo ? { path: brand.logo.path, url: brand.logo.url } : null,
    company: brand?.companyName ?? "",
    cover: c.pages.find((p) => p.role === "cover")?.doc ?? null,
    preface: book.preface,
    chapters,
    references: book.references.map((r) => [r.text, r.url].filter(Boolean).join(" ")).filter(Boolean),
    sources,
  });
  return { layout, memory, epubChapters, sources, missing };
}

async function imageMap(built: BuiltBook, docs: EditorDoc[]) {
  const { docImagePaths, preloadImages } = await import("@/components/design/render");
  const { loadImageElement } = await import("@/lib/storage-proxy");
  const paths = [...new Set(docs.flatMap((d) => docImagePaths(d)))];
  const storage = await preloadImages(paths.filter((p) => !p.startsWith("mem:")));
  for (const p of paths.filter((x) => x.startsWith("mem:"))) {
    const m = built.memory.get(p);
    if (m) storage.set(p, await loadImageElement(m.canvas.toDataURL("image/jpeg", 0.9)));
  }
  return storage;
}

/** 쪽 미리보기(작은 그림) */
export async function previewPages(built: BuiltBook, scale = 0.22): Promise<string[]> {
  const { renderDoc } = await import("@/components/design/render");
  const out: string[] = [];
  for (const p of built.layout.pages) {
    const images = await imageMap(built, [p.doc]);
    out.push((await renderDoc(p.doc, { pixelRatio: scale, images })).toDataURL("image/jpeg", 0.7));
  }
  return out;
}

export async function saveBookPdf(c: EbookContent, built: BuiltBook, ratio: number, onProgress: (msg: string) => void) {
  const [{ jsPDF }, { renderDoc, saveBlob }] = await Promise.all([import("jspdf"), import("@/components/design/render")]);
  const { mm } = ebookPagePx(c.basics.trim);
  const pdf = new jsPDF({ unit: "mm", format: [mm.w, mm.h], orientation: "portrait", compress: true });
  for (const [i, p] of built.layout.pages.entries()) {
    onProgress(`PDF ${i + 1}/${built.layout.pages.length}쪽…`);
    const images = await imageMap(built, [p.doc]);
    const canvas = await renderDoc(p.doc, { pixelRatio: ratio, images });
    if (i > 0) pdf.addPage([mm.w, mm.h], "portrait");
    pdf.addImage(canvas.toDataURL("image/jpeg", 0.9), "JPEG", 0, 0, mm.w, mm.h);
  }
  pdf.setProperties({ title: c.basics.title, subject: c.basics.subtitle, author: c.basics.author, creator: "SAFETY CONTENT STUDIO" });
  saveBlob(pdf.output("blob"), `${fileBase(c)}.pdf`);
}

const fileBase = (c: EbookContent) => (c.basics.title || "ebook").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60);

function canvasBytes(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("이미지 변환 실패"))), "image/jpeg", 0.9));
}

export async function saveBookEpub(c: EbookContent, built: BuiltBook, onProgress: (msg: string) => void) {
  const [{ default: JSZip }, { renderDoc, saveBlob }] = await Promise.all([import("jszip"), import("@/components/design/render")]);
  const book = c.copy ?? { preface: "", chapters: [], references: [] };
  onProgress("EPUB 이미지 준비 중…");
  const images: EpubImage[] = [];
  for (const [key, m] of built.memory) images.push({ id: `img${key.slice(4)}`, href: `images/${key.slice(4)}.jpg`, mime: "image/jpeg", data: await canvasBytes(m.canvas) });
  const coverDoc = built.layout.pages[0]?.doc;
  let cover: EpubImage | null = null;
  if (coverDoc) {
    const imgs = await imageMap(built, [coverDoc]);
    cover = { id: "cover-image", href: "images/cover.jpg", mime: "image/jpeg", data: await canvasBytes(await renderDoc(coverDoc, { pixelRatio: 1.5, images: imgs })) };
  }
  const sections: EpubSection[] = [];
  if (book.preface.trim()) sections.push({ id: "preface", title: "머리말", inToc: true, html: blocksToXhtml([{ type: "h1", text: "머리말" }, ...book.preface.split(/\n+/).filter((x) => x.trim()).map((t) => ({ type: "p" as const, text: t.trim() }))]) });
  built.epubChapters.forEach((ch, i) => sections.push({ id: `ch${i + 1}`, title: `${i + 1}. ${ch.title}`, inToc: true, html: blocksToXhtml([{ type: "h1", text: `${i + 1}. ${ch.title}` }, ...ch.blocks]) }));
  const refs = book.references.map((r) => [r.text, r.url].filter(Boolean).join(" ")).filter(Boolean);
  if (refs.length || built.sources.length)
    sections.push({
      id: "references",
      title: "참고문헌 및 출처",
      inToc: true,
      html: blocksToXhtml([{ type: "h1", text: "참고문헌 및 출처" }, ...refs.map((t, i) => ({ type: "p" as const, text: `[${i + 1}] ${t}` })), ...built.sources.map((t) => ({ type: "bullet" as const, text: t }))]),
    });
  const b = c.basics;
  sections.push({
    id: "colophon",
    title: "판권",
    inToc: true,
    html: `<section class="colophon">${blocksToXhtml([
      { type: "h2", text: b.title },
      ...(b.subtitle ? [{ type: "p" as const, text: b.subtitle }] : []),
      { type: "p", text: `${b.edition || "초판"} 발행 ${b.publishedAt}` },
      ...(b.author ? [{ type: "p" as const, text: `지은이 ${b.author}` }] : []),
      { type: "p", text: `펴낸곳 ${b.publisher || "-"}` },
      { type: "p", text: b.copyright },
      { type: "note", text: "이 책에는 AI 도구로 작성·생성한 문구와 이미지가 포함되어 있으며, 발행기관이 내용을 검토했습니다. 법령·사례는 발행 시점 기준이므로 최신 원문을 확인하세요." },
    ])}</section>`,
  });
  onProgress("EPUB 묶는 중…");
  const zip = await buildEpub(JSZip, {
    identifier: `urn:uuid:${c.id}`,
    title: b.title,
    subtitle: b.subtitle,
    author: b.author,
    publisher: b.publisher,
    date: b.publishedAt,
    modified: new Date().toISOString(),
    cover,
    sections,
    images,
  });
  saveBlob(await zip.generateAsync({ type: "blob", mimeType: "application/epub+zip" }), `${fileBase(c)}.epub`);
}
