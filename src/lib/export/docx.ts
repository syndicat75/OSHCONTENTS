/**
 * 간단한 블록 모델 → Word(.docx). 교안·강사용 설명자료·배포용 요약·평가문제·TBM 양식 공용.
 * 모든 글자는 편집 가능한 Word 문단·표로 만든다(글꼴 Noto Sans KR, 없으면 Word가 대체 글꼴 사용).
 */
import type * as Docx from "docx";

export type DocBlock =
  | { type: "title"; text: string; subtitle?: string }
  | { type: "h1" | "h2"; text: string }
  | { type: "p"; text: string; bold?: boolean; color?: string; size?: number }
  | { type: "bullets"; items: string[]; numbered?: boolean }
  | { type: "table"; headers: string[]; rows: string[][]; widths?: number[]; headerFill?: string; fill?: (row: number, col: number) => string | undefined }
  | { type: "note"; text: string; tone: "warn" | "info" }
  | { type: "pageBreak" };

export interface DocInput {
  title: string;
  company?: string;
  blocks: DocBlock[];
  /** 머리글 오른쪽 문구 */
  header?: string;
  landscape?: boolean;
}

export const DOC_FONT = "Noto Sans KR";
const font = { ascii: DOC_FONT, eastAsia: DOC_FONT, hAnsi: DOC_FONT, cs: DOC_FONT };
const strip = (c: string | undefined) => (c ?? "").replace(/^#/, "").toUpperCase() || undefined;

export function buildDocx(D: typeof Docx, input: DocInput): Docx.Document {
  const { Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType, HeadingLevel, AlignmentType, Footer, Header, PageNumber, PageOrientation } = D;
  const lines = (text: string, o: Partial<Docx.IRunOptions> = {}) => {
    const parts = text.split("\n");
    return parts.map((t, i) => new TextRun({ text: t, break: i > 0 ? 1 : 0, ...o }));
  };
  const children: (Docx.Paragraph | Docx.Table)[] = [];
  for (const b of input.blocks) {
    switch (b.type) {
      case "title":
        children.push(new Paragraph({ heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [new TextRun({ text: b.text, bold: true, size: 40 })] }));
        if (b.subtitle) children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: b.subtitle, color: "4B5563", size: 22 })] }));
        break;
      case "h1":
        children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 280, after: 120 }, children: [new TextRun({ text: b.text, bold: true, size: 30, color: "1F4E9E" })] }));
        break;
      case "h2":
        children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 200, after: 80 }, children: [new TextRun({ text: b.text, bold: true, size: 24 })] }));
        break;
      case "p":
        children.push(new Paragraph({ spacing: { after: 100 }, children: lines(b.text, { bold: b.bold, color: strip(b.color), size: b.size }) }));
        break;
      case "bullets":
        b.items
          .filter((x) => x.trim())
          .forEach((x, i) => children.push(b.numbered ? new Paragraph({ indent: { left: 360, hanging: 360 }, spacing: { after: 60 }, children: lines(`${i + 1}. ${x}`) }) : new Paragraph({ bullet: { level: 0 }, spacing: { after: 60 }, children: lines(x) })));
        break;
      case "note":
        children.push(
          new Paragraph({
            spacing: { before: 80, after: 120 },
            shading: { type: ShadingType.CLEAR, color: "auto", fill: b.tone === "warn" ? "FEF3C7" : "E0F2FE" },
            border: { left: { style: "single", size: 18, color: b.tone === "warn" ? "D97706" : "0284C7", space: 6 } },
            children: lines(`${b.tone === "warn" ? "⚠ " : "ℹ "}${b.text}`, { size: 19 }),
          }),
        );
        break;
      case "pageBreak":
        children.push(new Paragraph({ pageBreakBefore: true, children: [] }));
        break;
      case "table": {
        const cols = b.headers.length;
        const widths = b.widths?.length === cols ? b.widths : Array(cols).fill(1);
        const sum = widths.reduce((a, c) => a + c, 0);
        const cell = (text: string, w: number, opts: { head?: boolean; fill?: string }) =>
          new TableCell({
            width: { size: Math.round((w / sum) * 100), type: WidthType.PERCENTAGE },
            shading: opts.fill ? { type: ShadingType.CLEAR, color: "auto", fill: strip(opts.fill)! } : undefined,
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
            children: [new Paragraph({ alignment: opts.head ? AlignmentType.CENTER : AlignmentType.LEFT, children: lines(text, { bold: opts.head, color: opts.head ? "FFFFFF" : undefined, size: 19 }) })],
          });
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({ tableHeader: true, children: b.headers.map((h, c) => cell(h, widths[c], { head: true, fill: b.headerFill ?? "#1F4E9E" })) }),
              ...b.rows.map((row, r) => new TableRow({ cantSplit: true, children: b.headers.map((_, c) => cell(row[c] ?? "", widths[c], { fill: b.fill?.(r, c) })) })),
            ],
          }),
        );
        children.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
        break;
      }
    }
  }
  return new D.Document({
    creator: input.company || "SAFETY CONTENT STUDIO",
    title: input.title,
    styles: { default: { document: { run: { font, size: 21 } } } },
    sections: [
      {
        properties: { page: { margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 }, size: input.landscape ? { orientation: PageOrientation.LANDSCAPE, width: 16838, height: 11906 } : { width: 11906, height: 16838 } } },
        headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: input.header ?? input.title, size: 16, color: "6B7280" })] })] }) },
        footers: {
          default: new Footer({
            children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: input.company ? `${input.company}  ·  ` : "", size: 16, color: "6B7280" }), new TextRun({ children: [PageNumber.CURRENT], size: 16, color: "6B7280" })] })],
          }),
        },
        children,
      },
    ],
  });
}
