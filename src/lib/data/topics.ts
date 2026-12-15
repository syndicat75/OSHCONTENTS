"use client";

import * as React from "react";
import { addDoc, collection, doc, onSnapshot, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { z } from "zod";
import { firebase } from "@/lib/firebase/client";
import { useOrgCollection } from "./library";
import type { Project, UserProfile } from "@/lib/domain/types";
import { changedTopicFields, type SourceTopic, type TopicFields } from "@/lib/domain/content";

/* =====================================================================
 * 원소스 멀티유즈: 원소스 주제(topics) — 하나의 주제에서 여러 결과물을 만들고 연결 관리
 * 원본이 바뀌면 version이 올라가고, 연결된 결과물에는 '변경 확인 필요'만 표시한다(자동 변경 없음).
 * ===================================================================== */

const list = z.array(z.string().trim().max(300)).max(30);
export const TopicInputSchema = z.object({
  title: z.string().trim().min(1, "제목을 입력하세요.").max(120),
  topic: z.string().trim().min(1, "주제를 입력하세요.").max(300),
  industry: z.string().max(40),
  accidentType: z.string().max(40),
  workType: z.string().trim().max(100),
  summary: z.string().trim().max(5000),
  hazards: list,
  causes: list,
  preventions: list,
  rules: list,
  keyMessage: z.string().trim().max(300),
  laws: list,
  notes: z.string().trim().max(3000),
});

export const EMPTY_TOPIC: TopicFields = {
  title: "",
  topic: "",
  industry: "",
  accidentType: "",
  workType: "",
  summary: "",
  hazards: [],
  causes: [],
  preventions: [],
  rules: [],
  keyMessage: "",
  laws: [],
  notes: "",
};

const HISTORY_LIMIT = 30;

export const useTopics = (orgId?: string) => useOrgCollection<SourceTopic>("topics", orgId);

export function useTopic(id: string | null | undefined) {
  const [state, setState] = React.useState<{ data: SourceTopic | null; loading: boolean; error: unknown }>({ data: null, loading: true, error: null });
  React.useEffect(() => {
    if (!id) return;
    const { db } = firebase();
    return onSnapshot(
      doc(db, "topics", id),
      (snap) => setState({ data: snap.exists() ? ({ id: snap.id, ...snap.data() } as SourceTopic) : null, loading: false, error: null }),
      (error) => setState({ data: null, loading: false, error }),
    );
  }, [id]);
  return id ? state : { data: null, loading: false, error: null };
}

export function pickTopicFields(t: TopicFields): TopicFields {
  return TopicInputSchema.parse({ ...EMPTY_TOPIC, ...Object.fromEntries(Object.keys(EMPTY_TOPIC).map((k) => [k, t[k as keyof TopicFields]])) });
}

/** extra: 4단계 — 재해사례(caseRef)·기획(planRef)에서 만든 원소스 연결 정보 */
export async function createTopic(
  profile: UserProfile,
  input: TopicFields,
  extra: { caseRef?: { id: string; title: string }; planRef?: { id: string; title: string } } = {},
): Promise<string> {
  const data = TopicInputSchema.parse(input);
  const { db } = firebase();
  const ref = await addDoc(collection(db, "topics"), {
    ...data,
    caseRef: extra.caseRef ?? null,
    planRef: extra.planRef ?? null,
    orgId: profile.orgId,
    ownerId: profile.uid,
    ownerName: profile.displayName,
    version: 1,
    history: [{ version: 1, at: new Date().toISOString(), by: profile.uid, byName: profile.displayName, note: "최초 등록", snapshot: data }],
    tags: [],
    deleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  });
  return ref.id;
}

/** 원본 수정: 내용이 바뀐 경우에만 버전 증가·이력 기록. 연결 결과물은 변경하지 않음 */
export async function updateTopic(profile: UserProfile, t: SourceTopic, input: TopicFields, note: string): Promise<{ changed: (keyof TopicFields)[]; version: number }> {
  const data = TopicInputSchema.parse(input);
  const changed = changedTopicFields(pickTopicFields(t), data);
  if (!changed.length) return { changed, version: t.version };
  const version = t.version + 1;
  const history = [...(t.history ?? []), { version, at: new Date().toISOString(), by: profile.uid, byName: profile.displayName, note: note.trim().slice(0, 300), snapshot: data }].slice(-HISTORY_LIMIT);
  const { db } = firebase();
  await updateDoc(doc(db, "topics", t.id), { ...data, version, history, updatedAt: serverTimestamp(), updatedBy: profile.uid });
  return { changed, version };
}

export async function trashTopic(profile: UserProfile, id: string) {
  const { db } = firebase();
  await updateDoc(doc(db, "topics", id), { deleted: true, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

/** 원소스에 연결된 결과물(프로젝트) */
export function useLinkedProjects(orgId: string | undefined, topicId: string) {
  const [state, setState] = React.useState<{ data: Project[]; loading: boolean }>({ data: [], loading: true });
  React.useEffect(() => {
    if (!orgId) return;
    const { db } = firebase();
    return onSnapshot(
      query(collection(db, "projects"), where("orgId", "==", orgId), where("sourceRef.id", "==", topicId)),
      (snap) => setState({ data: snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Project).filter((p) => !p.deleted), loading: false }),
      () => setState({ data: [], loading: false }),
    );
  }, [orgId, topicId]);
  return state;
}

/** 원본 변경 사항 확인 완료 표시(결과물 내용은 사용자가 직접 수정 — 자동 변경 없음) */
export async function acknowledgeSourceUpdate(profile: UserProfile, projectId: string, version: number) {
  const { db } = firebase();
  await updateDoc(doc(db, "projects", projectId), { "sourceRef.version": version, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

export function topicSourceRef(t: SourceTopic): NonNullable<Project["sourceRef"]> {
  return { kind: "topic", id: t.id, title: t.title, version: t.version };
}
