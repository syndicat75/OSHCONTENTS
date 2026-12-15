"use client";

import * as React from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { z } from "zod";
import { firebase } from "@/lib/firebase/client";
import type { UserProfile } from "@/lib/domain/types";
import type { Character, LibraryAsset, PromptItem } from "@/lib/domain/webtoon";

/* =====================================================================
 * 2단계 자산 라이브러리 데이터 계층: characters / backgrounds / imageAssets / prompts
 * 권한은 firestore.rules에서 강제(소유자·관리자 수정, 공식 캐릭터는 관리자)
 * ===================================================================== */

export type LibraryCollection = "backgrounds" | "imageAssets";

interface ListState<T> {
  data: T[];
  loading: boolean;
  error: unknown;
}

function byUpdatedDesc(a: { updatedAt?: unknown }, b: { updatedAt?: unknown }) {
  const t = (v: unknown) => (v && typeof v === "object" && "seconds" in v ? Number((v as { seconds: number }).seconds) : Number.MAX_SAFE_INTEGER);
  return t(b.updatedAt) - t(a.updatedAt);
}

/** 조직 단위 컬렉션 구독(삭제 표시 제외, 최근 수정순) */
export function useOrgCollection<T extends { id: string; deleted?: boolean; updatedAt?: unknown }>(name: string, orgId: string | undefined): ListState<T> {
  const [state, setState] = React.useState<ListState<T>>({ data: [], loading: true, error: null });
  React.useEffect(() => {
    if (!orgId) return;
    const { db } = firebase();
    return onSnapshot(
      query(collection(db, name), where("orgId", "==", orgId)),
      (snap) => {
        const data = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<T, "id">) }) as T).filter((d) => !d.deleted);
        data.sort(byUpdatedDesc);
        setState({ data, loading: false, error: null });
      },
      (error) => setState((s) => ({ ...s, loading: false, error })),
    );
  }, [name, orgId]);
  return state;
}

export const useCharacters = (orgId?: string) => useOrgCollection<Character>("characters", orgId);
export const useLibrary = (name: LibraryCollection, orgId?: string) => useOrgCollection<LibraryAsset>(name, orgId);
export const usePrompts = (orgId?: string) => useOrgCollection<PromptItem>("prompts", orgId);

export const splitList = (v: string) => v.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 30);

/* ---------------- 캐릭터 ---------------- */

export const CharacterInputSchema = z.object({
  name: z.string().trim().min(1, "이름을 입력하세요.").max(60),
  type: z.string().max(30),
  role: z.string().max(100),
  age: z.string().max(30),
  personality: z.string().max(500),
  speech: z.string().max(500),
  appearance: z.string().max(1000),
  outfit: z.string().max(500),
  ppe: z.string().max(500),
  referencePrompt: z.string().max(2000),
  tags: z.array(z.string().max(40)).max(30),
  isOfficial: z.boolean(),
});
export type CharacterInput = z.infer<typeof CharacterInputSchema>;

export const EMPTY_CHARACTER: CharacterInput = {
  name: "",
  type: "worker",
  role: "",
  age: "",
  personality: "",
  speech: "",
  appearance: "",
  outfit: "",
  ppe: "안전모, 안전화, 안전조끼",
  referencePrompt: "",
  tags: [],
  isOfficial: false,
};

export async function createCharacter(profile: UserProfile, input: CharacterInput): Promise<string> {
  const v = CharacterInputSchema.parse(input);
  const { db } = firebase();
  const ref = await addDoc(collection(db, "characters"), {
    ...v,
    orgId: profile.orgId,
    ownerId: profile.uid,
    images: {},
    deleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  });
  return ref.id;
}

export async function updateCharacter(profile: UserProfile, id: string, patch: Partial<CharacterInput> & Record<string, unknown>) {
  const { db } = firebase();
  const { images, ...rest } = patch as Record<string, unknown>;
  const parsed = Object.keys(rest).length ? CharacterInputSchema.partial().parse(rest) : {};
  await updateDoc(doc(db, "characters", id), {
    ...parsed,
    ...Object.fromEntries(Object.entries(patch).filter(([k]) => k.startsWith("images."))),
    ...(images !== undefined ? { images } : {}),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  });
}

