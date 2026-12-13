/**
 * 5단계 자동 구성(순수 함수): 교육 슬라이드(16:9), TBM A4 양식, 퀴즈 A4 문제지·정답지, 전자책 표지.
 * 표는 셀마다 편집 가능한 레이어(cellbg:표ID:행:열 사각형 + cell:표ID:행:열 글상자)로 만들어
 * PowerPoint 내보내기 때 실제 편집 가능한 표로 다시 만든다.
 */
import { fillSlots, fitFontSize, type FileRef } from "./templates";
import { brandColors, brandSlots, templateDoc } from "./compose";
import { rect, text } from "./layers";
import { layerId } from "@/lib/webtoon/layout";
import type { BrandProfile } from "@/lib/domain/types";
import type { EditorDoc, EditorLayer, TextLayer } from "@/lib/domain/webtoon";
import type { DesignPage, DesignTemplate } from "@/lib/domain/content";
import {
  EDU_METHODS,
  eduTypeLabel,
  riskGrade,
  riskScore,
  type EbookBasics,
  type EducationBasics,
  type EducationMaterial,
  type EduSlide,
  type QuizSet,
  type TbmBasics,
  type TbmSheet,
} from "@/lib/domain/education";

export const SLIDE_W = 1600;
export const SLIDE_H = 900;
export const A4_W = 1240;
export const A4_H = 1754;

const LH = 1.3;

/** 글상자 안에 필요한 줄 수(한글 글자 폭 ≈ 글자 크기로 근사, 렌더러 여백 16px 반영) */
export function estimateLines(value: string, width: number, fontSize: number): number {
  const perLine = Math.max(1, Math.floor(Math.max(10, width - 16) / (fontSize * 0.92)));
  return value.split("\n").reduce((n, para) => n + Math.max(1, Math.ceil([...para].length / perLine)), 0);
}
export const textHeight = (value: string, width: number, fontSize: number) => Math.ceil(estimateLines(value, width, fontSize) * fontSize * LH + 14);

interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

/* ---------------- 표 ---------------- */

export interface TableOptions {
  colRatios?: number[];
  fontSize?: number;
  minFont?: number;
  headerFill: string;
  headerColor?: string;
  border?: string;
  /** 셀 배경(머리글 제외) */
  fill?: (row: number, col: number) => string | undefined;
  /** 최소 행 높이 */
  minRowH?: number;
  /** 행 높이를 영역에 맞춰 늘림 */
  stretch?: boolean;
  align?: (row: number, col: number) => "left" | "center" | "right";
  bold?: (row: number, col: number) => boolean;
}

/** data[0] = 머리글 행 */
export function tableLayers(tid: string, area: Area, data: string[][], o: TableOptions): { layers: EditorLayer[]; height: number; overflow: boolean } {
  const cols = Math.max(1, ...data.map((r) => r.length));
  const ratios = o.colRatios?.length === cols ? o.colRatios : Array(cols).fill(1);
  const sum = ratios.reduce((a, b) => a + b, 0);
  const colW = ratios.map((r) => Math.floor((area.w * r) / sum));
  colW[cols - 1] = area.w - colW.slice(0, -1).reduce((a, b) => a + b, 0);
  let fs = o.fontSize ?? 22;
  const min = o.minFont ?? 12;
  const minRowH = o.minRowH ?? 0;
  let heights: number[] = [];
  for (let i = 0; i < 40; i++) {
    heights = data.map((row) => Math.max(minRowH, ...colW.map((w, c) => textHeight(row[c] ?? "", w, fs))));
    if (heights.reduce((a, b) => a + b, 0) <= area.h || fs <= min) break;
    fs = Math.max(min, Math.floor(fs * 0.93));
  }
  let total = heights.reduce((a, b) => a + b, 0);
  if (o.stretch && total < area.h) {
    const extra = Math.floor((area.h - total) / data.length);
    heights = heights.map((h) => h + extra);
    total = heights.reduce((a, b) => a + b, 0);
  }
  const layers: EditorLayer[] = [];
  let y = area.y;
  data.forEach((row, r) => {
    let x = area.x;
    for (let c = 0; c < cols; c++) {
      const head = r === 0;
      layers.push(rect("표 셀 배경", x, y, colW[c], heights[r], head ? o.headerFill : (o.fill?.(r, c) ?? "#FFFFFF"), { stroke: o.border ?? "#CBD5E1", strokeWidth: 1, slot: `cellbg:${tid}:${r}:${c}` }));
      layers.push(
        text(`cell:${tid}:${r}:${c}`, head ? "표 머리글" : "표 셀", x, y, colW[c], heights[r], row[c] ?? "", fs, {
          fill: head ? (o.headerColor ?? "#FFFFFF") : "#111827",
          fontWeight: head || o.bold?.(r, c) ? "bold" : "normal",
          align: head ? "center" : (o.align?.(r, c) ?? "left"),
        }),
      );
      x += colW[c];
    }
    y += heights[r];
  });
  return { layers, height: total, overflow: total > area.h + 1 };
}

