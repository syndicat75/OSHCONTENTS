import "server-only";
import { adminDb } from "./firebase-admin";
import { ApiError } from "./api";
import { loadCharacters, loadMany } from "./webtoon";
import type { Session } from "./auth";
import { cardnewsImagePlan, posterImagePlan, webtoonImagePlan, type PlanImage } from "@/lib/content/publishing";
import { topicContext, type ContentItem, type SourceTopic } from "@/lib/domain/content";
import type { Project } from "@/lib/domain/types";
import type { Character, WebtoonEpisode, WebtoonPanel } from "@/lib/domain/webtoon";

type WithId<T> = T & { id: string };

async function loadDoc<T>(collection: string, id: string, session: Session, label: string): Promise<WithId<T>> {
  if (!id || id.includes("/")) throw new ApiError(400, "INVALID_ID", `${label} ID가 올바르지 않습니다.`);
  const snap = await adminDb().collection(collection).doc(id).get();
  const data = snap.data() as (T & { orgId?: string; deleted?: boolean }) | undefined;
  if (!snap.exists || !data || data.orgId !== session.orgId || data.deleted === true) {
    throw new ApiError(404, "NOT_FOUND", `${label}을(를) 찾을 수 없습니다.`, "삭제되었거나 접근 권한이 없는 항목입니다.");
  }
  return { ...data, id: snap.id };
}

export const loadContent = (s: Session, id: string) => loadDoc<ContentItem>("contents", id, s, "콘텐츠");

/** 콘텐츠에 연결된 원소스 주제(없거나 다른 조직이면 null) */
export async function loadSourceTopic(s: Session, projectId: string): Promise<WithId<SourceTopic> | null> {
  const p = await adminDb().collection("projects").doc(projectId).get();
  const ref = (p.data() as Project | undefined)?.sourceRef;
  if (!ref || ref.kind !== "topic") return null;
  const [t] = await loadMany<SourceTopic>("topics", s.orgId, [ref.id]);
  return t ?? null;
}

export async function topicContextFor(s: Session, projectId: string): Promise<string> {
  const t = await loadSourceTopic(s, projectId);
  return t ? topicContext(t) : "";
}

export function characterLines(chars: Character[]): string {
  return chars.map((c) => `- ${c.name}${c.role ? ` (${c.role})` : ""}: ${c.personality || ""} ${c.appearance ? `/ 외형: ${c.appearance}` : ""}`.trim()).join("\n");
}

export async function loadContentCharacters(s: Session, ids: string[] | undefined) {
  return loadCharacters(s.orgId, (ids ?? []).slice(0, 4));
}

/** 홈페이지 게시자료의 원본(웹툰·포스터·카드뉴스) 요약과 게시 이미지 계획 */
export async function publishingSource(s: Session, kind: string, id: string | null): Promise<{ text: string; plan: PlanImage[]; projectId: string | null }> {
  if (!id || kind === "none") return { text: "", plan: [], projectId: null };
  if (kind === "webtoon") {
    const ep = await loadDoc<WebtoonEpisode>("webtoonEpisodes", id, s, "웹툰");
    const ps = await adminDb().collection("webtoonPanels").where("orgId", "==", s.orgId).where("episodeId", "==", id).get();
    const panels = ps.docs.map((d) => ({ ...(d.data() as WebtoonPanel), id: d.id })).sort((a, b) => a.order - b.order);
    const st = ep.story;
    const text = [
      `[원본 웹툰] ${ep.basics.title} — 주제: ${ep.basics.topic}`,
      st && `[줄거리] ${st.synopsis}\n[교훈] ${st.lesson}\n[안전 포인트] ${st.safetyPoints.join("; ")}`,
      ep.sources?.analysis && `[자료 분석] ${ep.sources.analysis.summary}\n원인: ${ep.sources.analysis.causes.join("; ")}\n대책: ${ep.sources.analysis.preventions.join("; ")}`,
      `[컷 구성]\n${panels.map((p) => `${p.order + 1}. ${p.scene}`).join("\n")}`,
    ]
      .filter(Boolean)
      .join("\n");
    return { text, plan: webtoonImagePlan(ep.editor, panels), projectId: ep.projectId };
  }
  const c = await loadContent(s, id);
  if (c.kind === "poster") {
    const cp = c.copy;
    return {
      text: [`[원본 포스터] ${c.basics.title} — 주제: ${c.basics.topic}`, cp && `제목: ${cp.title}\n부제: ${cp.subtitle}\n슬로건: ${cp.slogan}\n수칙: ${cp.rules.join("; ")}\n본문: ${cp.body}`].filter(Boolean).join("\n"),
      plan: posterImagePlan(cp),
      projectId: c.projectId,
    };
  }
  if (c.kind === "cardnews") {
    return {
      text: [`[원본 카드뉴스] ${c.basics.title} — 주제: ${c.basics.topic}`, ...(c.copy ?? []).map((p, i) => `${i + 1}쪽 ${p.title}: ${p.body} ${p.bullets.join("; ")}`)].join("\n"),
      plan: cardnewsImagePlan(c.copy, c.pages.length || c.copy?.length || 0),
      projectId: c.projectId,
    };
  }
  throw new ApiError(400, "INVALID_SOURCE", "홈페이지 게시자료는 웹툰·포스터·카드뉴스만 원본으로 선택할 수 있습니다.");
}
