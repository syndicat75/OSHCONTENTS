/**
 * 편집 문서(EditorDoc) → PowerPoint(.pptx). 글상자·도형·표를 PowerPoint의 편집 가능한 개체로 만든다.
 * - text → 텍스트 상자, rect → 사각형 도형, cell:/cellbg: 슬롯 → 실제 표(addTable)
 * - image·logo → 그림(원본 파일), 슬라이드 노트 = 강사용 설명
 * 이미지 바이트는 loadImage(경로)로 받는다(브라우저: Storage 프록시, 테스트: 가짜 데이터).
 */
import type PptxGenJS from "pptxgenjs";
import type { EditorDoc, EditorLayer, RectLayer, TextLayer } from "@/lib/domain/webtoon";

export const PPT_FONT = "Noto Sans KR";
const SLIDE_W_IN = 13.333;
const SLIDE_H_IN = 7.5;

export interface PptxSlideInput {
  doc: EditorDoc;
  notes?: string;
}

const hex = (c: string | undefined, fallback = "000000") => {
  const v = (c ?? "").trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(v)) return v.toUpperCase();
  if (/^[0-9a-fA-F]{3}$/.test(v)) return v.split("").map((x) => x + x).join("").toUpperCase();
  return fallback;
};

export interface TableGroup {
  id: string;
  rows: number;
  cols: number;
  x: number;
  y: number;
  colW: number[];
  rowH: number[];
  cells: { text: TextLayer | null; bg: RectLayer | null }[][];
}

/** cell:/cellbg: 슬롯을 표 단위로 모은다. 행·열 정렬이 깨진 표(사용자가 셀을 옮김)는 null */
export function collectTables(doc: EditorDoc): { tables: TableGroup[]; used: Set<string> } {
  const by = new Map<string, Map<string, { text: TextLayer | null; bg: RectLayer | null }>>();
  for (const l of doc.layers) {
    if (!l.visible || !l.slot) continue;
    const m = /^(cell|cellbg):([^:]+):(\d+):(\d+)$/.exec(l.slot);
    if (!m) continue;
    const key = `${m[3]}:${m[4]}`;
    const t = by.get(m[2]) ?? new Map();
    const cell = t.get(key) ?? { text: null, bg: null };
    if (m[1] === "cell" && l.type === "text") cell.text = l;
    if (m[1] === "cellbg" && l.type === "rect") cell.bg = l;
    t.set(key, cell);
    by.set(m[2], t);
  }
  const tables: TableGroup[] = [];
  const used = new Set<string>();
  for (const [id, cells] of by) {
    const keys = [...cells.keys()].map((k) => k.split(":").map(Number));
    const rows = Math.max(...keys.map((k) => k[0])) + 1;
    const cols = Math.max(...keys.map((k) => k[1])) + 1;
    const grid = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => cells.get(`${r}:${c}`) ?? { text: null, bg: null }));
    const box = (r: number, c: number) => grid[r][c].bg ?? grid[r][c].text;
    let aligned = grid.every((row) => row.every((cell) => cell.bg || cell.text));
    if (aligned) {
      for (let r = 0; r < rows && aligned; r++) for (let c = 0; c < cols && aligned; c++) {
        const b = box(r, c)!;
        if (Math.abs(b.y - box(r, 0)!.y) > 2 || Math.abs(b.x - box(0, c)!.x) > 2) aligned = false;
      }
    }
    if (!aligned) continue;
    const colW = Array.from({ length: cols }, (_, c) => box(0, c)!.width);
    const rowH = Array.from({ length: rows }, (_, r) => box(r, 0)!.height);
    tables.push({ id, rows, cols, x: box(0, 0)!.x, y: box(0, 0)!.y, colW, rowH, cells: grid });
    for (const row of grid) for (const cell of row) {
      if (cell.text) used.add(cell.text.id);
      if (cell.bg) used.add(cell.bg.id);
    }
  }
  return { tables, used };
}

/** px → 인치, 글자 크기 px → pt */
export function scaleFor(doc: EditorDoc) {
  const k = SLIDE_W_IN / doc.width;
  return { k, inch: (px: number) => +(px * k).toFixed(3), pt: (px: number) => Math.max(6, Math.round(px * k * 72 * 10) / 10), heightIn: +(doc.height * k).toFixed(3) };
}

