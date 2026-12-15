/**
 * 홈페이지 게시자료: 게시 이미지 구성 계획, 게시용 HTML·텍스트 생성(순수 함수 — 서버·브라우저 공용)
 * 외부 홈페이지에 자동 게시하지 않으며, 사용자가 검토 후 직접 게시한다.
 */
import { pageSlices } from "@/lib/webtoon/layout";
import { CARD_ROLES, type CardCopy, type PosterCopy, type PublishingPost } from "@/lib/domain/content";
import { currentImage, type EditorDoc, type WebtoonPanel } from "@/lib/domain/webtoon";
import { labelOf } from "@/lib/domain/constants";

/** 웹툰을 홈페이지에 올릴 때 한 장 높이(px, 800px 너비 기준) */
export const WEBTOON_SLICE_HEIGHT = 1600;

export interface PlanImage {
  label: string;
  /** 대체 텍스트 작성용 설명 */
  description: string;
  kind: "webtoon-slice" | "panel" | "page";
  area?: { y: number; height: number };
  panelId?: string;
  pageIndex?: number;
}

export function webtoonImagePlan(editor: EditorDoc | null | undefined, panels: WebtoonPanel[]): PlanImage[] {
  const byId = new Map(panels.map((p) => [p.id, p]));
  if (editor?.layers?.length) {
    return pageSlices(editor.height, WEBTOON_SLICE_HEIGHT).map((area, i) => {
      const inSlice = editor.layers
        .filter((l) => l.type === "panel" && l.visible && l.y < area.y + area.height && l.y + l.height > area.y)
        .map((l) => (l.type === "panel" ? byId.get(l.panelId) : undefined))
        .filter((p): p is WebtoonPanel => Boolean(p));
      return {
        label: `웹툰 ${i + 1}`,
        description: inSlice.length ? inSlice.map((p) => `${p.order + 1}컷: ${p.scene}${p.dialogue?.length ? ` (대사: ${p.dialogue.map((d) => d.text).join(" / ")})` : ""}`).join("\n") : "제목·안내 영역",
        kind: "webtoon-slice" as const,
        area,
      };
    });
  }
  return panels
    .filter((p) => currentImage(p))
    .map((p) => ({ label: `${p.order + 1}컷`, description: p.scene, kind: "panel" as const, panelId: p.id }));
}

export function posterImagePlan(copy: PosterCopy | null): PlanImage[] {
  return [{ label: "포스터", description: copy ? `${copy.title} — ${copy.slogan}. ${copy.rules.join(", ")}` : "안전보건 포스터", kind: "page", pageIndex: 0 }];
}

export function cardnewsImagePlan(copy: CardCopy[] | null, pageCount: number): PlanImage[] {
  return Array.from({ length: pageCount }, (_, i) => {
    const c = copy?.[i];
    return { label: `카드 ${i + 1}`, description: c ? `${labelOf(CARD_ROLES, c.role)}: ${c.title} — ${c.body}` : `카드뉴스 ${i + 1}쪽`, kind: "page" as const, pageIndex: i };
  });
}

/* ---------------- HTML ---------------- */