/* ---------------- 상자(제목 + 목록) ---------------- */

interface BoxStyle {
  head: string;
  headColor?: string;
  bg: string;
  fg?: string;
  fontSize: number;
}

export function sectionBox(name: string, a: Area, heading: string, body: string, st: BoxStyle): EditorLayer[] {
  const headH = Math.round(st.fontSize * 1.9);
  const fs = fitFontSize(body || " ", a.w, a.h - headH, st.fontSize, LH, 11);
  return [
    rect(`${name} 상자`, a.x, a.y, a.w, a.h, st.bg, { stroke: st.head, strokeWidth: 2, cornerRadius: 8 }),
    rect(`${name} 머리`, a.x, a.y, a.w, headH, st.head, { cornerRadius: 8 }),
    text(undefined, `${name} 제목`, a.x, a.y, a.w, headH, heading, Math.round(st.fontSize * 1.05), { fontWeight: "bold", fill: st.headColor ?? "#FFFFFF" }),
    text(undefined, `${name} 내용`, a.x, a.y + headH, a.w, a.h - headH, body, fs, { fill: st.fg ?? "#111827", baseFontSize: st.fontSize }),
  ];
}

const bullets = (xs: string[], mark = "•") => xs.filter((x) => x?.trim()).map((x) => `${mark} ${x.trim()}`).join("\n");
const numbered = (xs: string[]) => xs.filter((x) => x?.trim()).map((x, i) => `${i + 1}. ${x.trim()}`).join("\n");

const RED = { head: "#B91C1C", bg: "#FEF2F2" };
const GREEN = { head: "#15803D", bg: "#F0FDF4" };
const BLUE = { head: "#1D4ED8", bg: "#EFF6FF" };
const ORANGE = { head: "#C2410C", bg: "#FFF7ED" };
const GRAY = { head: "#374151", bg: "#F9FAFB" };

/* ---------------- 교육 슬라이드 ---------------- */

function bodyArea(doc: EditorDoc): { area: Area; rest: EditorLayer[]; body: TextLayer | null } {
  const body = doc.layers.find((l) => l.slot === "body" && l.type === "text") as TextLayer | undefined;
  const area = body ? { x: body.x, y: body.y, w: body.width, h: body.height } : { x: doc.width * 0.05, y: doc.height * 0.19, w: doc.width * 0.9, h: doc.height * 0.68 };
  return { area, rest: doc.layers.filter((l) => l !== body), body: body ?? null };
}

function slideImage(a: Area, prev: FileRef | null): EditorLayer {
  return { rotation: 0, locked: false, visible: true, id: layerId("image"), type: "image", name: "슬라이드 이미지", slot: "image", x: Math.round(a.x), y: Math.round(a.y), width: Math.round(a.w), height: Math.round(a.h), path: prev?.path ?? "", url: prev?.url ?? "", fit: "cover" };
}

export interface SlideContext {
  basics: EducationBasics;
  material: EducationMaterial;
  /** 같은 유형 슬라이드 중 몇 번째인지(사례·실습 순서 배정) */
  occurrence: number;
  image: FileRef | null;
}

