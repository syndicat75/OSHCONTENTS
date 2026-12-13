"use client";

import { validateUpload } from "@/lib/validation/upload";

/**
 * 업로드 자료 텍스트 추출 — 브라우저에서만 수행(원본 파일은 서버·외부 AI로 전송하지 않음).
 * 지원: TXT, PDF(텍스트 레이어), DOCX, PPTX(슬라이드 텍스트). 스캔 PDF·이미지의 글자 인식(OCR)은 지원하지 않음.
 */
export async function extractText(file: File): Promise<string> {
  const check = validateUpload(file, "document");
  if (!check.ok) throw new Error(check.error);
  const ext = file.name.split(".").pop()?.toLowerCase();
  const buf = await file.arrayBuffer();
  let text = "";
  if (ext === "txt") {
    text = new TextDecoder("utf-8").decode(buf);
  } else if (ext === "pdf") {
    const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const r = await pdfText(pdf, { mergePages: true });
    text = Array.isArray(r.text) ? r.text.join("\n") : r.text;
  } else if (ext === "docx") {
    const mammoth = (await import("mammoth")).default ?? (await import("mammoth"));
    const r = await mammoth.extractRawText({ arrayBuffer: buf });
    text = r.value;
  } else if (ext === "pptx") {
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(buf);
    const slides = Object.keys(zip.files)
      .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => Number(a.match(/\d+/g)!.pop()) - Number(b.match(/\d+/g)!.pop()));
    const parts: string[] = [];
    for (const [i, n] of slides.entries()) {
      const xml = await zip.file(n)!.async("string");
      const runs = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => decodeXml(m[1]));
      if (runs.length) parts.push(`[슬라이드 ${i + 1}] ${runs.join(" ")}`);
    }
    text = parts.join("\n");
  }
  text = text.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) throw new Error("파일에서 텍스트를 찾지 못했습니다. 스캔 이미지 PDF는 글자 인식을 지원하지 않으니 내용을 직접 붙여넣으세요.");
  return text;
}

function decodeXml(s: string) {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}
