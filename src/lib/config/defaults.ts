import type { AppSettings } from "@/lib/domain/types";

export const DEFAULT_ORG_ID = "default";

/**
 * 앱 기본 설정값.
 * - 모델명은 소스코드에 고정하지 않는다: 환경변수(OPENAI_TEXT_MODEL, OPENAI_IMAGE_MODEL) → 관리자 설정 순으로 결정.
 * - 요금 단가는 "예시값"이다. 운영 전 최고관리자가 OpenAI 공식 요금표를 확인하여 입력해야 하며,
 *   확인 전까지 화면에 '단가 미검증' 경고가 표시된다.
 */
export const DEFAULT_SETTINGS: AppSettings = {
  serviceNameEn: "SAFETY CONTENT STUDIO",
  serviceNameKo: "AI 안전보건 콘텐츠 통합 제작소",
  logo: null,
  defaultRoleForNewUsers: "viewer",
  ai: {
    textModel: "",
    imageModel: "",
    apiMode: "",
    chatJsonMode: "",
    defaultImageQuality: "medium",
    defaultImageSize: "1024x1024",
  },
  cost: {
    monthlyLimitUsd: 50,
    warnRatio: 0.8,
    blockOnExceed: true,
    pricingVerified: false,
    pricingNote: "기본 단가는 예시값입니다. OpenAI 공식 요금표를 확인한 후 실제 단가로 수정하세요.",
    pricing: {
      textInputPerMTok: 0.25,
      textOutputPerMTok: 2,
      image: {
        low: { "1024x1024": 0.011, "1024x1536": 0.016, "1536x1024": 0.016 },
        medium: { "1024x1024": 0.042, "1024x1536": 0.063, "1536x1024": 0.063 },
        high: { "1024x1024": 0.167, "1024x1536": 0.25, "1536x1024": 0.25 },
      },
    },
  },
};

/** 업로드 정책 (클라이언트 사전 검증 + Storage Rules에서 동일 기준 강제) */
export const UPLOAD_POLICY = {
  image: {
    maxBytes: 10 * 1024 * 1024,
    mimeTypes: ["image/png", "image/jpeg", "image/webp", "image/svg+xml"],
    extensions: ["png", "jpg", "jpeg", "webp", "svg"],
  },
  document: {
    maxBytes: 30 * 1024 * 1024,
    mimeTypes: [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "text/plain",
    ],
    extensions: ["pdf", "docx", "pptx", "txt"],
  },
} as const;

export function deepMergeSettings(base: AppSettings, patch: Partial<AppSettings> | undefined | null): AppSettings {
  if (!patch) return base;
  return {
    ...base,
    ...patch,
    ai: { ...base.ai, ...(patch.ai ?? {}) },
    cost: {
      ...base.cost,
      ...(patch.cost ?? {}),
      pricing: {
        ...base.cost.pricing,
        ...(patch.cost?.pricing ?? {}),
        image: {
          low: { ...base.cost.pricing.image.low, ...(patch.cost?.pricing?.image?.low ?? {}) },
          medium: { ...base.cost.pricing.image.medium, ...(patch.cost?.pricing?.image?.medium ?? {}) },
          high: { ...base.cost.pricing.image.high, ...(patch.cost?.pricing?.image?.high ?? {}) },
        },
      },
    },
  };
}