/** 슬라이드 유형별 본문 레이어 */
export function slideBody(slide: EduSlide, a: Area, ctx: SlideContext): EditorLayer[] {
  const m = ctx.material;
  const fs = 26;
  const tid = layerId("tbl");
  const fallback = () => [text("body", "본문", a.x, a.y, a.w, a.h, bullets(slide.bullets), fitFontSize(bullets(slide.bullets), a.w, a.h, 30), { baseFontSize: 30 })];
  switch (slide.layout) {
    case "agenda":
    case "summary": {
      const items = slide.layout === "summary" && m.summary.length ? m.summary : slide.bullets;
      const value = numbered(items);
      return [text("body", "본문", a.x, a.y, a.w, a.h, value, fitFontSize(value, a.w, a.h, 32), { baseFontSize: 32, background: slide.layout === "summary" ? "#F3F4F6" : "" })];
    }
    case "bullets": {
      const value = bullets(slide.bullets);
      const tw = a.w * 0.58;
      return [
        text("body", "본문", a.x, a.y, tw, a.h, value, fitFontSize(value, tw, a.h, 30), { baseFontSize: 30 }),
        slideImage({ x: a.x + a.w * 0.61, y: a.y, w: a.w * 0.39, h: a.h }, ctx.image),
      ];
    }
    case "table": {
      const t = slide.table;
      if (!t.headers.length || !t.rows.length) return fallback();
      return tableLayers(tid, a, [t.headers, ...t.rows.map((r) => t.headers.map((_, i) => r.cells?.[i] ?? ""))], { headerFill: "#1F4E9E", fontSize: fs }).layers;
    }
    case "hazards": {
      const hz = m.hazards.slice(0, 5);
      const left = hz.length ? hz.map((h) => `▲ ${h.hazard}${h.cause ? ` — ${h.cause}` : ""}`).join("\n") : bullets(slide.bullets);
      const right = hz.length ? hz.map((h) => `✔ ${h.controls.join(", ")}`).join("\n") : "";
      const w = a.w * 0.46;
      return [
        ...sectionBox("유해·위험요인", { x: a.x, y: a.y, w, h: a.h }, "⚠ 유해·위험요인", left, { ...RED, fontSize: 24 }),
        text(undefined, "화살표", a.x + w, a.y + a.h / 2 - 40, a.w - 2 * w, 80, "➜", 56, { align: "center", fill: "#6B7280", fontWeight: "bold" }),
        ...sectionBox("감소대책", { x: a.x + a.w - w, y: a.y, w, h: a.h }, "✔ 위험성 감소대책", right, { ...GREEN, fontSize: 24 }),
      ];
    }
    case "compare": {
      const rows = m.comparisons.slice(0, 3);
      if (!rows.length) return fallback();
      return tableLayers(tid, a, [["작업 상황", "✕ 불안전한 작업방법", "○ 올바른 작업방법"], ...rows.map((r) => [r.situation, r.wrong, r.right])], {
        headerFill: "#374151",
        colRatios: [1, 1.6, 1.6],
        fontSize: 24,
        fill: (_r, c) => (c === 1 ? RED.bg : c === 2 ? GREEN.bg : "#F9FAFB"),
        bold: (_r, c) => c === 0,
        stretch: true,
      }).layers;
    }
    case "risk": {
      const hz = m.hazards.slice(0, 6);
      if (!hz.length) return fallback();
      const noteH = 44;
      const t = tableLayers(
        tid,
        { ...a, h: a.h - noteH },
        [["유해·위험요인", "가능성(1~5)", "중대성(1~4)", "위험성", "감소대책"], ...hz.map((h) => {
          const sc = riskScore(h.likelihood, h.severity);
          return [h.hazard, String(h.likelihood), String(h.severity), `${sc} ${riskGrade(sc).label.split("(")[0]}`, h.controls.join(", ")];
        })],
        {
          headerFill: "#1F2937",
          colRatios: [2.2, 0.9, 0.9, 1.1, 3],
          fontSize: 22,
          align: (_r, c) => (c >= 1 && c <= 3 ? "center" : "left"),
          fill: (r, c) => (c === 3 ? riskTint(riskScore(hz[r - 1].likelihood, hz[r - 1].severity)) : undefined),
        },
      );
      return [
        ...t.layers,
        text(undefined, "위험성 기준", a.x, a.y + Math.min(t.height, a.h - noteH), a.w, noteH, "위험성 = 가능성(빈도 1~5) × 중대성(강도 1~4). 등급 기준(1~4 낮음 · 5~8 보통 · 9~12 높음 · 15~20 매우 높음)은 사업장 위험성평가 기준에 맞게 조정하세요.", 16, { fill: "#4B5563" }),
      ];
    }
    case "case": {
      const c = m.cases[ctx.occurrence % Math.max(1, m.cases.length)];
      if (!c) return fallback();
      const badge = c.fromDb ? `재해사례 DB · 출처: ${c.sourceName || "미기재"} · ${c.verified ? "검증됨" : "미검증(원문 확인 필요)"}` : "가상 예시 — 실제 사고가 아닙니다(교육용 재구성)";
      const half = a.w * 0.56;
      return [
        rect("사례 표시", a.x, a.y, a.w, 44, c.fromDb ? "#DBEAFE" : "#FEF3C7", { cornerRadius: 6 }),
        text(undefined, "사례 출처", a.x, a.y, a.w, 44, badge, 18, { fill: c.fromDb ? "#1E3A8A" : "#92400E", fontWeight: "bold" }),
        ...sectionBox("사고 개요", { x: a.x, y: a.y + 56, w: half - 12, h: a.h - 56 }, c.title || "사고 개요", c.summary, { ...GRAY, fontSize: 22 }),
        ...sectionBox("사고 원인", { x: a.x + half, y: a.y + 56, w: a.w - half, h: (a.h - 56) * 0.55 - 6 }, "사고 원인", bullets(c.causes), { ...RED, fontSize: 21 }),
        ...sectionBox("교훈", { x: a.x + half, y: a.y + 56 + (a.h - 56) * 0.55 + 6, w: a.w - half, h: (a.h - 56) * 0.45 - 6 }, "교훈", c.lesson, { ...GREEN, fontSize: 21 }),
      ];
    }
    case "law": {
      const laws = m.laws.slice(0, 6);
      if (!laws.length) return fallback();
      const noteH = 40;
      const t = tableLayers(
        tid,
        { ...a, h: a.h - noteH },
        [["법령·조문", "요지", "구분", "시행일", "적용대상", "확인"], ...laws.map((l) => [`${l.lawName} ${l.article}`.trim(), l.summary, l.obligation === "mandatory" ? "법적 의무" : "권고", l.effectiveAt || "미확인", l.appliesTo || "미확인", l.verified ? "✔ 검증" : "⚠ 미검증"])],
        {
          headerFill: "#1F4E9E",
          colRatios: [1.8, 3, 0.9, 1.1, 1.4, 0.9],
          fontSize: 20,
          align: (_r, c) => (c >= 2 && c !== 4 ? "center" : "left"),
          fill: (r, c) => (c === 2 ? (laws[r - 1].obligation === "mandatory" ? "#FEE2E2" : "#E0F2FE") : c === 5 ? (laws[r - 1].verified ? "#DCFCE7" : "#FEF3C7") : undefined),
        },
      );
      return [...t.layers, text(undefined, "법령 안내", a.x, a.y + Math.min(t.height, a.h - noteH), a.w, noteH, "⚠ 미검증 항목은 국가법령정보센터 원문·시행일을 확인한 뒤 사용하세요. AI는 법적 적합성을 보증하지 않습니다.", 16, { fill: "#92400E" })];
    }
    case "quiz": {
      const qs = m.mcq.slice(ctx.occurrence * 2, ctx.occurrence * 2 + 2);
      if (!qs.length) return fallback();
      const h = a.h / qs.length;
      return qs.flatMap((q, i) => {
        const value = `Q${ctx.occurrence * 2 + i + 1}. ${q.question}\n${q.choices.map((c, k) => `  ${"①②③④⑤"[k]} ${c}`).join("\n")}`;
        return [text(undefined, `문제 ${i + 1}`, a.x, a.y + i * h, a.w, h - 10, value, fitFontSize(value, a.w, h - 10, 26), { background: i % 2 ? "#FFFFFF" : "#F9FAFB" })];
      });
    }
    case "activity": {
      const act = m.activities[ctx.occurrence % Math.max(1, m.activities.length)];
      if (!act) return fallback();
      const w = a.w * 0.5;
      return [
        ...sectionBox("진행 방법", { x: a.x, y: a.y, w: w - 10, h: a.h }, `${act.kind === "practice" ? "실습" : "토의"} · ${act.title} (${act.minutes}분)`, act.guide, { ...BLUE, fontSize: 22 }),
        ...sectionBox("토의 질문", { x: a.x + w + 10, y: a.y, w: a.w - w - 10, h: a.h }, "생각해 볼 질문", numbered(act.questions), { ...ORANGE, fontSize: 22 }),
      ];
    }
    default:
      return fallback();
  }
}

