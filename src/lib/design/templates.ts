/**
 * 내장 디자인 템플릿과 슬롯 채우기.
 * 템플릿 = 슬롯(slot)이 지정된 레이어 묶음. AI 문구·이미지·로고는 슬롯에 채워 넣고,
 * 사용자가 저장한 템플릿도 같은 방식으로 재사용한다(편집 가능한 레이어 유지).
 */
import { layerId } from "@/lib/webtoon/layout";
import type { EditorDoc, EditorLayer, ImageLayer, LogoLayer, RectLayer, TextLayer } from "@/lib/domain/webtoon";
import type { TemplateKind } from "@/lib/domain/content";

export interface TemplateColors {
  primary: string;
  secondary: string;
}
export const DEFAULT_COLORS: TemplateColors = { primary: "#1F4E9E", secondary: "#F59E0B" };

export interface FileRef {
  path: string;
  url: string;
}

/** 슬롯에 채울 값. undefined = 그대로 둠, null = 해당 레이어 제거(로고·안내문) */
export interface SlotValues {
  title?: string;
  subtitle?: string;
  slogan?: string;
  body?: string;
  rules?: string[];
  causes?: string[];
  image?: FileRef | null;
  logo?: FileRef | null;
  footer?: string;
  company?: string;
  pageNo?: string;
  notice?: string | null;
}

const B = { rotation: 0, locked: false, visible: true } as const;
const r = Math.round;

function text(slot: string | undefined, name: string, x: number, y: number, w: number, h: number, value: string, fontSize: number, o: Partial<TextLayer> = {}): TextLayer {
  return { ...B, id: layerId("text"), type: "text", name, slot, x: r(x), y: r(y), width: r(w), height: r(h), text: value, fontSize: r(fontSize), fontWeight: "normal", fill: "#111827", align: "left", background: "", ...o };
}
function rect(name: string, x: number, y: number, w: number, h: number, fill: string, o: Partial<RectLayer> = {}): RectLayer {
  return { ...B, id: layerId("rect"), type: "rect", name, x: r(x), y: r(y), width: r(w), height: r(h), fill, stroke: "#000000", strokeWidth: 0, cornerRadius: 0, ...o };
}
function image(x: number, y: number, w: number, h: number, name = "메인 이미지"): ImageLayer {
  return { ...B, id: layerId("image"), type: "image", name, slot: "image", x: r(x), y: r(y), width: r(w), height: r(h), path: "", url: "", fit: "cover" };
}
function logo(x: number, y: number, w: number, h: number): LogoLayer {
  return { ...B, id: layerId("logo"), type: "logo", name: "회사 로고(원본)", slot: "logo", x: r(x), y: r(y), width: r(w), height: r(h), path: "", url: "" };
}

/* ---------------- 포스터·안내문 ---------------- */

type Builder = (W: number, H: number, c: TemplateColors) => EditorLayer[];

function footerBand(W: number, H: number, y: number, bg: string, fg: string): EditorLayer[] {
  const h = H - y;
  return [
    rect("하단 띠", 0, y, W, h, bg),
    logo(W * 0.05, y + h * 0.18, W * 0.22, h * 0.64),
    text("footer", "하단 문구", W * 0.3, y + h * 0.15, W * 0.65, h * 0.7, "회사명 · 안전보건팀", W * 0.022, { fill: fg, align: "right" }),
  ];
}

function noticeLine(W: number, y: number, h: number, fg = "#4B5563"): TextLayer {
  return text("notice", "실제 사례 안내문", W * 0.05, y, W * 0.9, h, "본 콘텐츠는 실제 산업재해 사례를 바탕으로 재구성하였습니다.", W * 0.016, { fill: fg, align: "center" });
}

