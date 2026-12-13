"use client";

import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from "firebase/firestore";
import { firebase } from "@/lib/firebase/client";
import type { Project, ProjectInput, ProjectVersion, UserProfile } from "@/lib/domain/types";
import { ProjectInputSchema } from "@/lib/validation/project";

/** 버전 스냅샷 및 복원 대상 필드 (orgId·ownerId·createdAt 등 불변 필드 제외) */
export const VERSIONED_FIELDS = [
  "name",
  "title",
  "contentType",
  "topic",
  "industry",
  "accidentType",
  "description",
  "status",
  "tags",
  "brandId",
  "assigneeName",
  "reviewerName",
  "approverName",
  "publishedUrl",
  "dueDate",
  "publishedAt",
] as const;

export const EMPTY_PROJECT_INPUT: ProjectInput = {
  name: "",
  title: "",
  contentType: "webtoon",
  topic: "",
  industry: "",
  accidentType: "",
  description: "",
  status: "planned",
  tags: [],
  brandId: null,
  assigneeName: "",
  reviewerName: "",
  approverName: "",
  publishedUrl: "",
  dueDate: null,
  publishedAt: null,
};

function fromDoc(id: string, data: DocumentData): Project {
  return { id, ...(data as Omit<Project, "id">) };
}

function toFirestoreInput(input: ProjectInput) {
  const v = ProjectInputSchema.parse(input);
  return {
    ...v,
    dueDate: v.dueDate ? Timestamp.fromDate(v.dueDate) : null,
    publishedAt: v.publishedAt ? Timestamp.fromDate(v.publishedAt) : null,
  };
}

export function subscribeProjects(orgId: string, onData: (p: Project[]) => void, onError: (e: unknown) => void) {
  const { db } = firebase();
  const q = query(collection(db, "projects"), where("orgId", "==", orgId), orderBy("updatedAt", "desc"), limit(500));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => fromDoc(d.id, d.data()))),
    onError,
  );
}

export function subscribeProject(id: string, onData: (p: Project | null) => void, onError: (e: unknown) => void) {
  const { db } = firebase();
  return onSnapshot(
    doc(db, "projects", id),
    (snap) => onData(snap.exists() ? fromDoc(snap.id, snap.data()) : null),
    onError,
  );
}

export async function createProject(profile: UserProfile, input: ProjectInput, extra?: { sourceRef?: Project["sourceRef"] }): Promise<string> {
  const { db } = firebase();
  const ref = await addDoc(collection(db, "projects"), {
    ...toFirestoreInput(input),
    orgId: profile.orgId,
    ownerId: profile.uid,
    ownerName: profile.displayName,
    favorite: false,
    reviewNote: "",
    sourceRef: extra?.sourceRef ?? null,
    versionCount: 0,
    deleted: false,
    deletedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  });
  return ref.id;
}

export async function updateProject(profile: UserProfile, id: string, input: ProjectInput) {
  const { db } = firebase();
  await updateDoc(doc(db, "projects", id), {
    ...toFirestoreInput(input),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  });
}

/** 상태/부분 필드 변경 (검토자는 status·reviewNote만 변경 가능 — Security Rules에서 강제) */
export async function patchProject(profile: UserProfile, id: string, patch: Partial<Pick<Project, "status" | "reviewNote" | "favorite">>) {
  const { db } = firebase();
  await updateDoc(doc(db, "projects", id), { ...patch, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

export async function trashProject(profile: UserProfile, id: string) {
  const { db } = firebase();
  await updateDoc(doc(db, "projects", id), { deleted: true, deletedAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

export async function restoreProject(profile: UserProfile, id: string) {
  const { db } = firebase();
  await updateDoc(doc(db, "projects", id), { deleted: false, deletedAt: null, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

/** 영구 삭제: 프로젝트와 버전 이력을 함께 삭제 (콘텐츠 관리자 이상, 사용자 확인 후 호출) */
export async function deleteProjectPermanently(profile: UserProfile, id: string) {
  const { db } = firebase();
  const versions = await getDocs(
    query(collection(db, "projectVersions"), where("orgId", "==", profile.orgId), where("projectId", "==", id)),
  );
  const batch = writeBatch(db);
  versions.docs.forEach((d) => batch.delete(d.ref));
  batch.delete(doc(db, "projects", id));
  await batch.commit();
}

export async function duplicateProject(profile: UserProfile, source: Project): Promise<string> {
  const input = snapshotToInput(pickVersioned(source));
  return createProject(profile, {
    ...input,
    name: `${source.name} (복제)`,
    status: "planned",
    publishedUrl: "",
    publishedAt: null,
  });
}

export function pickVersioned(p: Project | Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of VERSIONED_FIELDS) out[k] = (p as Record<string, unknown>)[k] ?? null;
  return out;
}

export function snapshotToInput(s: Record<string, unknown>): ProjectInput {
  const toD = (v: unknown) => (v && typeof v === "object" && "toDate" in v ? (v as Timestamp).toDate() : null);
  return {
    ...EMPTY_PROJECT_INPUT,
    ...(s as Partial<ProjectInput>),
    tags: Array.isArray(s.tags) ? (s.tags as string[]) : [],
    brandId: (s.brandId as string | null) ?? null,
    dueDate: toD(s.dueDate),
    publishedAt: toD(s.publishedAt),
  };
}

export async function saveVersion(profile: UserProfile, project: Project, note: string) {
  const { db } = firebase();
  const batch = writeBatch(db);
  const vRef = doc(collection(db, "projectVersions"));
  batch.set(vRef, {
    orgId: project.orgId,
    projectId: project.id,
    versionNo: (project.versionCount ?? 0) + 1,
    note: note.slice(0, 200),
    snapshot: pickVersioned(project),
    createdBy: profile.uid,
    createdByName: profile.displayName,
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, "projects", project.id), { versionCount: increment(1), updatedAt: serverTimestamp(), updatedBy: profile.uid });
  await batch.commit();
}

export async function listVersions(orgId: string, projectId: string): Promise<ProjectVersion[]> {
  const { db } = firebase();
  const snap = await getDocs(
    query(collection(db, "projectVersions"), where("orgId", "==", orgId), where("projectId", "==", projectId), orderBy("versionNo", "desc")),
  );
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProjectVersion, "id">) }));
}

/** 이전 버전 복원: 현재 상태를 먼저 '복원 전 자동 백업' 버전으로 저장한 뒤 복원한다(데이터 손실 방지). */
export async function restoreVersion(profile: UserProfile, projectId: string, version: ProjectVersion) {
  const { db } = firebase();
  const current = await getDoc(doc(db, "projects", projectId));
  if (!current.exists()) throw new Error("프로젝트를 찾을 수 없습니다.");
  const project = fromDoc(current.id, current.data());
  await saveVersion(profile, project, `v${version.versionNo} 복원 전 자동 백업`);
  const restored: Record<string, unknown> = {};
  for (const k of VERSIONED_FIELDS) restored[k] = version.snapshot[k] ?? null;
  await updateDoc(doc(db, "projects", projectId), { ...restored, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}
