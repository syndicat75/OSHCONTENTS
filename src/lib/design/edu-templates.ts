/**
 * 5단계 내장 템플릿: 안전보건교육 슬라이드(16:9), TBM A4 양식, 전자책 표지.
 * 'body' 슬롯 = 본문 영역. 자동 구성 시 이 영역 안에 표·비교 상자 등을 배치한다.
 */
import { image, logo, rect, text } from "./layers";
import type { EditorLayer } from "@/lib/domain/webtoon";
import type { BuiltinTemplate, TemplateColors } from "./templates";

type RoleBuilder = (W: number, H: number, c: TemplateColors, role: string) => { background: string; layers: EditorLayer[] };

/** 표지를 제외한 모든 슬라이드: 하단 중앙 회사 로고 + 쪽 번호 + 하단 문구 */
function slideFooter(W: number, H: number, fg = "#6B7280"): EditorLayer[] {
  return [
    rect("하단 구분선", W * 0.05, H * 0.885, W * 0.9, 2, "#E5E7EB"),
    logo(W * 0.43, H * 0.9, W * 0.14, H * 0.08),
    text("footer", "하단 문구", W * 0.05, H * 0.905, W * 0.33, H * 0.06, "", W * 0.0115, { fill: fg }),
    text("pageNo", "쪽 번호", W * 0.82, H * 0.905, W * 0.13, H * 0.06, "1", W * 0.013, { fill: fg, align: "right" }),
  ];
}

const bodySlot = (W: number, H: number, top = 0.19) => text("body", "본문 영역", W * 0.05, H * top, W * 0.9, H * (0.87 - top), "본문", W * 0.02);

const eduClean: RoleBuilder = (W, H, c, role) => {
  if (role === "cover")
    return {
      background: c.primary,
      layers: [
        rect("강조 막대", W * 0.06, H * 0.3, W * 0.08, 10, c.secondary),
        text("subtitle", "교육 구분", W * 0.06, H * 0.17, W * 0.86, H * 0.09, "근로자 정기교육", W * 0.021, { fill: "#DBEAFE" }),
        text("title", "교육명", W * 0.06, H * 0.34, W * 0.88, H * 0.3, "교육명", W * 0.045, { fontWeight: "bold", fill: "#FFFFFF" }),
        text("body", "대상·시간", W * 0.06, H * 0.66, W * 0.88, H * 0.1, "", W * 0.017, { fill: "#E0E7FF" }),
        text("company", "회사명", W * 0.06, H * 0.82, W * 0.6, H * 0.08, "", W * 0.018, { fill: "#FFFFFF", fontWeight: "bold" }),
      ],
    };
  return {
    background: "#FFFFFF",
    layers: [
      rect("제목 띠", 0, 0, W, H * 0.15, c.primary),
      text("title", "슬라이드 제목", W * 0.04, H * 0.025, W * 0.82, H * 0.1, "제목", W * 0.029, { fontWeight: "bold", fill: "#FFFFFF" }),
      bodySlot(W, H),
      ...slideFooter(W, H),
    ],
  };
};

const eduBand: RoleBuilder = (W, H, c, role) => {
  if (role === "cover")
    return {
      background: "#FFFFFF",
      layers: [
        rect("색 블록", 0, 0, W * 0.36, H, c.primary),
        text("subtitle", "교육 구분", W * 0.04, H * 0.12, W * 0.29, H * 0.2, "근로자 정기교육", W * 0.02, { fill: "#FFFFFF", fontWeight: "bold" }),
        text("company", "회사명", W * 0.04, H * 0.82, W * 0.29, H * 0.1, "", W * 0.016, { fill: "#E0E7FF" }),
        text("title", "교육명", W * 0.41, H * 0.3, W * 0.54, H * 0.32, "교육명", W * 0.042, { fontWeight: "bold", fill: c.primary }),
        rect("강조 막대", W * 0.41, H * 0.64, W * 0.1, 8, c.secondary),
        text("body", "대상·시간", W * 0.41, H * 0.67, W * 0.54, H * 0.12, "", W * 0.016, { fill: "#374151" }),
      ],
    };
  return {
    background: "#FFFFFF",
    layers: [
      rect("왼쪽 띠", 0, 0, W * 0.015, H, c.primary),
      text("title", "슬라이드 제목", W * 0.05, H * 0.035, W * 0.8, H * 0.1, "제목", W * 0.029, { fontWeight: "bold", fill: c.primary }),
      rect("제목 밑줄", W * 0.05, H * 0.145, W * 0.12, 6, c.secondary),
      bodySlot(W, H),
      ...slideFooter(W, H),
    ],
  };
};

