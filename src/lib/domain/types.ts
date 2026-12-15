import type { Role } from "@/lib/auth/roles";
import type { ContentType, ProjectStatus } from "./constants";

/** Firestore Timestamp 호환 타입 (클라이언트/서버 SDK 공통) */
export type TimestampLike = { toDate: () => Date; seconds: number } | Date | null;

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string | null;
  orgId: string;
  role: Role;
  disabled?: boolean;
  createdAt?: TimestampLike;
  lastLoginAt?: TimestampLike;
}

export interface Organization {
  id: string;
  name: string;
  createdAt?: TimestampLike;
}

export interface Project {
  id: string;
  orgId: string;
  name: string;
  title: string;
  contentType: ContentType;
  topic: string;
  industry: string;
  accidentType: string;
  description: string;
  status: ProjectStatus;
  tags: string[];
  favorite: boolean;
  brandId: string | null;
  ownerId: string;
  ownerName: string;
  assigneeName: string;
  reviewerName: string;
  approverName: string;
  dueDate: TimestampLike;
  publishedAt: TimestampLike;
  publishedUrl: string;
  reviewNote: string;
  /** 원소스 멀티유즈: 원본 주제(재해사례는 4단계) 연결. version = 연결·변경 확인 당시 원본 버전 */
  sourceRef: { kind: "accidentCase" | "topic"; id: string; title?: string; version?: number } | null;
  versionCount: number;
  deleted: boolean;
  deletedAt: TimestampLike;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  updatedBy: string;
}

export type ProjectInput = Pick<
  Project,
  | "name"
  | "title"
  | "contentType"
  | "topic"
  | "industry"
  | "accidentType"
  | "description"
  | "status"
  | "tags"
  | "brandId"
  | "assigneeName"
  | "reviewerName"
  | "approverName"
  | "publishedUrl"
> & { dueDate: Date | null; publishedAt: Date | null };

export interface ProjectVersion {
  id: string;
  orgId: string;
  projectId: string;
  versionNo: number;
  note: string;
  snapshot: Record<string, unknown>;
  createdBy: string;
  createdByName: string;
  createdAt: TimestampLike;
}

export interface BrandProfile {
  id: string;
  orgId: string;
  companyName: string;
  logo: StoredFile | null;
  officialCharacterId: string | null;
  primaryColor: string;
  secondaryColor: string;
  defaultFont: string;
  slogan: string;
  footerText: string;
  copyright: string;
  homepageUrl: string;
  defaultTemplateId: string | null;
  isDefault: boolean;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
}

/** Storage에 저장된 파일 메타데이터 (Firestore에는 이 메타데이터와 경로만 저장) */
export interface StoredFile {
  path: string;
  url: string;
  contentType: string;
  size: number;
  name: string;
}

export interface AiPricing {
  /** 텍스트: 입력 100만 토큰당 USD */
  textInputPerMTok: number;
  /** 텍스트: 출력 100만 토큰당 USD */
  textOutputPerMTok: number;
  /** 이미지: 품질/해상도별 1장당 USD */
  image: Record<"low" | "medium" | "high", Record<"1024x1024" | "1024x1536" | "1536x1024", number>>;
}

/** responses: OpenAI Responses API(/responses) · chat: Chat Completions(/chat/completions, OpenAI 호환 서비스 다수 지원) */
export type AiApiMode = "responses" | "chat";
/** json_schema: response_format json_schema(strict) · json_object: JSON 모드 + 지시문에 스키마 · prompt: 지시문에만 스키마(응답 형식 미지정) */
export type ChatJsonMode = "json_schema" | "json_object" | "prompt";

export interface AppSettings {
  serviceNameEn: string;
  serviceNameKo: string;
  logo: StoredFile | null;
  defaultRoleForNewUsers: "viewer";
  ai: {
    textModel: string;
    imageModel: string;
    /** 텍스트 API 형식. ""이면 환경변수 OPENAI_API_MODE(기본 responses) */
    apiMode: "" | AiApiMode;
    /** Chat Completions 방식의 구조화(JSON) 출력 방법. ""이면 환경변수 OPENAI_CHAT_JSON_MODE(기본 json_schema) */
    chatJsonMode: "" | ChatJsonMode;
    defaultImageQuality: "low" | "medium" | "high";
    defaultImageSize: "1024x1024" | "1024x1536" | "1536x1024";
  };
  cost: {
    monthlyLimitUsd: number;
    warnRatio: number;
    blockOnExceed: boolean;
    pricing: AiPricing;
    /** 관리자가 공식 요금표를 확인하고 단가를 입력·확인했는지 여부 */
    pricingVerified: boolean;
    pricingNote: string;
  };
  updatedAt?: TimestampLike;
  updatedBy?: string;
}