const posterClassic: Builder = (W, H, c) => {
  if (W > H) {
    return [
      image(0, 0, W * 0.48, H * 0.88),
      text("title", "제목", W * 0.52, H * 0.06, W * 0.44, H * 0.2, "제목", H * 0.075, { fontWeight: "bold", fill: c.primary }),
      text("subtitle", "부제목", W * 0.52, H * 0.27, W * 0.44, H * 0.1, "부제목", H * 0.035, { fill: "#374151" }),
      text("slogan", "슬로건", W * 0.52, H * 0.38, W * 0.44, H * 0.1, "슬로건", H * 0.045, { fontWeight: "bold", fill: c.secondary }),
      rect("수칙 상자", W * 0.52, H * 0.5, W * 0.44, H * 0.34, "#F3F4F6", { cornerRadius: H * 0.02 }),
      text("rules", "안전수칙", W * 0.54, H * 0.52, W * 0.4, H * 0.3, "✔ 안전수칙", H * 0.03, { fill: "#111827" }),
      ...footerBand(W, H, H * 0.88, c.primary, "#FFFFFF"),
    ];
  }
  return [
    rect("상단 띠", 0, 0, W, H * 0.18, c.primary),
    text("title", "제목", W * 0.05, H * 0.025, W * 0.9, H * 0.1, "제목", W * 0.075, { fontWeight: "bold", fill: "#FFFFFF", align: "center" }),
    text("subtitle", "부제목", W * 0.05, H * 0.122, W * 0.9, H * 0.05, "부제목", W * 0.032, { fill: "#E5E7EB", align: "center" }),
    image(W * 0.06, H * 0.2, W * 0.88, H * 0.38),
    text("slogan", "슬로건", W * 0.05, H * 0.595, W * 0.9, H * 0.075, "슬로건", W * 0.05, { fontWeight: "bold", fill: c.primary, align: "center" }),
    rect("수칙 상자", W * 0.06, H * 0.68, W * 0.88, H * 0.19, "#F3F4F6", { cornerRadius: W * 0.02 }),
    text("rules", "안전수칙", W * 0.09, H * 0.69, W * 0.82, H * 0.17, "✔ 안전수칙", W * 0.032),
    noticeLine(W, H * 0.873, H * 0.022),
    ...footerBand(W, H, H * 0.9, "#111827", "#FFFFFF"),
  ];
};

const posterAlert: Builder = (W, H, c) => {
  const s = Math.min(W, H);
  return [
    rect("배경", 0, 0, W, H, "#111827"),
    rect("경고 테두리", s * 0.02, s * 0.02, W - s * 0.04, H - s * 0.04, "rgba(0,0,0,0)", { stroke: "#FACC15", strokeWidth: s * 0.02 }),
    rect("경고 띠", s * 0.04, s * 0.04, W - s * 0.08, H * 0.16, "#FACC15"),
    text("title", "제목", W * 0.07, s * 0.05, W * 0.86, H * 0.14, "제목", s * 0.08, { fontWeight: "bold", fill: "#111827", align: "center" }),
    text("subtitle", "부제목", W * 0.07, H * 0.21, W * 0.86, H * 0.05, "부제목", s * 0.032, { fill: "#F9FAFB", align: "center" }),
    image(W * 0.08, H * 0.27, W * 0.84, H * 0.34),
    text("slogan", "슬로건", W * 0.07, H * 0.625, W * 0.86, H * 0.08, "슬로건", s * 0.055, { fontWeight: "bold", fill: c.secondary === DEFAULT_COLORS.secondary ? "#FACC15" : c.secondary, align: "center" }),
    text("rules", "안전수칙", W * 0.1, H * 0.71, W * 0.8, H * 0.16, "✔ 안전수칙", s * 0.032, { fill: "#F9FAFB" }),
    noticeLine(W, H * 0.87, H * 0.022, "#D1D5DB"),
    logo(W * 0.07, H * 0.9, W * 0.22, H * 0.06),
    text("footer", "하단 문구", W * 0.32, H * 0.905, W * 0.61, H * 0.05, "회사명 · 안전보건팀", s * 0.022, { fill: "#D1D5DB", align: "right" }),
  ];
};

