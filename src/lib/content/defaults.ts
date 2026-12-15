/* 콘텐츠 유형별 기본 설정값(클라이언트·서버 공용, 순수 모듈) */
import { rolesForCount, type CardnewsBasics, type ContentKind, type PosterBasics, type PublishingBasics } from "@/lib/domain/content";
import type { EbookBasics, EducationBasics, QuizBasics, TbmBasics } from "@/lib/domain/education";

export const DEFAULT_POSTER_BASICS: PosterBasics = {
  title: "",
  topic: "",
  posterType: "prevention",
  design: "illustration",
  paper: "A4",
  orientation: "portrait",
  customMm: { w: 210, h: 297 },
  brandId: null,
  characterIds: [],
  industry: "",
  accidentType: "",
  message: "",
  templateKey: "poster-classic",
  basedOnRealAccident: false,
};

export const DEFAULT_CARDNEWS_BASICS: CardnewsBasics = {
  title: "",
  topic: "",
  pageCount: 8,
  roles: rolesForCount(8),
  size: "portrait",
  design: "illustration",
  brandId: null,
  characterIds: [],
  industry: "",
  accidentType: "",
  message: "",
  templateKey: "card-clean",
  basedOnRealAccident: false,
};

export const DEFAULT_PUBLISHING_BASICS: PublishingBasics = {
  title: "",
  sourceKind: "none",
  sourceId: null,
  brandId: null,
  homepageUrl: "",
  board: "",
};

export const DEFAULT_EDUCATION_BASICS: EducationBasics = {
  title: "",
  eduType: "worker-regular",
  customType: "",
  audience: "생산직 근로자",
  durationMin: 30,
  purpose: "",
  industry: "",
  accidentType: "",
  difficulty: "intermediate",
  method: "mixed",
  slideCount: 14,
  lawsNote: "",
  topic: "",
  excluded: "",
  references: "",
  referenceNames: [],
  caseIds: [],
  templateKey: "edu-clean",
  design: "illustration",
  brandId: null,
};

export const DEFAULT_TBM_BASICS: TbmBasics = {
  title: "",
  workName: "",
  workContent: "",
  durationMin: 5,
  date: "",
  location: "",
  team: "",
  leader: "",
  industry: "",
  accidentType: "",
  equipment: "",
  hazardsHint: "",
  participantRows: 12,
  templateKey: "tbm-standard",
  brandId: null,
  educationId: null,
};

export const DEFAULT_QUIZ_BASICS: QuizBasics = {
  title: "",
  topic: "",
  audience: "근로자",
  industry: "",
  accidentType: "",
  difficulty: "intermediate",
  mcqCount: 5,
  oxCount: 5,
  educationId: null,
  brandId: null,
};

export const DEFAULT_EBOOK_BASICS: EbookBasics = {
  title: "",
  subtitle: "",
  author: "",
  publisher: "",
  mode: "image",
  trim: "A5",
  header: "",
  footer: "",
  pageNumbers: true,
  showLogo: true,
  publishedAt: new Date().toISOString().slice(0, 10),
  edition: "초판 1쇄",
  copyright: "이 책의 내용은 사내 안전보건 교육 목적으로만 사용할 수 있습니다.",
  brandId: null,
  coverTemplate: "ebook-classic",
};

export type BasicsOf<K extends ContentKind> = K extends "poster"
  ? PosterBasics
  : K extends "cardnews"
    ? CardnewsBasics
    : K extends "publishing"
      ? PublishingBasics
      : K extends "education"
        ? EducationBasics
        : K extends "tbm"
          ? TbmBasics
          : K extends "quiz"
            ? QuizBasics
            : EbookBasics;
