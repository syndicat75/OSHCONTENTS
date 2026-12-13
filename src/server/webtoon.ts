import "server-only";
import { adminDb } from "./firebase-admin";
import { ApiError } from "./api";
import { can } from "@/lib/auth/roles";
import type { Session } from "./auth";
import type { Character, LibraryAsset, WebtoonEpisode, WebtoonPanel } from "@/lib/domain/webtoon";

type WithId<T> = T & { id: string };

/** 수정 권한: AI 생성 권한 + (작성자 본인 또는 전체 수정 권한) — Firestore Rules와 동일 기준 */
export function assertCanEdit(session: Session, ownerId: string) {
  if (!can(session.role, "ai.generate")) {
    throw new ApiError(403, "FORBIDDEN", "AI 생성 권한이 없습니다.", "콘텐츠 제작자 이상 역할이 필요합니다.");
  }
  if (ownerId !== session.uid && !can(session.role, "project.updateAny")) {
    throw new ApiError(403, "FORBIDDEN", "본인이 만든 콘텐츠만 수정할 수 있습니다.", "작성자 또는 콘텐츠 관리자에게 요청하세요.");
  }
}

async function loadDoc<T>(collection: string, id: string, session: Session, label: string): Promise<WithId<T>> {
  if (!id || id.includes("/")) throw new ApiError(400, "INVALID_ID", `${label} ID가 올바르지 않습니다.`);
  const snap = await adminDb().collection(collection).doc(id).get();
  const data = snap.data() as (T & { orgId?: string; deleted?: boolean }) | undefined;
  if (!snap.exists || !data || data.orgId !== session.orgId || data.deleted === true) {
    throw new ApiError(404, "NOT_FOUND", `${label}을(를) 찾을 수 없습니다.`, "삭제되었거나 접근 권한이 없는 항목입니다.");
  }
  return { ...data, id: snap.id };
}

export const loadEpisode = (session: Session, id: string) => loadDoc<WebtoonEpisode>("webtoonEpisodes", id, session, "웹툰");
export const loadPanel = (session: Session, id: string) => loadDoc<WebtoonPanel>("webtoonPanels", id, session, "컷");
export const loadCharacter = (session: Session, id: string) => loadDoc<Character>("characters", id, session, "캐릭터");

/** 같은 조직의 문서만 반환(다른 조직 ID가 섞여 있으면 무시) */
export async function loadMany<T>(collection: string, orgId: string, ids: string[]): Promise<WithId<T>[]> {
  const unique = [...new Set(ids.filter((i) => typeof i === "string" && i && !i.includes("/")))].slice(0, 30);
  if (!unique.length) return [];
  const refs = unique.map((id) => adminDb().collection(collection).doc(id));
  const snaps = await adminDb().getAll(...refs);
  return snaps
    .filter((s) => s.exists && s.data()?.orgId === orgId && s.data()?.deleted !== true)
    .map((s) => ({ ...(s.data() as T), id: s.id }));
}

export const loadCharacters = (orgId: string, ids: string[]) => loadMany<Character>("characters", orgId, ids);
export const loadBackgrounds = (orgId: string, ids: string[]) => loadMany<LibraryAsset>("backgrounds", orgId, ids);

/** 캐릭터 대표 참조 이미지 경로(정면 → 전신 → 측면 → 표정 순) */
export function characterReferencePath(c: Character): string | null {
  const img = c.images?.front ?? c.images?.full ?? c.images?.side ?? c.images?.expression ?? null;
  return img?.path ?? null;
}