const posterRules: Builder = (W, H, c) => [
  text("title", "제목", W * 0.06, H * 0.04, W * 0.6, H * 0.12, "제목", W * 0.065, { fontWeight: "bold", fill: c.primary }),
  text("subtitle", "부제목", W * 0.06, H * 0.16, W * 0.6, H * 0.06, "부제목", W * 0.03, { fill: "#4B5563" }),
  image(W * 0.68, H * 0.04, W * 0.26, H * 0.18, "보조 이미지"),
  rect("구분선", W * 0.06, H * 0.235, W * 0.88, Math.max(4, H * 0.004), c.primary),
  text("rules", "안전수칙", W * 0.06, H * 0.26, W * 0.88, H * 0.48, "✔ 안전수칙", W * 0.042, { fontWeight: "bold" }),
  rect("슬로건 상자", W * 0.06, H * 0.76, W * 0.88, H * 0.09, c.primary, { cornerRadius: W * 0.02 }),
  text("slogan", "슬로건", W * 0.08, H * 0.77, W * 0.84, H * 0.07, "슬로건", W * 0.042, { fontWeight: "bold", fill: "#FFFFFF", align: "center" }),
  noticeLine(W, H * 0.865, H * 0.022),
  ...footerBand(W, H, H * 0.9, "#F3F4F6", "#374151"),
];

const posterMinimal: Builder = (W, H, c) => [
  image(0, 0, W, H * 0.66),
  text("slogan", "슬로건", W * 0.07, H * 0.69, W * 0.86, H * 0.1, "슬로건", W * 0.065, { fontWeight: "bold", fill: "#111827" }),
  text("title", "제목", W * 0.07, H * 0.795, W * 0.86, H * 0.05, "제목", W * 0.032, { fill: c.primary, fontWeight: "bold" }),
  text("subtitle", "부제목", W * 0.07, H * 0.845, W * 0.86, H * 0.04, "부제목", W * 0.024, { fill: "#6B7280" }),
  noticeLine(W, H * 0.885, H * 0.02),
  logo(W * 0.07, H * 0.915, W * 0.2, H * 0.055),
];

const noticeCase: Builder = (W, H, c) => [
  rect("머리 띠", 0, 0, W, H * 0.1, c.primary),
  text(undefined, "머리말", W * 0.05, H * 0.015, W * 0.9, H * 0.07, "산업재해 사고사례 안내", W * 0.05, { fontWeight: "bold", fill: "#FFFFFF", align: "center" }),
  text("title", "제목", W * 0.05, H * 0.115, W * 0.9, H * 0.07, "제목", W * 0.045, { fontWeight: "bold", align: "center" }),
  image(W * 0.05, H * 0.195, W * 0.42, H * 0.25, "사고 상황 이미지"),
  text(undefined, "개요 제목", W * 0.5, H * 0.195, W * 0.45, H * 0.035, "■ 사고 개요", W * 0.03, { fontWeight: "bold", fill: c.primary }),
  text("body", "사고 개요", W * 0.5, H * 0.235, W * 0.45, H * 0.21, "사고 개요", W * 0.024),
  text(undefined, "원인 제목", W * 0.05, H * 0.46, W * 0.9, H * 0.035, "■ 사고 원인", W * 0.03, { fontWeight: "bold", fill: c.primary }),
  text("causes", "사고 원인", W * 0.05, H * 0.5, W * 0.9, H * 0.11, "• 사고 원인", W * 0.025),
  text(undefined, "대책 제목", W * 0.05, H * 0.62, W * 0.9, H * 0.035, "■ 재발방지대책", W * 0.03, { fontWeight: "bold", fill: c.primary }),
  text("rules", "재발방지대책", W * 0.05, H * 0.66, W * 0.9, H * 0.15, "✔ 대책", W * 0.026),
  rect("핵심 상자", W * 0.05, H * 0.82, W * 0.9, H * 0.06, "#FEF3C7", { cornerRadius: W * 0.015 }),
  text("slogan", "핵심 메시지", W * 0.07, H * 0.825, W * 0.86, H * 0.05, "핵심 메시지", W * 0.03, { fontWeight: "bold", align: "center" }),
  noticeLine(W, H * 0.885, H * 0.02),
  ...footerBand(W, H, H * 0.91, "#F3F4F6", "#374151"),
];

