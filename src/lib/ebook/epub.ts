/**
 * EPUB 3 파일 생성(순수 함수 + JSZip). 전자책 리더·도서관 시스템에서 열 수 있는 표준 구조:
 * mimetype(무압축, 첫 항목) · META-INF/container.xml · OEBPS/content.opf · nav.xhtml · toc.ncx(EPUB 2 호환) · 본문 XHTML · 이미지 · CSS
 * 외부 서점 등록은 하지 않으며 파일만 만든다.
 */
import type JSZipType from "jszip";

export interface EpubImage {
  id: string;
  /** OEBPS 기준 경로(예: images/img1.png) */
  href: string;
  mime: "image/png" | "image/jpeg";
  data: Uint8Array | ArrayBuffer | Blob;
}

export interface EpubSection {
  id: string;
  title: string;
  /** body 안쪽 XHTML(escapeXml로 만든 안전한 조각) */
  html: string;
  inToc: boolean;
}

export interface EpubInput {
  identifier: string;
  title: string;
  subtitle?: string;
  author?: string;
  publisher?: string;
  language?: string;
  date?: string;
  modified: string;
  cover?: EpubImage | null;
  sections: EpubSection[];
  images: EpubImage[];
  css?: string;
}

export function escapeXml(s: string): string {
  // XML 1.0에서 허용되지 않는 제어 문자 제거
  return String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export const EPUB_CSS = `body{font-family:"Noto Sans KR",sans-serif;line-height:1.7;margin:0 5%;word-break:keep-all}
h1{font-size:1.6em;margin:1.2em 0 .6em;color:#1F4E9E}h2{font-size:1.2em;margin:1em 0 .4em}
p{margin:.4em 0}figure{margin:1em 0;text-align:center}figure img{max-width:100%;height:auto}figcaption{font-size:.85em;color:#6B7280}
.note{background:#FEF3C7;color:#92400E;padding:.4em .6em;font-size:.9em}.toc li{margin:.3em 0}.colophon{margin-top:30%;font-size:.9em;color:#374151}
.cover{text-align:center;margin:0;padding:0}.cover img{max-width:100%;max-height:100vh}`;

function page(title: string, body: string, lang: string, extraHead = ""): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}">
<head><meta charset="UTF-8"/><title>${escapeXml(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/>${extraHead}</head>
<body>
${body}
</body>
</html>`;
}

export async function buildEpub(JSZip: typeof JSZipType, input: EpubInput): Promise<JSZipType> {
  const lang = input.language ?? "ko";
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
  zip.file(
    "META-INF/container.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`,
  );
  const oebps = zip.folder("OEBPS")!;
  oebps.file("style.css", input.css ?? EPUB_CSS);
  const manifest: string[] = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
    `<item id="css" href="style.css" media-type="text/css"/>`,
  ];
  const spine: string[] = [];
  if (input.cover) {
    oebps.file(input.cover.href, input.cover.data);
    manifest.push(`<item id="${input.cover.id}" href="${input.cover.href}" media-type="${input.cover.mime}" properties="cover-image"/>`);
    oebps.file("cover.xhtml", page(input.title, `<section class="cover" epub:type="cover"><img src="${input.cover.href}" alt="${escapeXml(input.title)} 표지"/></section>`, lang));
    manifest.push(`<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="cover" linear="yes"/>`);
  }
  spine.push(`<itemref idref="nav" linear="yes"/>`);
  for (const s of input.sections) {
    oebps.file(`${s.id}.xhtml`, page(s.title, s.html, lang));
    manifest.push(`<item id="${s.id}" href="${s.id}.xhtml" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="${s.id}"/>`);
  }
  for (const img of input.images) {
    oebps.file(img.href, img.data);
    manifest.push(`<item id="${img.id}" href="${img.href}" media-type="${img.mime}"/>`);
  }
  const tocItems = input.sections.filter((s) => s.inToc);
  oebps.file(
    "nav.xhtml",
    page(
      "목차",
      `<nav epub:type="toc" id="toc" class="toc"><h1>목차</h1><ol>${tocItems.map((s) => `<li><a href="${s.id}.xhtml">${escapeXml(s.title)}</a></li>`).join("")}</ol></nav>`,
      lang,
    ),
  );
  oebps.file(
    "toc.ncx",
    `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="${escapeXml(input.identifier)}"/></head>
<docTitle><text>${escapeXml(input.title)}</text></docTitle>
<navMap>${tocItems.map((s, i) => `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${escapeXml(s.title)}</text></navLabel><content src="${s.id}.xhtml"/></navPoint>`).join("")}</navMap>
</ncx>`,
  );
  oebps.file(
    "content.opf",
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${lang}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${escapeXml(input.identifier)}</dc:identifier>
    <dc:title>${escapeXml(input.title)}</dc:title>
    ${input.subtitle ? `<dc:description>${escapeXml(input.subtitle)}</dc:description>` : ""}
    <dc:language>${lang}</dc:language>
    ${input.author ? `<dc:creator>${escapeXml(input.author)}</dc:creator>` : ""}
    ${input.publisher ? `<dc:publisher>${escapeXml(input.publisher)}</dc:publisher>` : ""}
    ${input.date ? `<dc:date>${escapeXml(input.date)}</dc:date>` : ""}
    <meta property="dcterms:modified">${input.modified.replace(/\.\d+Z$/, "Z")}</meta>
    ${input.cover ? `<meta name="cover" content="${input.cover.id}"/>` : ""}
  </metadata>
  <manifest>
    ${manifest.join("\n    ")}
  </manifest>
  <spine toc="ncx">
    ${spine.join("\n    ")}
  </spine>
</package>`,
  );
  return zip;
}

/** 단순 블록 → XHTML 조각 */
export function blocksToXhtml(blocks: ({ type: "h1" | "h2" | "p" | "bullet" | "note"; text: string } | { type: "image"; href: string; alt: string; caption?: string })[]): string {
  const out: string[] = [];
  let list: string[] = [];
  const closeList = () => {
    if (list.length) out.push(`<ul>${list.join("")}</ul>`);
    list = [];
  };
  for (const b of blocks) {
    if (b.type === "bullet") {
      list.push(`<li>${escapeXml(b.text)}</li>`);
      continue;
    }
    closeList();
    if (b.type === "image") out.push(`<figure><img src="${escapeXml(b.href)}" alt="${escapeXml(b.alt)}"/>${b.caption ? `<figcaption>${escapeXml(b.caption)}</figcaption>` : ""}</figure>`);
    else if (b.type === "note") out.push(`<p class="note">${escapeXml(b.text)}</p>`);
    else out.push(`<${b.type}>${escapeXml(b.text).replace(/\n/g, "<br/>")}</${b.type}>`);
  }
  closeList();
  return out.join("\n");
}