const eduDark: RoleBuilder = (W, H, c, role) => {
  const accent = c.secondary;
  if (role === "cover")
    return {
      background: "#111827",
      layers: [
        rect("경고 띠", 0, H * 0.9, W, H * 0.1, accent),
        text("subtitle", "교육 구분", W * 0.06, H * 0.16, W * 0.86, H * 0.09, "근로자 정기교육", W * 0.021, { fill: accent, fontWeight: "bold" }),
        text("title", "교육명", W * 0.06, H * 0.3, W * 0.88, H * 0.32, "교육명", W * 0.047, { fontWeight: "bold", fill: "#FFFFFF" }),
        text("body", "대상·시간", W * 0.06, H * 0.64, W * 0.88, H * 0.1, "", W * 0.017, { fill: "#D1D5DB" }),
        text("company", "회사명", W * 0.06, H * 0.76, W * 0.6, H * 0.1, "", W * 0.018, { fill: "#FFFFFF" }),
      ],
    };
  return {
    background: "#FFFFFF",
    layers: [
      rect("제목 띠", 0, 0, W, H * 0.15, "#111827"),
      rect("강조선", 0, H * 0.15, W, 6, accent),
      text("title", "슬라이드 제목", W * 0.04, H * 0.025, W * 0.82, H * 0.1, "제목", W * 0.029, { fontWeight: "bold", fill: "#FFFFFF" }),
      bodySlot(W, H),
      ...slideFooter(W, H),
    ],
  };
};

/* ---------------- TBM A4 ---------------- */

const tbmStandard: RoleBuilder = (W, H, c) => ({
  background: "#FFFFFF",
  layers: [
    rect("머리 띠", 0, 0, W, H * 0.075, c.primary),
    text("title", "TBM 제목", W * 0.05, H * 0.012, W * 0.7, H * 0.05, "TBM(작업 전 안전점검 회의)", W * 0.032, { fontWeight: "bold", fill: "#FFFFFF" }),
    text("subtitle", "소요시간", W * 0.72, H * 0.015, W * 0.23, H * 0.045, "5분", W * 0.02, { fill: "#DBEAFE", align: "right" }),
    text("body", "본문 영역", W * 0.05, H * 0.09, W * 0.9, H * 0.84, "본문", W * 0.015),
    logo(W * 0.42, H * 0.945, W * 0.16, H * 0.04),
    text("footer", "하단 문구", W * 0.05, H * 0.95, W * 0.35, H * 0.03, "", W * 0.011, { fill: "#6B7280" }),
  ],
});

const tbmLine: RoleBuilder = (W, H, c) => ({
  background: "#FFFFFF",
  layers: [
    text("title", "TBM 제목", W * 0.05, H * 0.02, W * 0.66, H * 0.05, "TBM(작업 전 안전점검 회의)", W * 0.032, { fontWeight: "bold", fill: c.primary }),
    text("subtitle", "소요시간", W * 0.72, H * 0.025, W * 0.23, H * 0.04, "5분", W * 0.02, { fill: "#374151", align: "right" }),
    rect("제목 밑줄", W * 0.05, H * 0.072, W * 0.9, 5, c.secondary),
    text("body", "본문 영역", W * 0.05, H * 0.09, W * 0.9, H * 0.84, "본문", W * 0.015),
    logo(W * 0.42, H * 0.945, W * 0.16, H * 0.04),
    text("footer", "하단 문구", W * 0.05, H * 0.95, W * 0.35, H * 0.03, "", W * 0.011, { fill: "#6B7280" }),
  ],
});