const noticeRules: Builder = (W, H, c) => [
  rect("머리 띠", 0, 0, W, H * 0.12, "#047857"),
  text(undefined, "머리말", W * 0.05, H * 0.015, W * 0.9, H * 0.05, "안전수칙 안내", W * 0.035, { fill: "#D1FAE5", align: "center" }),
  text("title", "제목", W * 0.05, H * 0.055, W * 0.9, H * 0.06, "제목", W * 0.05, { fontWeight: "bold", fill: "#FFFFFF", align: "center" }),
  text("subtitle", "적용 작업", W * 0.05, H * 0.135, W * 0.9, H * 0.045, "적용 작업·대상", W * 0.028, { fill: "#374151", align: "center" }),
  rect("수칙 테두리", W * 0.05, H * 0.19, W * 0.9, H * 0.55, "#FFFFFF", { stroke: "#047857", strokeWidth: Math.max(3, W * 0.004), cornerRadius: W * 0.015 }),
  text("rules", "안전수칙", W * 0.08, H * 0.205, W * 0.84, H * 0.52, "1. 안전수칙", W * 0.036),
  image(W * 0.05, H * 0.76, W * 0.3, H * 0.13, "보조 이미지"),
  text("slogan", "핵심 메시지", W * 0.38, H * 0.77, W * 0.57, H * 0.11, "핵심 메시지", W * 0.034, { fontWeight: "bold", fill: c.primary }),
  ...footerBand(W, H, H * 0.91, "#F3F4F6", "#374151"),
];

const campaign: Builder = (W, H, c) => [
  rect("배경", 0, 0, W, H, c.primary),
  rect("장식 원", W * 0.55, -H * 0.08, W * 0.6, W * 0.6, "rgba(255,255,255,0.08)", { cornerRadius: W * 0.3 }),
  text("subtitle", "캠페인명", W * 0.07, H * 0.06, W * 0.86, H * 0.05, "안전 캠페인", W * 0.03, { fill: "#E0E7FF" }),
  text("slogan", "슬로건", W * 0.07, H * 0.11, W * 0.86, H * 0.2, "슬로건", W * 0.08, { fontWeight: "bold", fill: "#FFFFFF" }),
  image(W * 0.07, H * 0.33, W * 0.86, H * 0.4),
  text("title", "제목", W * 0.07, H * 0.745, W * 0.86, H * 0.06, "제목", W * 0.04, { fontWeight: "bold", fill: c.secondary }),
  text("body", "본문", W * 0.07, H * 0.805, W * 0.86, H * 0.08, "본문", W * 0.026, { fill: "#F3F4F6" }),
  logo(W * 0.07, H * 0.9, W * 0.22, H * 0.06),
  text("footer", "하단 문구", W * 0.32, H * 0.91, W * 0.61, H * 0.045, "회사명 · 안전보건팀", W * 0.022, { fill: "#E5E7EB", align: "right" }),
];

/* ---------------- 카드뉴스 ---------------- */

type CardBuilder = (W: number, H: number, c: TemplateColors, role: string) => { background: string; layers: EditorLayer[] };

function cardPageNo(W: number, H: number, fg: string): TextLayer {
  return text("pageNo", "쪽 번호", W * 0.78, H * 0.025, W * 0.17, H * 0.045, "1 / 8", W * 0.026, { fill: fg, align: "right" });
}