export function escapeHtml(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const para = (s: string) =>
  s
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
const ul = (items: string[]) => (items.filter((x) => x.trim()).length ? `<ul>\n${items.filter((x) => x.trim()).map((x) => `  <li>${escapeHtml(x)}</li>`).join("\n")}\n</ul>` : "");
const section = (title: string, body: string) => (body.trim() ? `<section>\n<h2>${escapeHtml(title)}</h2>\n${body}\n</section>` : "");

/** 링크는 http(s)만 허용 */
export function safeUrl(u: string): string {
  try {
    const url = new URL(u);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

/**
 * 게시용 HTML(독립 문서). 모든 값은 이스케이프하며 스크립트를 포함하지 않는다.
 * images[].src는 ZIP 내부 상대 경로(images/...) 또는 미리보기용 blob URL
 */
export function buildPostHtml(post: PublishingPost, opts: { images: { src: string; alt: string }[]; thumbnail?: string; company?: string; homepageUrl?: string; aiNotice?: boolean }): string {
  const laws = post.laws.filter((l) => l.name.trim());
  const body = [
    `<header>\n<h1>${escapeHtml(post.title)}</h1>\n${para(post.intro)}\n</header>`,
    opts.images.length ? `<figure class="content-images">\n${opts.images.map((im) => `  <img src="${escapeHtml(im.src)}" alt="${escapeHtml(im.alt)}" loading="lazy">`).join("\n")}\n</figure>` : "",
    section("제작 배경", para(post.background)),
    section("산업재해 사례 요약", para(post.caseSummary)),
    section("사고 발생 원인", ul(post.causes)),
    section("주요 위험요인", ul(post.hazards)),
    section(
      "관련 법령",
      laws.length
        ? `<ul>\n${laws.map((l) => `  <li><strong>${escapeHtml(l.name)}</strong>${l.article ? ` ${escapeHtml(l.article)}` : ""}${l.note ? ` — ${escapeHtml(l.note)}` : ""}</li>`).join("\n")}\n</ul>\n<p class="note">※ 법령은 국가법령정보센터 원문에서 최신 내용을 확인하시기 바랍니다.</p>`
        : "",
    ),
    section("재해 예방대책", ul(post.preventions)),
    section("핵심 안전수칙", ul(post.rules)),
    post.closing.trim() ? `<section class="closing">\n${para(post.closing)}\n</section>` : "",
    post.hashtags.length ? `<p class="tags">${post.hashtags.map((t) => escapeHtml(t.startsWith("#") ? t : `#${t}`)).join(" ")}</p>` : "",
    opts.aiNotice ? `<p class="note">이 콘텐츠의 이미지와 문안 일부는 AI로 생성되었으며 담당자가 검토하였습니다.</p>` : "",
    opts.company || opts.homepageUrl
      ? `<footer>${escapeHtml(opts.company ?? "")}${opts.homepageUrl && safeUrl(opts.homepageUrl) ? ` · <a href="${escapeHtml(safeUrl(opts.homepageUrl))}">${escapeHtml(safeUrl(opts.homepageUrl))}</a>` : ""}</footer>`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(post.seoTitle || post.title)}</title>
<meta name="description" content="${escapeHtml(post.seoDescription)}">
<meta property="og:title" content="${escapeHtml(post.seoTitle || post.title)}">
<meta property="og:description" content="${escapeHtml(post.seoDescription)}">
${opts.thumbnail ? `<meta property="og:image" content="${escapeHtml(opts.thumbnail)}">\n` : ""}<style>
body{margin:0;font-family:"Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif;line-height:1.75;color:#1f2937;background:#fff}
article{max-width:800px;margin:0 auto;padding:24px 16px}
h1{font-size:1.75rem;line-height:1.35;margin:0 0 12px}
h2{font-size:1.2rem;margin:32px 0 8px;padding-left:10px;border-left:4px solid #1f4e9e}
figure{margin:24px 0}figure img{display:block;width:100%;height:auto;margin:0 0 4px}
ul{padding-left:1.25rem}.note{font-size:.85rem;color:#6b7280}.tags{color:#1f4e9e}
.closing{margin-top:32px;padding:16px;background:#f3f4f6;border-radius:8px}footer{margin-top:40px;font-size:.85rem;color:#6b7280}
</style>
</head>
<body>
<article>
${body}
</article>
</body>
</html>
`;
}

/** 게시판에 붙여 넣기용 일반 텍스트 */
export function postPlainText(post: PublishingPost): string {
  const list = (t: string, xs: string[]) => (xs.filter((x) => x.trim()).length ? `\n[${t}]\n${xs.filter((x) => x.trim()).map((x) => `- ${x}`).join("\n")}\n` : "");
  return [
    post.title,
    "",
    post.intro,
    post.background && `\n[제작 배경]\n${post.background}`,
    post.caseSummary && `\n[산업재해 사례 요약]\n${post.caseSummary}`,
    list("사고 발생 원인", post.causes),
    list("주요 위험요인", post.hazards),
    list(
      "관련 법령(원문 확인 필요)",
      post.laws.filter((l) => l.name.trim()).map((l) => `${l.name} ${l.article}${l.note ? ` — ${l.note}` : ""}`.trim()),
    ),
    list("재해 예방대책", post.preventions),
    list("핵심 안전수칙", post.rules),
    post.closing && `\n${post.closing}`,
    post.hashtags.length ? `\n${post.hashtags.map((t) => (t.startsWith("#") ? t : `#${t}`)).join(" ")}` : "",
  ]
    .filter((x) => typeof x === "string")
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const EMPTY_POST: PublishingPost = {
  title: "",
  thumbnailText: "",
  intro: "",
  background: "",
  caseSummary: "",
  causes: [],
  hazards: [],
  laws: [],
  preventions: [],
  rules: [],
  closing: "",
  hashtags: [],
  altTexts: [],
  seoTitle: "",
  seoDescription: "",
};