function riskTint(score: number): string {
  const t = riskGrade(score).tone;
  return t === "critical" ? "#FECACA" : t === "high" ? "#FED7AA" : t === "mid" ? "#FEF08A" : "#BBF7D0";
}

export function eduCoverLine(b: EducationBasics): string {
  const method = EDU_METHODS.find((m) => m.value === b.method)?.label ?? "";
  return [b.audience && `대상: ${b.audience}`, `교육시간: ${b.durationMin}분`, method && `방식: ${method}`].filter(Boolean).join("  ·  ");
}

/** 교육자료 → 슬라이드 페이지(기존 페이지 ID·이미지 유지) */
export function composeEduSlides(input: { basics: EducationBasics; material: EducationMaterial; brand: BrandProfile | null; templates: DesignTemplate[]; previous?: DesignPage[] }): DesignPage[] {
  const { basics, material, brand } = input;
  const colors = brandColors(brand);
  const seen = new Map<string, number>();
  const slides = material.slides;
  return slides.map((s, i) => {
    const prev = input.previous?.[i];
    const cover = s.layout === "cover" || i === 0;
    const base = templateDoc(basics.templateKey, "education", SLIDE_W, SLIDE_H, colors, input.templates, cover ? "cover" : "body");
    const bs = brandSlots(brand);
    if (cover) {
      const doc = fillSlots(base, { title: s.title || basics.title, subtitle: eduTypeLabel(basics), body: eduCoverLine(basics), company: bs.company, footer: bs.footer, logo: null });
      return { id: prev?.id ?? `slide_${layerId("s")}`, role: "cover", label: "표지", doc };
    }
    const filled = fillSlots(base, { title: s.title, pageNo: String(i + 1), footer: bs.footer, logo: bs.logo });
    const { area, rest } = bodyArea(filled);
    const n = seen.get(s.layout) ?? 0;
    seen.set(s.layout, n + 1);
    const prevImg = prev?.doc.layers.find((l) => l.slot === "image" && l.type === "image");
    const image = prevImg && prevImg.type === "image" && prevImg.path ? { path: prevImg.path, url: prevImg.url } : null;
    const body = slideBody(s, area, { basics, material, occurrence: n, image });
    return { id: prev?.id ?? `slide_${layerId("s")}`, role: s.layout, label: s.title, doc: { ...filled, layers: [...rest, ...body] } };
  });
}