const cardClean: CardBuilder = (W, H, c, role) => {
  if (role === "cover")
    return {
      background: "#FFFFFF",
      layers: [
        image(0, H * 0.42, W, H * 0.58),
        rect("색 띠", 0, 0, W, H * 0.42, c.primary),
        text("subtitle", "작은 제목", W * 0.07, H * 0.06, W * 0.86, H * 0.06, "안전보건 카드뉴스", W * 0.035, { fill: "#E0E7FF" }),
        text("title", "제목", W * 0.07, H * 0.12, W * 0.86, H * 0.22, "제목", W * 0.075, { fontWeight: "bold", fill: "#FFFFFF" }),
        logo(W * 0.07, H * 0.34, W * 0.22, H * 0.06),
      ],
    };
  if (role === "closing")
    return {
      background: c.primary,
      layers: [
        cardPageNo(W, H, "#E0E7FF"),
        text("title", "마무리 제목", W * 0.08, H * 0.18, W * 0.84, H * 0.2, "제목", W * 0.07, { fontWeight: "bold", fill: "#FFFFFF", align: "center" }),
        text("body", "본문", W * 0.08, H * 0.4, W * 0.84, H * 0.22, "본문", W * 0.038, { fill: "#F3F4F6", align: "center" }),
        text("rules", "핵심 문구", W * 0.08, H * 0.62, W * 0.84, H * 0.16, "", W * 0.034, { fill: "#FDE68A", align: "center" }),
        logo(W * 0.36, H * 0.82, W * 0.28, H * 0.08),
        text("footer", "하단 문구", W * 0.08, H * 0.92, W * 0.84, H * 0.045, "", W * 0.024, { fill: "#E0E7FF", align: "center" }),
      ],
    };
  return {
    background: "#FFFFFF",
    layers: [
      rect("머리 띠", 0, 0, W * 0.025, H * 0.2, c.primary),
      cardPageNo(W, H, "#6B7280"),
      text("title", "페이지 제목", W * 0.07, H * 0.06, W * 0.86, H * 0.12, "제목", W * 0.058, { fontWeight: "bold", fill: c.primary }),
      image(W * 0.07, H * 0.2, W * 0.86, H * 0.36),
      text("body", "본문", W * 0.07, H * 0.585, W * 0.86, H * 0.16, "본문", W * 0.036),
      text("rules", "핵심 항목", W * 0.07, H * 0.755, W * 0.86, H * 0.2, "✔ 항목", W * 0.034, { fontWeight: "bold", fill: "#1F2937", background: "#F3F4F6" }),
    ],
  };
};

const cardBold: CardBuilder = (W, H, c, role) => {
  const accent = c.secondary === DEFAULT_COLORS.secondary ? "#FACC15" : c.secondary;
  if (role === "cover")
    return {
      background: "#111827",
      layers: [
        image(0, 0, W, H * 0.6),
        rect("하단 어둠", 0, H * 0.45, W, H * 0.55, "rgba(17,24,39,0.92)"),
        text("subtitle", "작은 제목", W * 0.07, H * 0.55, W * 0.86, H * 0.05, "SAFETY", W * 0.035, { fill: accent, fontWeight: "bold" }),
        text("title", "제목", W * 0.07, H * 0.61, W * 0.86, H * 0.25, "제목", W * 0.08, { fontWeight: "bold", fill: "#FFFFFF" }),
        logo(W * 0.07, H * 0.88, W * 0.22, H * 0.07),
      ],
    };
  return {
    background: "#111827",
    layers: [
      cardPageNo(W, H, "#9CA3AF"),
      rect("강조 띠", W * 0.07, H * 0.07, W * 0.12, Math.max(6, H * 0.008), accent),
      text("title", "페이지 제목", W * 0.07, H * 0.09, W * 0.86, H * 0.14, "제목", W * 0.062, { fontWeight: "bold", fill: "#FFFFFF" }),
      image(W * 0.07, H * 0.24, W * 0.86, H * 0.33),
      text("body", "본문", W * 0.07, H * 0.6, W * 0.86, H * 0.16, "본문", W * 0.036, { fill: "#E5E7EB" }),
      text("rules", "핵심 항목", W * 0.07, H * 0.77, W * 0.86, H * 0.19, role === "closing" ? "" : "✔ 항목", W * 0.034, { fontWeight: "bold", fill: accent }),
      ...(role === "closing" ? [logo(W * 0.07, H * 0.9, W * 0.22, H * 0.06)] : []),
    ],
  };
};