/* ---------------- 전자책 표지 ---------------- */

const ebookClassic: RoleBuilder = (W, H, c) => ({
  background: "#FFFFFF",
  layers: [
    image(0, 0, W, H * 0.58, "표지 이미지"),
    rect("제목 띠", 0, H * 0.58, W, H * 0.42, c.primary),
    text("title", "책 제목", W * 0.08, H * 0.61, W * 0.84, H * 0.16, "책 제목", W * 0.075, { fontWeight: "bold", fill: "#FFFFFF" }),
    text("subtitle", "부제목", W * 0.08, H * 0.77, W * 0.84, H * 0.07, "", W * 0.035, { fill: "#DBEAFE" }),
    text("body", "저자", W * 0.08, H * 0.85, W * 0.6, H * 0.05, "", W * 0.03, { fill: "#FFFFFF" }),
    text("company", "발행기관", W * 0.08, H * 0.91, W * 0.55, H * 0.05, "", W * 0.028, { fill: "#E0E7FF" }),
    logo(W * 0.68, H * 0.9, W * 0.24, H * 0.07),
  ],
});

const ebookType: RoleBuilder = (W, H, c) => ({
  background: c.primary,
  layers: [
    rect("강조 막대", W * 0.08, H * 0.16, W * 0.18, 10, c.secondary),
    text("subtitle", "부제목", W * 0.08, H * 0.19, W * 0.84, H * 0.08, "", W * 0.038, { fill: "#DBEAFE" }),
    text("title", "책 제목", W * 0.08, H * 0.28, W * 0.84, H * 0.26, "책 제목", W * 0.09, { fontWeight: "bold", fill: "#FFFFFF" }),
    image(W * 0.08, H * 0.56, W * 0.84, H * 0.24, "표지 이미지"),
    text("body", "저자", W * 0.08, H * 0.83, W * 0.84, H * 0.05, "", W * 0.032, { fill: "#FFFFFF" }),
    text("company", "발행기관", W * 0.08, H * 0.89, W * 0.5, H * 0.05, "", W * 0.028, { fill: "#E0E7FF" }),
    logo(W * 0.66, H * 0.88, W * 0.26, H * 0.07),
  ],
});

const role = (b: RoleBuilder) => (W: number, H: number, c: TemplateColors, r = "body") => b(W, H, c, r);

export const EDU_BUILTINS: BuiltinTemplate[] = [
  { key: "edu-clean", kind: "education", name: "교육 PPT · 클린", description: "흰 배경 · 브랜드 색 제목 띠 · 하단 중앙 로고(표지 제외)", width: 1600, height: 900, build: role(eduClean) },
  { key: "edu-band", kind: "education", name: "교육 PPT · 밴드", description: "왼쪽 브랜드 색 띠 · 강조 밑줄", width: 1600, height: 900, build: role(eduBand) },
  { key: "edu-dark", kind: "education", name: "교육 PPT · 다크 표지", description: "어두운 표지 · 경고색 강조선", width: 1600, height: 900, build: role(eduDark) },
  { key: "tbm-standard", kind: "tbm", name: "TBM A4 · 기본형", description: "브랜드 색 머리 띠 · 항목 상자 · 참여자 서명란", width: 1240, height: 1754, build: role(tbmStandard) },
  { key: "tbm-line", kind: "tbm", name: "TBM A4 · 라인형", description: "흰 배경 · 강조 밑줄 · 인쇄 잉크 절약", width: 1240, height: 1754, build: role(tbmLine) },
  { key: "ebook-classic", kind: "ebook", name: "전자책 표지 · 이미지형", description: "상단 대표 이미지 · 하단 제목 띠", width: 874, height: 1240, build: role(ebookClassic) },
  { key: "ebook-type", kind: "ebook", name: "전자책 표지 · 타이포형", description: "브랜드 색 배경 · 큰 제목", width: 874, height: 1240, build: role(ebookType) },
];