/** 캐릭터 삭제 표시(관리자 영구 삭제 전까지 보존) */
export async function trashCharacter(profile: UserProfile, id: string) {
  const { db } = firebase();
  await updateDoc(doc(db, "characters", id), { deleted: true, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

/* ---------------- 배경·이미지 라이브러리 ---------------- */

export const AssetInputSchema = z.object({
  name: z.string().trim().min(1, "이름을 입력하세요.").max(120),
  category: z.string().max(40),
  description: z.string().max(2000),
  tags: z.array(z.string().max(40)).max(30),
  source: z.string().max(300),
  license: z.string().max(40),
});
export type AssetInput = z.infer<typeof AssetInputSchema>;

export async function createAsset(profile: UserProfile, col: LibraryCollection, input: AssetInput, file: LibraryAsset["file"]): Promise<string> {
  const v = AssetInputSchema.parse(input);
  const { db } = firebase();
  const ref = await addDoc(collection(db, col), {
    ...v,
    file,
    favorite: false,
    usageCount: 0,
    orgId: profile.orgId,
    ownerId: profile.uid,
    deleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  });
  return ref.id;
}

export async function updateAsset(profile: UserProfile, col: LibraryCollection, id: string, patch: Partial<AssetInput> & { favorite?: boolean; file?: LibraryAsset["file"] }) {
  const { db } = firebase();
  const { favorite, file, ...rest } = patch;
  await updateDoc(doc(db, col, id), {
    ...(Object.keys(rest).length ? AssetInputSchema.partial().parse(rest) : {}),
    ...(favorite !== undefined ? { favorite } : {}),
    ...(file !== undefined ? { file } : {}),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  });
}

export async function deleteAsset(col: LibraryCollection | "prompts", id: string) {
  const { db } = firebase();
  await deleteDoc(doc(db, col, id));
}

/** 자산 사용 기록(사용 횟수 +1) — 다른 사람의 자산도 허용(Rules: usageIncrementOnly) */
export async function markUsed(col: LibraryCollection | "prompts", id: string) {
  const { db } = firebase();
  await updateDoc(doc(db, col, id), { usageCount: increment(1) });
}

/* ---------------- 프롬프트 ---------------- */

export const PromptInputSchema = z.object({
  title: z.string().trim().min(1, "제목을 입력하세요.").max(120),
  kind: z.string().max(30),
  body: z.string().trim().min(1, "프롬프트 내용을 입력하세요.").max(8000),
  tags: z.array(z.string().max(40)).max(30),
});
export type PromptInput = z.infer<typeof PromptInputSchema>;

export async function createPrompt(profile: UserProfile, input: PromptInput): Promise<string> {
  const v = PromptInputSchema.parse(input);
  const { db } = firebase();
  const ref = await addDoc(collection(db, "prompts"), {
    ...v,
    favorite: false,
    version: 1,
    history: [],
    usageCount: 0,
    orgId: profile.orgId,
    ownerId: profile.uid,
    deleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  });
  return ref.id;
}

/**
 * 프롬프트 수정: 본문이 바뀌면 이전 본문을 이력에 보관하고 버전을 올린다(최근 50개 보관).
 */
export async function updatePrompt(profile: UserProfile, item: PromptItem, input: PromptInput, note = "") {
  const v = PromptInputSchema.parse(input);
  const { db } = firebase();
  const bodyChanged = v.body !== item.body;
  const history = bodyChanged
    ? [...(item.history ?? []), { version: item.version, body: item.body, note, savedAt: new Date().toISOString(), savedBy: profile.displayName }].slice(-50)
    : item.history ?? [];
  await updateDoc(doc(db, "prompts", item.id), {
    ...v,
    history,
    version: bodyChanged ? item.version + 1 : item.version,
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  });
}

export async function togglePromptFavorite(profile: UserProfile, item: PromptItem) {
  const { db } = firebase();
  await updateDoc(doc(db, "prompts", item.id), { favorite: !item.favorite, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}