const cardSoft: CardBuilder = (W, H, c, role) => {
  const bg = "#FFF7ED";
  if (role === "cover")
    return {
      background: bg,
      layers: [
        text("subtitle", "작은 제목", W * 0.08, H * 0.07, W * 0.84, H * 0.05, "오늘의 안전 이야기", W * 0.035, { fill: "#C2410C", align: "center" }),
        text("title", "제목", W * 0.08, H * 0.13, W * 0.84, H * 0.2, "제목", W * 0.072, { fontWeight: "bold", fill: "#1F2937", align: "center" }),
        image(W * 0.12, H * 0.35, W * 0.76, H * 0.5),
        logo(W * 0.39, H * 0.88, W * 0.22, H * 0.07),
      ],
    };
  return {
    background: bg,
    layers: [
      cardPageNo(W, H, "#9A3412"),
      rect("제목 상자", W * 0.06, H * 0.06, W * 0.88, H * 0.13, "#FFFFFF", { cornerRadius: W * 0.04, stroke: "#FDBA74", strokeWidth: 3 }),
      text("title", "페이지 제목", W * 0.09, H * 0.075, W * 0.82, H * 0.1, "제목", W * 0.055, { fontWeight: "bold", fill: c.primary, align: "center" }),
      image(W * 0.15, H * 0.22, W * 0.7, H * 0.33),
      text("body", "본문", W * 0.08, H * 0.58, W * 0.84, H * 0.17, "본문", W * 0.036, { align: "center" }),
      text("rules", "핵심 항목", W * 0.08, H * 0.76, W * 0.84, H * 0.19, role === "closing" ? "" : "✔ 항목", W * 0.034, { fill: "#7C2D12" }),
      ...(role === "closing" ? [logo(W * 0.39, H * 0.9, W * 0.22, H * 0.06)] : []),
    ],
  };
};

/* ---------------- 홈페이지 썸네일 ---------------- */

const thumbImage: Builder = (W, H) => [
  image(0, 0, W, H),
  rect("어둠 띠", 0, H * 0.55, W, H * 0.45, "rgba(0,0,0,0.6)"),
  text("title", "제목", W * 0.05, H * 0.6, W * 0.9, H * 0.3, "제목", Math.min(W, H) * 0.09, { fontWeight: "bold", fill: "#FFFFFF" }),
  logo(W * 0.78, H * 0.05, W * 0.17, H * 0.12),
];
const thumbColor: Builder = (W, H, c) => [
  rect("배경", 0, 0, W, H, c.primary),
  image(W * 0.52, 0, W * 0.48, H),
  text("subtitle", "작은 제목", W * 0.05, H * 0.12, W * 0.44, H * 0.1, "안전보건 소식", Math.min(W, H) * 0.05, { fill: "#FDE68A", fontWeight: "bold" }),
  text("title", "제목", W * 0.05, H * 0.24, W * 0.44, H * 0.5, "제목", Math.min(W, H) * 0.085, { fontWeight: "bold", fill: "#FFFFFF" }),
  logo(W * 0.05, H * 0.8, W * 0.2, H * 0.12),
];

/* ---------------- 목록 ---------------- */

export interface BuiltinTemplate {
  key: string;
  kind: TemplateKind;
  name: string;
  description: string;
  /** 대표 크기(미리보기) */
  width: number;
  height: number;
  build: (W: number, H: number, c: TemplateColors, role?: string) => { background: string; layers: EditorLayer[] };
}

const flat = (b: Builder, bg = "#FFFFFF") => (W: number, H: number, c: TemplateColors) => ({ background: bg, layers: b(W, H, c) });
const card = (b: CardBuilder) => (W: number, H: number, c: TemplateColors, role = "body") => b(W, H, c, role);