/* ---------------- TBM A4 ---------------- */

export function composeTbmPage(input: { basics: TbmBasics; sheet: TbmSheet | null; brand: BrandProfile | null; templates: DesignTemplate[]; templateKey: string; previousId?: string }): DesignPage {
  const { basics: b, brand } = input;
  const s: TbmSheet = input.sheet ?? { hazards: [], checks: [], controls: [], ppe: [], emergency: [], discussion: [], keyMessage: "", script: [] };
  const base = templateDoc(input.templateKey, "tbm", A4_W, A4_H, brandColors(brand), input.templates);
  const bs = brandSlots(brand);
  const filled = fillSlots(base, { title: `TBM · ${b.workName || b.title}`, subtitle: `${b.durationMin}분 TBM`, footer: bs.footer, logo: bs.logo });
  const { area: a, rest } = bodyArea(filled);
  const layers: EditorLayer[] = [];
  const info = tableLayers(
    layerId("tbl"),
    { x: a.x, y: a.y, w: a.w, h: 200 },
    [
      ["항목", "내용", "항목", "내용"],
      ["작업명", b.workName, "일시", b.date || "    .   .   .   :"],
      ["작업 장소", b.location, "작업팀 / 리더", [b.team, b.leader].filter(Boolean).join(" / ")],
      ["작업 내용", b.workContent, "소요 시간", `${b.durationMin}분`],
    ],
    { headerFill: "#374151", colRatios: [1, 2.6, 1.1, 1.6], fontSize: 19, minRowH: 40, bold: (_r, c) => c % 2 === 0 },
  );
  layers.push(...info.layers);
  let y = a.y + info.height + 14;
  const gap = 12;
  const colW = (a.w - gap) / 2;
  const boxH = 205;
  const grid: [string, string, string[], typeof RED][] = [
    ["위험요인", "⚠ 주요 유해·위험요인", s.hazards, RED],
    ["감소대책", "✔ 위험성 감소대책", s.controls, GREEN],
    ["확인사항", "☑ 작업 전 확인사항", s.checks, BLUE],
    ["보호구", "◆ 개인보호구 착용사항", s.ppe, BLUE],
    ["비상조치", "■ 비상시 조치사항", s.emergency, ORANGE],
    ["토의사항", "● 근로자 토의사항", s.discussion, GRAY],
  ];
  grid.forEach(([name, head, items, st], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    layers.push(...sectionBox(name, { x: a.x + col * (colW + gap), y: y + row * (boxH + gap), w: colW, h: boxH }, head, bullets(items, items === s.checks ? "□" : "•"), { ...st, fontSize: 19 }));
  });
  y += 3 * (boxH + gap);
  const msgH = 70;
  layers.push(rect("핵심 메시지 띠", a.x, y, a.w, msgH, brandColors(brand).secondary, { cornerRadius: 8 }));
  layers.push(text(undefined, "핵심 안전 메시지", a.x, y, a.w, msgH, `핵심 안전 메시지: ${s.keyMessage || "                                   "}`, fitFontSize(`핵심 안전 메시지: ${s.keyMessage}`, a.w, msgH, 24), { fontWeight: "bold", align: "center", fill: "#111827" }));
  y += msgH + 14;
  const n = Math.min(30, Math.max(4, Math.round(b.participantRows) || 12));
  const half = Math.ceil(n / 2);
  const rows: string[][] = [["번호", "소속", "성명", "서명", "번호", "소속", "성명", "서명"]];
  for (let i = 0; i < half; i++) rows.push([String(i + 1), "", "", "", i + half < n ? String(i + half + 1) : "", "", "", ""]);
  layers.push(text(undefined, "참여자 확인란 제목", a.x, y, a.w, 36, "참여자 확인란(TBM 내용을 듣고 이해하였음을 확인합니다)", 18, { fontWeight: "bold", fill: "#374151" }));
  y += 40;
  const remain = a.y + a.h - y;
  layers.push(...tableLayers(layerId("tbl"), { x: a.x, y, w: a.w, h: remain }, rows, { headerFill: "#6B7280", colRatios: [0.6, 1.3, 1.2, 1.4, 0.6, 1.3, 1.2, 1.4], fontSize: 17, minRowH: Math.min(48, Math.floor(remain / (half + 1))), align: () => "center" }).layers);
  return { id: input.previousId ?? `tbm_${layerId("p")}`, role: "tbm", label: "TBM A4", doc: { ...filled, layers: [...rest, ...layers] } };
}

