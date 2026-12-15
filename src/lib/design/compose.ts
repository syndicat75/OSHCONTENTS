/**
 * 콘텐츠 문구·이미지·브랜드를 템플릿에 채워 디자인 페이지를 만든다(순수 함수).
 */
import { buildFromBuiltin, builtinTemplate, DEFAULT_COLORS, fillSlots, scaleDoc, withFreshIds, type FileRef, type SlotValues, type TemplateColors } from "./templates";
import { layerId } from "@/lib/webtoon/layout";
import type { BrandProfile } from "@/lib/domain/types";
import type { EditorDoc } from "@/lib/domain/webtoon";
import { CARD_SIZES, paperPx, type CardCopy, type CardnewsBasics, type DesignPage, type DesignTemplate, type PosterBasics, type PosterCopy, type PublishingPost, type TemplateKind } from "@/lib/domain/content";

export const REAL_CASE_NOTICE = "본 콘텐츠는 실제 산업재해 사례를 바탕으로 재구성하였으며, 인물·장소·회사명 등은 각색되었습니다.";

export function brandColors(brand?: Pick<BrandProfile, "primaryColor" | "secondaryColor"> | null): TemplateColors {
  return { primary: brand?.primaryColor || DEFAULT_COLORS.primary, secondary: brand?.secondaryColor || DEFAULT_COLORS.secondary };
}

export function brandSlots(brand?: BrandProfile | null): Pick<SlotValues, "logo" | "footer" | "company"> {
  return {
    logo: brand?.logo ? { path: brand.logo.path, url: brand.logo.url } : null,
    footer: brand ? [brand.companyName, brand.footerText].filter(Boolean).join(" · ") : "",
    company: brand?.companyName ?? "",
  };
}

const TEMPLATE_FALLBACK: Partial<Record<TemplateKind, string>> = { cardnews: "card-clean", thumbnail: "thumb-image", education: "edu-clean", tbm: "tbm-standard", ebook: "ebook-classic" };

/** 템플릿 키(내장 또는 tpl:ID)로 빈 디자인 문서를 만든다 */
export function templateDoc(key: string, kind: TemplateKind, W: number, H: number, colors: TemplateColors, userTemplates: DesignTemplate[], role?: string): EditorDoc {
  if (key.startsWith("tpl:")) {
    const t = userTemplates.find((x) => x.id === key.slice(4) && x.kind === kind);
    if (t) return scaleDoc(withFreshIds(t.doc), W, H);
  }
  const fallback = TEMPLATE_FALLBACK[kind] ?? "poster-classic";
  const builtin = !key || key.startsWith("tpl:") || builtinTemplate(key)?.kind !== kind ? fallback : key;
  return buildFromBuiltin(builtin, W, H, colors, role);
}

export function posterSlots(copy: PosterCopy | null, basics: PosterBasics, brand: BrandProfile | null, image?: FileRef | null): SlotValues {
  return {
    ...(copy ? { title: copy.title, subtitle: copy.subtitle, slogan: copy.slogan, rules: copy.rules, causes: copy.causes ?? [], body: copy.body } : { title: basics.title }),
    ...brandSlots(brand),
    notice: basics.basedOnRealAccident ? REAL_CASE_NOTICE : null,
    ...(image !== undefined ? { image } : {}),
  };
}

export function composePoster(input: { basics: PosterBasics; copy: PosterCopy | null; brand: BrandProfile | null; image: FileRef | null; templates: DesignTemplate[] }): DesignPage {
  const { width, height } = paperPx(input.basics);
  const doc = templateDoc(input.basics.templateKey, "poster", width, height, brandColors(input.brand), input.templates);
  return { id: "main", role: "poster", doc: fillSlots(doc, posterSlots(input.copy, input.basics, input.brand, input.image)) };
}

export function cardSize(b: Pick<CardnewsBasics, "size">) {
  const s = CARD_SIZES.find((x) => x.value === b.size) ?? CARD_SIZES[1];
  return { width: s.width, height: s.height };
}

export function cardSlots(copy: CardCopy | undefined, index: number, total: number, basics: CardnewsBasics, brand: BrandProfile | null, image?: FileRef | null): SlotValues {
  return {
    title: copy?.title ?? (index === 0 ? basics.title : ""),
    body: copy?.body ?? "",
    rules: copy?.bullets ?? [],
    pageNo: `${index + 1} / ${total}`,
    ...brandSlots(brand),
    notice: basics.basedOnRealAccident ? REAL_CASE_NOTICE : null,
    ...(index === 0 ? { subtitle: brand?.companyName ? `${brand.companyName} 안전보건 카드뉴스` : "안전보건 카드뉴스" } : {}),
    ...(image !== undefined ? { image } : {}),
  };
}

/** 카드뉴스 전체 페이지 구성(기존 페이지가 있으면 페이지 ID·이미지를 유지) */
export function composeCardPages(input: { basics: CardnewsBasics; copy: CardCopy[]; brand: BrandProfile | null; templates: DesignTemplate[]; previous?: DesignPage[]; images?: Record<number, FileRef | null> }): DesignPage[] {
  const { width, height } = cardSize(input.basics);
  const colors = brandColors(input.brand);
  const total = input.copy.length;
  return input.copy.map((c, i) => {
    const role = i === 0 || c.role === "cover" ? "cover" : c.role === "closing" ? "closing" : "body";
    const doc = templateDoc(input.basics.templateKey, "cardnews", width, height, colors, input.templates, role);
    const prev = input.previous?.[i];
    const prevImage = prev?.doc.layers.find((l) => l.slot === "image" && l.type === "image");
    const keepImage = prevImage && prevImage.type === "image" && prevImage.path ? { path: prevImage.path, url: prevImage.url } : null;
    return { id: prev?.id ?? `card_${layerId("p")}`, role: c.role, doc: fillSlots(doc, cardSlots(c, i, total, input.basics, input.brand, input.images?.[i] ?? keepImage)) };
  });
}

export function composeThumbnail(input: { templateKey: string; width: number; height: number; label: string; post: PublishingPost | null; title: string; brand: BrandProfile | null; image: FileRef | null; templates: DesignTemplate[] }): DesignPage {
  const doc = templateDoc(input.templateKey, "thumbnail", input.width, input.height, brandColors(input.brand), input.templates);
  return {
    id: `thumb_${layerId("t")}`,
    role: "thumbnail",
    label: input.label,
    doc: fillSlots(doc, { title: input.post?.thumbnailText || input.post?.title || input.title, subtitle: input.brand?.companyName ? `${input.brand.companyName} 안전보건` : "안전보건 소식", ...brandSlots(input.brand), image: input.image }),
  };
}

/** 문서에서 슬롯 이미지 경로 */
export function slotImage(doc: EditorDoc | undefined): FileRef | null {
  const l = doc?.layers.find((x) => x.slot === "image" && x.type === "image");
  return l && l.type === "image" && l.path ? { path: l.path, url: l.url } : null;
}

/** 편집기 문서의 텍스트 슬롯 현재 값(AI 편집 패널의 기준 문구) */
export function readTextSlots(doc: EditorDoc): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of doc.layers) if (l.slot && (l.type === "text" || l.type === "bubble") && !(l.slot in out)) out[l.slot] = l.text;
  return out;
}

export function splitBullets(text: string | undefined): string[] {
  return (text ?? "")
    .split("\n")
    .map((x) => x.replace(/^\s*(✔|•|-|\d+\.)\s*/, "").trim())
    .filter(Boolean);
}