export const BUILTIN_TEMPLATES: BuiltinTemplate[] = [
  { key: "poster-classic", kind: "poster", name: "기본형 포스터", description: "상단 제목 띠 · 대표 이미지 · 슬로건 · 안전수칙 상자 · 로고(A4/A3/가로 지원)", width: 1240, height: 1754, build: flat(posterClassic) },
  { key: "poster-alert", kind: "poster", name: "경각심 강조형 포스터", description: "검정 배경 · 노란 경고 테두리 · 강한 대비", width: 1240, height: 1754, build: flat(posterAlert, "#111827") },
  { key: "poster-rules", kind: "poster", name: "안전수칙 안내형 포스터", description: "수칙 목록을 크게 보여 주는 구성", width: 1240, height: 1754, build: flat(posterRules) },
  { key: "poster-minimal", kind: "poster", name: "미니멀형 포스터", description: "큰 이미지와 한 줄 슬로건", width: 1240, height: 1754, build: flat(posterMinimal) },
  { key: "notice-case", kind: "poster", name: "산업재해 사례 안내문", description: "사고 개요·원인·재발방지대책 구성(A4 1장)", width: 1240, height: 1754, build: flat(noticeCase) },
  { key: "notice-rules", kind: "poster", name: "안전수칙 안내문", description: "번호 매긴 안전수칙 게시용(A4 1장)", width: 1240, height: 1754, build: flat(noticeRules) },
  { key: "campaign", kind: "poster", name: "안전 캠페인 홍보물", description: "브랜드 색 배경 · 큰 슬로건", width: 1240, height: 1754, build: flat(campaign) },
  { key: "card-clean", kind: "cardnews", name: "깔끔한 카드뉴스", description: "흰 배경 · 브랜드 색 강조", width: 1080, height: 1350, build: card(cardClean) },
  { key: "card-bold", kind: "cardnews", name: "강조형 카드뉴스", description: "어두운 배경 · 노란 강조색", width: 1080, height: 1350, build: card(cardBold) },
  { key: "card-soft", kind: "cardnews", name: "부드러운 카드뉴스", description: "밝은 파스텔 배경 · 가운데 정렬", width: 1080, height: 1350, build: card(cardSoft) },
  { key: "thumb-image", kind: "thumbnail", name: "이미지형 썸네일", description: "대표 이미지 위에 제목", width: 1200, height: 630, build: flat(thumbImage) },
  { key: "thumb-color", kind: "thumbnail", name: "색상형 썸네일", description: "브랜드 색 배경 + 이미지", width: 1200, height: 630, build: flat(thumbColor) },
];

export function builtinTemplate(key: string) {
  return BUILTIN_TEMPLATES.find((t) => t.key === key);
}

export function buildFromBuiltin(key: string, W: number, H: number, colors: TemplateColors = DEFAULT_COLORS, role?: string): EditorDoc {
  const t = builtinTemplate(key) ?? BUILTIN_TEMPLATES[0];
  const { background, layers } = t.build(W, H, colors, role);
  return { width: W, height: H, background, layers };
}

/* ---------------- 슬롯 채우기·크기 맞춤 ---------------- */

/** 글자가 상자를 넘치지 않도록 글자 크기를 줄인다(한글 글자 폭 ≈ 글자 크기로 근사) */
export function fitFontSize(value: string, width: number, height: number, fontSize: number, lineHeight = 1.3, min = 10): number {
  const innerW = Math.max(10, width - 16);
  const innerH = Math.max(10, height - 12);
  let fs = fontSize;
  for (let i = 0; i < 30 && fs > min; i++) {
    const perLine = Math.max(1, Math.floor(innerW / (fs * 0.92)));
    const lines = value.split("\n").reduce((n, para) => n + Math.max(1, Math.ceil([...para].length / perLine)), 0);
    if (lines * fs * lineHeight <= innerH) break;
    fs = Math.max(min, Math.floor(fs * 0.92));
  }
  return fs;
}

export const rulesText = (rules: string[]) => rules.filter((x) => x.trim()).map((x) => `✔ ${x.trim()}`).join("\n");

const TEXT_SLOTS = ["title", "subtitle", "slogan", "body", "footer", "company", "pageNo", "notice"] as const;

/**
 * 슬롯에 값을 채운다. 원래 템플릿의 글자 크기를 기준으로 넘치지 않게 줄인다.
 * - 로고 슬롯: 원본 로고 파일을 그대로 연결(로고는 AI로 다시 그리지 않음), 로고가 없으면 제거
 * - 안내문 슬롯: notice === null이면 제거
 */