/* ---------------- 퀴즈 A4 ---------------- */

const CIRCLED = "①②③④⑤⑥";

export function quizQuestionText(set: QuizSet): { text: string; kind: "mcq" | "ox" }[] {
  return [
    ...set.mcq.map((q, i) => ({ kind: "mcq" as const, text: `${i + 1}. ${q.question}\n${q.choices.map((c, k) => `   ${CIRCLED[k]} ${c}`).join("\n")}` })),
    ...set.ox.map((q, i) => ({ kind: "ox" as const, text: `${set.mcq.length + i + 1}. ${q.statement}   ( O / X )` })),
  ];
}

export function quizAnswerLines(set: QuizSet): string[] {
  return [
    ...set.mcq.map((q, i) => `${i + 1}. 정답 ${CIRCLED[q.answer] ?? "?"}  — ${q.explanation}`),
    ...set.ox.map((q, i) => `${set.mcq.length + i + 1}. 정답 ${q.answer ? "O" : "X"}  — ${q.explanation}`),
  ];
}

/** 블록(문단)들을 A4 페이지에 순서대로 배치 */
function flowPages(title: string, header: string | null, blocks: string[], fontSize: number, brand: BrandProfile | null, labelPrefix: string): DesignPage[] {
  const M = 90;
  const W = A4_W - 2 * M;
  const pages: DesignPage[] = [];
  let layers: EditorLayer[] = [];
  let y = 0;
  const bs = brandSlots(brand);
  const startPage = () => {
    layers = [
      text("title", "제목", M, 60, W, 70, title, 34, { fontWeight: "bold", fill: brandColors(brand).primary }),
      rect("제목 밑줄", M, 134, W, 4, brandColors(brand).primary),
    ];
    y = 150;
    if (header && pages.length === 0) {
      layers.push(text(undefined, "응시자 정보", M, y, W, 50, header, 20, { fill: "#374151" }));
      y += 62;
    }
  };
  const endPage = () => {
    const n = pages.length + 1;
    layers.push(text("footer", "하단 문구", M, A4_H - 80, W * 0.6, 40, bs.footer ?? "", 15, { fill: "#6B7280" }));
    layers.push(text("pageNo", "쪽 번호", A4_W - M - 200, A4_H - 80, 200, 40, String(n), 15, { fill: "#6B7280", align: "right" }));
    pages.push({ id: `${labelPrefix}_${n}`, role: labelPrefix, label: `${labelPrefix === "answers" ? "정답지" : "문제지"} ${n}`, doc: { width: A4_W, height: A4_H, background: "#FFFFFF", layers } });
  };
  startPage();
  const bottom = A4_H - 110;
  for (const b of blocks) {
    const h = textHeight(b, W, fontSize) + 8;
    if (y + h > bottom && layers.length > 3) {
      endPage();
      startPage();
    }
    layers.push(text(undefined, "문항", M, y, W, Math.min(h, bottom - y), b, fontSize));
    y += h + 10;
  }
  endPage();
  return pages;
}

