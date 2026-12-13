"use client";

import * as React from "react";
import {
  addDoc,
  arrayUnion,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { firebase } from "@/lib/firebase/client";
import { createProject, EMPTY_PROJECT_INPUT, trashProject } from "./projects";
import type { Project, StoredFile, UserProfile } from "@/lib/domain/types";
import type { PanelImage, WebtoonBasics, WebtoonEpisode, WebtoonPanel, WebtoonSources } from "@/lib/domain/webtoon";

export const DEFAULT_BASICS: WebtoonBasics = {
  title: "",
  series: "",
  episodeNo: 1,
  topic: "",
  purpose: "",
  audience: "worker",
  industry: "",
  accidentType: "",
  panelCount: 8,
  style: "eduSoft",
  format: "vertical",
  tone: "",
  brandId: null,
  basedOnRealAccident: false,
};

function episodeData(profile: UserProfile, projectId: string, basics: WebtoonBasics, sources?: Partial<WebtoonSources>) {
  return {
    orgId: profile.orgId,
    ownerId: profile.uid,
    ownerName: profile.displayName,
    projectId,
    step: "basics",
    basics,
    sources: { text: "", fileNames: [], anonymized: false, confirmedAt: null, confirmedBy: null, analysis: null, ...sources },
    characterIds: [],
    backgroundIds: [],
    story: null,
    editor: null,
    reviewChecked: false,
    deleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  };
}

/** 새 웹툰: 콘텐츠 제작 이력(프로젝트)과 웹툰 에피소드를 함께 생성 */
export async function createWebtoon(
  profile: UserProfile,
  basics: WebtoonBasics,
  extra: { sourceRef?: Project["sourceRef"]; sources?: Partial<WebtoonSources> } = {},
): Promise<string> {
  const projectId = await createProject(
    profile,
    {
    ...EMPTY_PROJECT_INPUT,
    name: basics.title,
    title: basics.title,
    contentType: "webtoon",
    topic: basics.topic,
    industry: basics.industry,
    accidentType: basics.accidentType,
    brandId: basics.brandId,
    status: "inProgress",
    },
    { sourceRef: extra.sourceRef ?? null },
  );
  try {
    const { db } = firebase();
    const ref = await addDoc(collection(db, "webtoonEpisodes"), episodeData(profile, projectId, basics, extra.sources));
    return ref.id;
  } catch (e) {
    await trashProject(profile, projectId).catch(() => {});
    throw e;
  }
}

/** 기존 웹툰 프로젝트에 웹툰 제작 데이터 연결 */
export async function createEpisodeForProject(profile: UserProfile, p: Project): Promise<string> {
  const { db } = firebase();
  const ref = await addDoc(
    collection(db, "webtoonEpisodes"),
    episodeData(profile, p.id, { ...DEFAULT_BASICS, title: p.title || p.name, topic: p.topic, industry: p.industry, accidentType: p.accidentType, brandId: p.brandId }),
  );
  return ref.id;
}

export function useEpisodes(orgId?: string) {
  const [state, setState] = React.useState<{ data: WebtoonEpisode[]; loading: boolean; error: unknown }>({ data: [], loading: true, error: null });
  React.useEffect(() => {
    if (!orgId) return;
    const { db } = firebase();
    return onSnapshot(
      query(collection(db, "webtoonEpisodes"), where("orgId", "==", orgId)),
      (snap) => {
        const data = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WebtoonEpisode, "id">) })).filter((e) => !e.deleted);
        data.sort((a, b) => ((b.updatedAt as { seconds?: number })?.seconds ?? 9e12) - ((a.updatedAt as { seconds?: number })?.seconds ?? 9e12));
        setState({ data, loading: false, error: null });
      },
      (error) => setState((s) => ({ ...s, loading: false, error })),
    );
  }, [orgId]);
  return state;
}

export function useEpisode(id: string) {
  const [state, setState] = React.useState<{ data: WebtoonEpisode | null; loading: boolean; error: unknown }>({ data: null, loading: true, error: null });
  React.useEffect(() => {
    const { db } = firebase();
    return onSnapshot(
      doc(db, "webtoonEpisodes", id),
      (snap) => setState({ data: snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<WebtoonEpisode, "id">) }) : null, loading: false, error: null }),
      (error) => setState({ data: null, loading: false, error }),
    );
  }, [id]);
  return state;
}

export function usePanels(orgId: string | undefined, episodeId: string) {
  const [state, setState] = React.useState<{ data: WebtoonPanel[]; loading: boolean; error: unknown }>({ data: [], loading: true, error: null });
  React.useEffect(() => {
    if (!orgId) return;
    const { db } = firebase();
    return onSnapshot(
      query(collection(db, "webtoonPanels"), where("orgId", "==", orgId), where("episodeId", "==", episodeId)),
      (snap) => {
        const data = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WebtoonPanel, "id">) }));
        data.sort((a, b) => a.order - b.order);
        setState({ data, loading: false, error: null });
      },
      (error) => setState((s) => ({ ...s, loading: false, error })),
    );
  }, [orgId, episodeId]);
  return state;
}