export async function buildPptx(
  Pptx: typeof PptxGenJS,
  slides: PptxSlideInput[],
  opts: { title: string; company?: string; loadImage: (path: string) => Promise<string | null> },
): Promise<PptxGenJS> {
  const pptx = new Pptx();
  const first = slides[0]?.doc ?? { width: 1600, height: 900 };
  const h = +((SLIDE_W_IN * first.height) / first.width).toFixed(3);
  pptx.defineLayout({ name: "SCS_WIDE", width: SLIDE_W_IN, height: h || SLIDE_H_IN });
  pptx.layout = "SCS_WIDE";
  pptx.title = opts.title;
  pptx.company = opts.company ?? "";
  pptx.author = opts.company ?? "SAFETY CONTENT STUDIO";
  pptx.theme = { headFontFace: PPT_FONT, bodyFontFace: PPT_FONT };
  const cache = new Map<string, Promise<string | null>>();
  const img = (p: string) => {
    if (!cache.has(p)) cache.set(p, opts.loadImage(p).catch(() => null));
    return cache.get(p)!;
  };

  for (const input of slides) {
    const { doc } = input;
    const S = scaleFor(doc);
    const slide = pptx.addSlide();
    slide.background = { color: hex(doc.background, "FFFFFF") };
    const { tables, used } = collectTables(doc);
    const drawn = new Set<string>();
    const drawTable = (t: TableGroup) => {
      const rows = t.cells.map((row) =>
        row.map((cell) => ({
          text: cell.text?.text ?? "",
          options: {
            fontFace: PPT_FONT,
            fontSize: S.pt(cell.text?.fontSize ?? 18),
            bold: cell.text?.fontWeight === "bold",
            color: hex(cell.text?.fill, "111827"),
            align: cell.text?.align ?? "left",
            valign: "middle" as const,
            fill: { color: hex(cell.bg?.fill, "FFFFFF") },
            border: { type: "solid" as const, pt: 0.75, color: hex(cell.bg?.stroke, "CBD5E1") },
            margin: [3, 5, 3, 5] as [number, number, number, number],
          },
        })),
      );
      slide.addTable(rows, { x: S.inch(t.x), y: S.inch(t.y), w: S.inch(t.colW.reduce((a, b) => a + b, 0)), colW: t.colW.map(S.inch), rowH: t.rowH.map(S.inch), autoPage: false });
    };
    for (const l of doc.layers as EditorLayer[]) {
      if (!l.visible) continue;
      if (used.has(l.id)) {
        const t = tables.find((x) => x.cells.some((row) => row.some((c) => c.text?.id === l.id || c.bg?.id === l.id)));
        if (t && !drawn.has(t.id)) {
          drawn.add(t.id);
          drawTable(t);
        }
        continue;
      }
      const pos = { x: S.inch(l.x), y: S.inch(l.y), w: S.inch(l.width), h: S.inch(l.height), rotate: l.rotation || 0 };
      if (l.type === "rect") {
        slide.addShape(l.cornerRadius > 0 ? pptx.ShapeType.roundRect : pptx.ShapeType.rect, {
          ...pos,
          fill: { color: hex(l.fill, "FFFFFF") },
          line: l.strokeWidth > 0 ? { color: hex(l.stroke), width: Math.max(0.25, S.pt(l.strokeWidth)) } : { type: "none" },
          ...(l.cornerRadius > 0 ? { rectRadius: Math.min(0.5, l.cornerRadius / Math.max(1, Math.min(l.width, l.height))) } : {}),
          objectName: l.name,
        });
      } else if (l.type === "text" || l.type === "bubble") {
        if (!l.text.trim()) continue;
        const t = l as TextLayer;
        slide.addText(l.text, {
          ...pos,
          fontFace: PPT_FONT,
          fontSize: S.pt(l.fontSize),
          bold: l.type === "text" && t.fontWeight === "bold",
          color: hex(l.type === "text" ? t.fill : l.textColor, "111827"),
          align: l.type === "text" ? t.align : "center",
          valign: "middle",
          margin: [4, 6, 4, 6],
          lineSpacingMultiple: 1.1,
          fit: "shrink",
          ...(l.type === "text" && t.background ? { fill: { color: hex(t.background, "FFFFFF") } } : {}),
          objectName: l.name,
        });
      } else if ((l.type === "image" || l.type === "logo") && l.path) {
        const data = await img(l.path);
        if (!data) continue;
        slide.addImage({ ...pos, data, sizing: { type: l.type === "logo" ? "contain" : "cover", w: pos.w, h: pos.h }, altText: l.name });
      }
    }
    if (input.notes?.trim()) slide.addNotes(input.notes.trim());
  }
  return pptx;
}