export function fillSlots(doc: EditorDoc, v: SlotValues): EditorDoc {
  const layers: EditorLayer[] = [];
  for (const l of doc.layers) {
    if (!l.slot) {
      layers.push(l);
      continue;
    }
    if (l.slot === "logo" && (l.type === "logo" || l.type === "image")) {
      if (v.logo === null) continue;
      layers.push(v.logo ? { ...l, path: v.logo.path, url: v.logo.url } : l);
      continue;
    }
    if (l.slot === "image" && l.type === "image") {
      layers.push(v.image ? { ...l, path: v.image.path, url: v.image.url } : v.image === null ? { ...l, path: "", url: "" } : l);
      continue;
    }
    if (l.slot === "notice" && v.notice === null) continue;
    if (l.type === "text" || l.type === "bubble") {
      let value: string | undefined;
      if (l.slot === "rules") value = v.rules ? rulesText(v.rules) : undefined;
      else if (l.slot === "causes") value = v.causes ? v.causes.filter((x) => x.trim()).map((x) => `• ${x.trim()}`).join("\n") : undefined;
      else if ((TEXT_SLOTS as readonly string[]).includes(l.slot)) value = v[l.slot as (typeof TEXT_SLOTS)[number]] ?? undefined;
      if (value === undefined) {
        layers.push(l);
        continue;
      }
      // 템플릿 원래 크기(기록이 없으면 현재 크기)를 기준으로 맞춤
      const baseSize = l.type === "text" ? (l.baseFontSize ?? l.fontSize) : l.fontSize;
      const fs = l.type === "text" ? fitFontSize(value, l.width, l.height, baseSize) : l.fontSize;
      layers.push({ ...l, text: value, fontSize: fs, ...(l.type === "text" ? { baseFontSize: baseSize } : {}) } as EditorLayer);
      continue;
    }
    layers.push(l);
  }
  return { ...doc, layers };
}

/** 다른 규격으로 비례 조정(사용자 템플릿을 A4↔A3, 카드 비율 변경 등에 재사용) */
export function scaleDoc(doc: EditorDoc, W: number, H: number): EditorDoc {
  if (doc.width === W && doc.height === H) return doc;
  const sx = W / doc.width;
  const sy = H / doc.height;
  const sf = Math.min(sx, sy);
  return {
    ...doc,
    width: W,
    height: H,
    layers: doc.layers.map((l) => {
      const base = { ...l, x: r(l.x * sx), y: r(l.y * sy), width: r(l.width * sx), height: r(l.height * sy) };
      if (l.type === "text") return { ...base, fontSize: r(l.fontSize * sf), ...(l.baseFontSize ? { baseFontSize: r(l.baseFontSize * sf) } : {}) } as EditorLayer;
      if (l.type === "bubble") return { ...base, fontSize: r(l.fontSize * sf), tailX: r(l.tailX * sx), tailY: r(l.tailY * sy) } as EditorLayer;
      if (l.type === "rect") return { ...base, strokeWidth: r(l.strokeWidth * sf), cornerRadius: r(l.cornerRadius * sf) } as EditorLayer;
      return base as EditorLayer;
    }),
  };
}

/** 새 레이어 ID 부여(템플릿 재사용 시 ID 충돌 방지) */
export function withFreshIds(doc: EditorDoc): EditorDoc {
  return { ...doc, layers: doc.layers.map((l) => ({ ...l, id: layerId(l.type) })) };
}

/** 미리보기·예시용 문구 */
export const SAMPLE_SLOTS: SlotValues = {
  title: "올라갈 때도 내려올 때도 3점 지지",
  subtitle: "믹서트럭 상부 작업 추락 예방",
  slogan: "잠깐의 확인이 생명을 지킵니다",
  body: "하차 중 발판에서 미끄러져 추락하는 사고가 반복되고 있습니다.",
  rules: ["작업 전 발판·손잡이 상태 확인", "3점 지지 유지", "젖은 발판 사용 금지"],
  causes: ["젖은 발판에서 미끄러짐", "한 손에 물건을 들고 이동"],
  footer: "안전보건팀",
  pageNo: "2 / 8",
  notice: "본 콘텐츠는 실제 산업재해 사례를 바탕으로 재구성하였습니다.",
};