export function composeQuizPages(input: { title: string; set: QuizSet; brand: BrandProfile | null }): DesignPage[] {
  const q = flowPages(input.title, "소속: ______________   성명: ______________   점수: ______ / " + (input.set.mcq.length + input.set.ox.length), quizQuestionText(input.set).map((x) => x.text), 22, input.brand, "questions");
  const a = flowPages(`${input.title} — 정답 및 해설`, null, quizAnswerLines(input.set), 20, input.brand, "answers");
  return [...q, ...a];
}

/* ---------------- 전자책 표지 ---------------- */

export function ebookPagePx(trim: string): { width: number; height: number; mm: { w: number; h: number } } {
  const mm = trim === "A4" ? { w: 210, h: 297 } : trim === "B5" ? { w: 182, h: 257 } : { w: 148, h: 210 };
  return { width: Math.round((mm.w / 25.4) * 150), height: Math.round((mm.h / 25.4) * 150), mm };
}

export function composeEbookCover(input: { basics: EbookBasics; brand: BrandProfile | null; templates: DesignTemplate[]; templateKey: string; image: FileRef | null; previousId?: string }): DesignPage {
  const { width, height } = ebookPagePx(input.basics.trim);
  const b = input.basics;
  const doc = templateDoc(input.templateKey, "ebook", width, height, brandColors(input.brand), input.templates);
  const bs = brandSlots(input.brand);
  return {
    id: input.previousId ?? "cover",
    role: "cover",
    label: "표지",
    doc: fillSlots(doc, { title: b.title, subtitle: b.subtitle, body: b.author ? `지은이 ${b.author}` : "", company: b.publisher || bs.company, logo: bs.logo, image: input.image }),
  };
}
