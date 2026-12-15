import { z } from "zod";

/* 3단계 AI 구조화 출력 스키마 (OpenAI strict JSON Schema + 서버 측 zod 재검증) */

const str = { type: "string" } as const;
const strArr = { type: "array", items: str } as const;
const obj = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties }) as const;

/* 포스터 */
export const POSTER_COPY_JSON_SCHEMA = obj({ title: str, subtitle: str, slogan: str, rules: strArr, causes: strArr, body: str, imagePrompt: str });
export const PosterCopySchema = z.object({
  title: z.string().max(80),
  subtitle: z.string().max(150),
  slogan: z.string().max(120),
  rules: z.array(z.string().max(120)).max(8),
  causes: z.array(z.string().max(200)).max(6),
  body: z.string().max(1200),
  imagePrompt: z.string().max(2000),
});

/* 카드뉴스 */
const CARD_PAGE = obj({ role: str, title: str, body: str, bullets: strArr, imagePrompt: str });
export const CARDNEWS_COPY_JSON_SCHEMA = obj({ pages: { type: "array", items: CARD_PAGE } });
export const CARD_PAGE_JSON_SCHEMA = obj({ page: CARD_PAGE });
const CardPageSchema = z.object({
  role: z.string().max(30),
  title: z.string().max(80),
  body: z.string().max(600),
  bullets: z.array(z.string().max(120)).max(6),
  imagePrompt: z.string().max(2000),
});
export const CardnewsCopySchema = z.object({ pages: z.array(CardPageSchema).min(1).max(20) });
export const CardPageOutputSchema = z.object({ page: CardPageSchema });

/* 홈페이지 게시글 */
export const PUBLISHING_POST_JSON_SCHEMA = obj({
  title: str,
  thumbnailText: str,
  intro: str,
  background: str,
  caseSummary: str,
  causes: strArr,
  hazards: strArr,
  laws: { type: "array", items: obj({ name: str, article: str, note: str }) },
  preventions: strArr,
  rules: strArr,
  closing: str,
  hashtags: strArr,
  altTexts: strArr,
  seoTitle: str,
  seoDescription: str,
});
const items = (n: number, max = 300) => z.array(z.string().max(max)).max(n);
export const PublishingPostSchema = z.object({
  title: z.string().max(120),
  thumbnailText: z.string().max(60),
  intro: z.string().max(2000),
  background: z.string().max(2000),
  caseSummary: z.string().max(2000),
  causes: items(12),
  hazards: items(12),
  laws: z.array(z.object({ name: z.string().max(100), article: z.string().max(100), note: z.string().max(300) })).max(10),
  preventions: items(12),
  rules: items(12),
  closing: z.string().max(1000),
  hashtags: items(15, 40),
  altTexts: items(40, 300),
  seoTitle: z.string().max(120),
  seoDescription: z.string().max(300),
});