/** 에피소드 부분 업데이트(점 표기 경로 허용: "basics.title" 등) */
export async function updateEpisode(profile: UserProfile, id: string, patch: Record<string, unknown>) {
  const { db } = firebase();
  await updateDoc(doc(db, "webtoonEpisodes", id), { ...patch, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

export type PanelDraft = Pick<WebtoonPanel, "scene" | "action" | "camera" | "characterIds" | "backgroundId" | "dialogue" | "caption"> & { prompt?: string };

function panelData(profile: UserProfile, ep: WebtoonEpisode, draft: PanelDraft, order: number) {
  return {
    orgId: ep.orgId,
    ownerId: ep.ownerId,
    projectId: ep.projectId,
    episodeId: ep.id,
    order,
    ...draft,
    prompt: draft.prompt ?? "",
    promptEdited: false,
    useReferences: true,
    images: [],
    currentImageId: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  };
}

export const EMPTY_PANEL: PanelDraft = { scene: "", action: "", camera: "medium", characterIds: [], backgroundId: null, dialogue: [], caption: "" };

export async function addPanel(profile: UserProfile, ep: WebtoonEpisode, draft: PanelDraft, order: number) {
  const { db } = firebase();
  await addDoc(collection(db, "webtoonPanels"), panelData(profile, ep, draft, order));
}

/**
 * 스토리 → 콘티 반영. replace=true면 기존 컷을 삭제(생성 이미지 기록 포함)하고 새로 만든다.
 * 호출 전 화면에서 사용자 확인을 받는다.
 */
export async function applyStoryToPanels(profile: UserProfile, ep: WebtoonEpisode, drafts: PanelDraft[], existing: WebtoonPanel[], replace: boolean) {
  const { db } = firebase();
  const batch = writeBatch(db);
  const start = replace ? 0 : existing.length;
  if (replace) existing.forEach((p) => batch.delete(doc(db, "webtoonPanels", p.id)));
  drafts.forEach((d, i) => batch.set(doc(collection(db, "webtoonPanels")), panelData(profile, ep, d, start + i)));
  await batch.commit();
}

export async function updatePanel(profile: UserProfile, id: string, patch: Partial<WebtoonPanel>) {
  const { db } = firebase();
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id: _id, orgId, ownerId, episodeId, projectId, createdAt, ...rest } = patch as WebtoonPanel;
  await updateDoc(doc(db, "webtoonPanels", id), { ...rest, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

export async function deletePanel(panels: WebtoonPanel[], id: string) {
  const { db } = firebase();
  const batch = writeBatch(db);
  batch.delete(doc(db, "webtoonPanels", id));
  panels
    .filter((p) => p.id !== id)
    .forEach((p, i) => {
      if (p.order !== i) batch.update(doc(db, "webtoonPanels", p.id), { order: i });
    });
  await batch.commit();
}

/** 드래그 정렬 결과 저장(일괄) */
export async function reorderPanels(profile: UserProfile, ordered: WebtoonPanel[]) {
  const { db } = firebase();
  const batch = writeBatch(db);
  ordered.forEach((p, i) => {
    if (p.order !== i) batch.update(doc(db, "webtoonPanels", p.id), { order: i, updatedAt: serverTimestamp(), updatedBy: profile.uid });
  });
  await batch.commit();
}

/** 이전 버전으로 복원(현재 버전 지정만 변경 — 모든 버전은 보존) */
export async function setCurrentImage(profile: UserProfile, panelId: string, imageId: string) {
  const { db } = firebase();
  await updateDoc(doc(db, "webtoonPanels", panelId), { currentImageId: imageId, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

/** 직접 그린/촬영한 이미지를 컷의 새 버전으로 추가 */
export async function addUploadedPanelImage(profile: UserProfile, panel: WebtoonPanel, file: StoredFile, dims: { width: number; height: number }) {
  const { db } = firebase();
  const record: PanelImage = {
    id: crypto.randomUUID(),
    path: file.path,
    url: file.url,
    kind: "upload",
    prompt: "",
    model: "",
    quality: "",
    size: `${dims.width}x${dims.height}`,
    width: dims.width,
    height: dims.height,
    costUsd: 0,
    createdAt: new Date().toISOString(),
    createdBy: profile.uid,
  };
  await updateDoc(doc(db, "webtoonPanels", panel.id), { images: arrayUnion(record), currentImageId: record.id, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}
