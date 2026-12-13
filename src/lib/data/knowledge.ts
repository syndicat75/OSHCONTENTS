"use client";

import * as React from "react";
import { addDoc, collection, doc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore";
import { z } from "zod";
import { firebase } from "@/lib/firebase/client";
import { useOrgCollection } from "./library";
import type { UserProfile } from "@/lib/domain/types";
import {
  EMPTY_SOURCE,
  normalizeFieldStates,
  todayIso,
  type AccidentCase,
  type CaseFields,
  type CollectedItem,
  type ContentPlan,
  type FieldState,
  type IndustryHazard,
  type InfoSource,
  type LegalReference,
  type ReviewRecord,
  type SafetyRule,
  type SourceMeta,
} from "@/lib/domain/safety";
import type { CaseField } from "@/lib/domain/safety";

/* =====================================================================
 * 4단계 안전보건 정보 데이터 계층
 * 권한: firestore.rules(제작자 이상 등록, 검증 완료 지정은 관리자·검토자)
 * ===================================================================== */

export type KnowledgeCollection = "accidentCases" | "legalReferences" | "safetyRules" | "industryHazards";

const str = (max: number) => z.string().trim().max(max);
const list = (n = 30, max = 500) => z.array(z.string().trim().max(max)).max(n).transform((a) => a.filter(Boolean));
const dateStr = z.string().trim().regex(/^(\d{4}-\d{2}-\d{2})?$/, "날짜는 YYYY-MM-DD 형식으로 입력하세요.");
const urlStr = z
  .string()
  .trim()
  .max(1000)
  .refine((u) => !u || /^https?:\/\//i.test(u), "URL은 http(s)://로 시작해야 합니다.");

export const SourceSchema = z.object({
  org: z.string().max(20),
  orgName: str(100),
  url: urlStr,
  publishedAt: dateStr,
  effectiveAt: dateStr,
  collectedAt: dateStr,
  lastVerifiedAt: dateStr,
  status: z.enum(["unverified", "needsRecheck", "verified", "outdated"]),
  verifiedBy: str(60),
  verifyNote: str(300),
});

export const CaseSchema = z.object({
  title: z.string().trim().min(1, "사고명을 입력하세요.").max(150),
  occurredAt: dateStr,
  location: str(200),
  industry: str(40),
  accidentType: str(40),
  workType: str(100),
  overview: str(10000),
  result: str(1000),
  directCauses: list(),
  indirectCauses: list(),
  rootCauses: list(),
  humanFactors: list(),
  materialFactors: list(),
  managementFactors: list(),
  hazards: list(),
  preventions: list(),
  laws: list(),
});

export const LawSchema = z.object({
  lawName: z.string().trim().min(1, "법령명을 입력하세요.").max(150),
  lawType: str(20),
  article: str(40),
  articleTitle: str(150),
  text: str(50000),
  summary: str(3000),
  obligation: z.enum(["mandatory", "recommended", "reference"]),
  industries: list(10, 40),
  keywords: list(20, 40),
});

export const RuleSchema = z.object({
  title: z.string().trim().min(1, "제목을 입력하세요.").max(150),
  industry: str(40),
  workType: str(100),
  accidentTypes: list(10, 40),
  rules: z.array(z.string().trim().max(300)).max(50).transform((a) => a.filter(Boolean)).refine((a) => a.length > 0, "안전수칙을 1개 이상 입력하세요."),
  obligation: z.enum(["mandatory", "recommended", "reference"]),
  laws: list(),
  notes: str(3000),
});

export const HazardSchema = z.object({
  industry: str(40),
  process: str(100),
  hazard: z.string().trim().min(1, "유해·위험요인을 입력하세요.").max(300),
  accidentType: str(40),
  likelihood: z.number().int().min(0).max(5),
  severity: z.number().int().min(0).max(4),
  controls: list(),
  seasons: list(4, 10),
  laws: list(),
  notes: str(3000),
});

export function cleanSource(s: Partial<SourceMeta>): SourceMeta {
  return SourceSchema.parse({ ...EMPTY_SOURCE, ...s }) as SourceMeta;
}

/**
 * 검증 상태 정리
 *  - 검토 권한이 없으면 '검증 완료'로 저장할 수 없음(Rules에서도 차단)
 *  - 검증 완료 항목의 내용을 바꾸면 '재확인 필요'로 되돌림
 */
export function settleSource(source: SourceMeta, opts: { canVerify: boolean; contentChanged: boolean; profile: UserProfile }): SourceMeta {
  const s = { ...source };
  if (!s.collectedAt) s.collectedAt = todayIso();
  if (s.status === "verified") {
    if (!opts.canVerify || opts.contentChanged) {
      s.status = "needsRecheck";
    } else if (!s.lastVerifiedAt) {
      s.lastVerifiedAt = todayIso();
    }
    if (s.status === "verified" && !s.verifiedBy) s.verifiedBy = opts.profile.displayName;
  }
  return s;
}

function base(profile: UserProfile) {
  return {
    orgId: profile.orgId,
    ownerId: profile.uid,
    ownerName: profile.displayName,
    deleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  };
}

/** 새 문서 ID 미리 만들기(첨부 파일 경로용) */
export function newKnowledgeId(col: KnowledgeCollection): string {
  const { db } = firebase();
  return doc(collection(db, col)).id;
}

export async function createKnowledge(profile: UserProfile, col: KnowledgeCollection, data: Record<string, unknown>, id?: string): Promise<string> {
  const { db } = firebase();
  const payload = { tags: [], ...data, ...base(profile) };
  if (id) {
    await setDoc(doc(db, col, id), payload);
    return id;
  }
  const ref = await addDoc(collection(db, col), payload);
  return ref.id;
}

export async function updateKnowledge(profile: UserProfile, col: KnowledgeCollection, id: string, data: Record<string, unknown>) {
  const { db } = firebase();
  await updateDoc(doc(db, col, id), { ...data, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

export async function trashKnowledge(profile: UserProfile, col: KnowledgeCollection, id: string) {
  await updateKnowledge(profile, col, id, { deleted: true });
}

/** 검토자·관리자: 검증 상태만 변경 */
export async function setVerification(profile: UserProfile, col: KnowledgeCollection, id: string, source: SourceMeta, status: SourceMeta["status"], note: string) {
  const next: SourceMeta = {
    ...source,
    status,
    lastVerifiedAt: status === "verified" ? todayIso() : source.lastVerifiedAt,
    verifiedBy: status === "verified" ? profile.displayName : source.verifiedBy,
    verifyNote: note.trim().slice(0, 300) || source.verifyNote,
  };
  await updateKnowledge(profile, col, id, { source: cleanSource(next) });
}

export const useAccidentCases = (orgId?: string) => useOrgCollection<AccidentCase>("accidentCases", orgId);
export const useLegalRefs = (orgId?: string) => useOrgCollection<LegalReference>("legalReferences", orgId);
export const useSafetyRules = (orgId?: string) => useOrgCollection<SafetyRule>("safetyRules", orgId);
export const useHazards = (orgId?: string) => useOrgCollection<IndustryHazard>("industryHazards", orgId);
export const useInfoSources = (orgId?: string) => useOrgCollection<InfoSource>("infoSources", orgId);
export const useCollectedItems = (orgId?: string) => useOrgCollection<CollectedItem>("collectedItems", orgId);
export const usePlans = (orgId?: string) => useOrgCollection<ContentPlan>("contentPlans", orgId);
export const useReviewRecords = (orgId?: string) => useOrgCollection<ReviewRecord>("reviewRecords", orgId);

export function useDocument<T>(col: string, id: string | null | undefined) {
  const [state, setState] = React.useState<{ data: T | null; loading: boolean; error: unknown }>({ data: null, loading: true, error: null });
  React.useEffect(() => {
    if (!id) return;
    const { db } = firebase();
    return onSnapshot(
      doc(db, col, id),
      (snap) => setState({ data: snap.exists() ? ({ id: snap.id, ...snap.data() } as T) : null, loading: false, error: null }),
      (error) => setState({ data: null, loading: false, error }),
    );
  }, [col, id]);
  return id ? state : { data: null, loading: false, error: null };
}

/* ---------------- 재해사례 ---------------- */

export function caseData(fields: CaseFields, states: Partial<Record<CaseField, FieldState>>) {
  const f = CaseSchema.parse(fields) as CaseFields;
  return { ...f, fieldStates: normalizeFieldStates(f, states) };
}

/** 원소스 주제 중 이 재해사례에서 만든 것 */
export function useCaseTopics(orgId: string | undefined, caseId: string) {
  const [state, setState] = React.useState<{ data: { id: string; title: string; version: number }[]; loading: boolean }>({ data: [], loading: true });
  React.useEffect(() => {
    if (!orgId) return;
    const { db } = firebase();
    return onSnapshot(
      query(collection(db, "topics"), where("orgId", "==", orgId), where("caseRef.id", "==", caseId)),
      (snap) =>
        setState({
          data: snap.docs.filter((d) => !d.data().deleted).map((d) => ({ id: d.id, title: String(d.data().title), version: Number(d.data().version) })),
          loading: false,
        }),
      () => setState({ data: [], loading: false }),
    );
  }, [orgId, caseId]);
  return state;
}

/* ---------------- 정보수집 ---------------- */

export const InfoSourceSchema = z.object({
  name: z.string().trim().min(1, "출처 이름을 입력하세요.").max(100),
  org: z.string().max(20),
  kind: z.enum(["rss", "manual"]),
  url: z
    .string()
    .trim()
    .max(1000)
    // 개발·테스트용 로컬 모의 서버만 예외(서버는 INTEL_TEST_ALLOW_LOOPBACK=1일 때만 수집)
    .refine((u) => /^https:\/\//i.test(u) || (process.env.NODE_ENV !== "production" && /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u)), "피드 주소는 https://로 시작해야 합니다."),
  category: z.string().max(20),
  enabled: z.boolean(),
});

export async function createInfoSource(profile: UserProfile, input: z.input<typeof InfoSourceSchema>) {
  const data = InfoSourceSchema.parse(input);
  const { db } = firebase();
  const ref = await addDoc(collection(db, "infoSources"), {
    ...data,
    orgId: profile.orgId,
    ownerId: profile.uid,
    lastCollectedAt: "",
    lastResult: null,
    deleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateInfoSource(profile: UserProfile, id: string, patch: Partial<Pick<InfoSource, "name" | "url" | "enabled" | "category" | "org" | "deleted">>) {
  const { db } = firebase();
  await updateDoc(doc(db, "infoSources", id), { ...patch, updatedAt: serverTimestamp() });
}

export async function setCollectedStatus(profile: UserProfile, id: string, status: CollectedItem["status"], convertedTo?: CollectedItem["convertedTo"]) {
  const { db } = firebase();
  await updateDoc(doc(db, "collectedItems", id), {
    status,
    ...(convertedTo !== undefined ? { convertedTo } : {}),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  });
}

export function useIntelProfile(orgId: string | undefined) {
  const [state, setState] = React.useState<{ keywords: string[]; loading: boolean }>({ keywords: [], loading: true });
  React.useEffect(() => {
    if (!orgId) return;
    const { db } = firebase();
    return onSnapshot(
      doc(db, "intelProfiles", orgId),
      (snap) => setState({ keywords: (snap.data()?.keywords as string[] | undefined) ?? [], loading: false }),
      () => setState({ keywords: [], loading: false }),
    );
  }, [orgId]);
  return state;
}

export async function saveKeywords(profile: UserProfile, keywords: string[]) {
  const clean = [...new Set(keywords.map((k) => k.trim()).filter((k) => k && k.length <= 40))].slice(0, 50);
  const { db } = firebase();
  await setDoc(doc(db, "intelProfiles", profile.orgId), { orgId: profile.orgId, keywords: clean, updatedAt: serverTimestamp(), updatedBy: profile.uid });
  return clean;
}

/* ---------------- 기획 ---------------- */

export async function createPlan(profile: UserProfile, data: Partial<ContentPlan>): Promise<string> {
  const { db } = firebase();
  const ref = await addDoc(collection(db, "contentPlans"), {
    status: "draft",
    criteria: [],
    userTopic: "",
    industry: "",
    accidentType: "",
    recommendation: null,
    plan: null,
    planMeta: null,
    duplicates: [],
    duplicateCheckedAt: "",
    duplicateDecision: null,
    topicId: null,
    ...data,
    ...base(profile),
  });
  return ref.id;
}

export async function updatePlan(profile: UserProfile, id: string, patch: Partial<ContentPlan>) {
  const { db } = firebase();
  await updateDoc(doc(db, "contentPlans", id), { ...patch, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

/* ---------------- 검토 ---------------- */

export async function setReviewDecision(profile: UserProfile, record: ReviewRecord, key: string, value: string, note: string) {
  const { db } = firebase();
  const decisions = { ...(record.decisions ?? {}), [key]: { value, note: note.trim().slice(0, 500), by: profile.displayName, at: new Date().toISOString() } };
  await updateDoc(doc(db, "reviewRecords", record.id), { decisions, updatedAt: serverTimestamp() });
}

export function useProjectReviews(orgId: string | undefined, projectId: string) {
  const [state, setState] = React.useState<{ data: ReviewRecord[]; loading: boolean }>({ data: [], loading: true });
  React.useEffect(() => {
    if (!orgId) return;
    const { db } = firebase();
    return onSnapshot(
      query(collection(db, "reviewRecords"), where("orgId", "==", orgId), where("projectId", "==", projectId)),
      (snap) => {
        const t = (v: unknown) => (v && typeof v === "object" && "seconds" in v ? Number((v as { seconds: number }).seconds) : Number.MAX_SAFE_INTEGER);
        setState({ data: snap.docs.map((d) => ({ id: d.id, ...d.data() }) as ReviewRecord).sort((a, b) => t(b.createdAt) - t(a.createdAt)), loading: false });
      },
      () => setState({ data: [], loading: false }),
    );
  }, [orgId, projectId]);
  return state;
}
