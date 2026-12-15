"use client";

import * as React from "react";
import { addDoc, collection, doc, onSnapshot, orderBy, query, serverTimestamp, updateDoc, where, limit as qLimit } from "firebase/firestore";
import { firebase } from "@/lib/firebase/client";
import { useOrgCollection } from "./library";
import { CalendarEventSchema } from "@/lib/calendar/schema";
import type { UserProfile } from "@/lib/domain/types";
import type { AppNotification, ApprovalRecord, CalendarEvent, CalendarEventInput, Job, Schedule } from "@/lib/domain/operations";

/* =====================================================================
 * 6단계 운영 자동화 데이터 계층(클라이언트)
 * - 캘린더 일정: Firestore 직접 저장(firestore.rules 검증)
 * - 예약 작업·작업 큐·승인 이력·알림 생성: 서버 API만 기록(여기서는 조회만)
 * ===================================================================== */

export const useCalendarEvents = (orgId?: string) => useOrgCollection<CalendarEvent>("calendarEvents", orgId);
export const useSchedules = (orgId?: string) => useOrgCollection<Schedule>("schedules", orgId);

export async function createCalendarEvent(profile: UserProfile, input: CalendarEventInput): Promise<string> {
  const v = CalendarEventSchema.parse(input);
  const { db } = firebase();
  const ref = await addDoc(collection(db, "calendarEvents"), {
    ...v,
    hasReminders: v.reminders.length > 0,
    orgId: profile.orgId,
    ownerId: profile.uid,
    ownerName: profile.displayName,
    deleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  });
  return ref.id;
}

export async function updateCalendarEvent(profile: UserProfile, id: string, input: CalendarEventInput) {
  const v = CalendarEventSchema.parse(input);
  const { db } = firebase();
  await updateDoc(doc(db, "calendarEvents", id), { ...v, hasReminders: v.reminders.length > 0, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

/** 반복 일정 중 하루만 제외 */
export async function skipOccurrence(profile: UserProfile, ev: CalendarEvent, date: string) {
  const { db } = firebase();
  const exdates = Array.from(new Set([...(ev.exdates ?? []), date])).slice(-200);
  await updateDoc(doc(db, "calendarEvents", ev.id), { exdates, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

/** 휴지통(영구 삭제는 관리자) */
export async function trashCalendarEvent(profile: UserProfile, id: string) {
  const { db } = firebase();
  await updateDoc(doc(db, "calendarEvents", id), { deleted: true, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

function useQueryList<T>(build: (() => ReturnType<typeof query>) | null, deps: unknown[]) {
  const [state, setState] = React.useState<{ data: T[]; loading: boolean; error: unknown }>({ data: [], loading: true, error: null });
  React.useEffect(() => {
    if (!build) return;
    return onSnapshot(
      build(),
      (snap) => setState({ data: snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as T), loading: false, error: null }),
      (error) => setState((s) => ({ ...s, loading: false, error })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

/** 최근 작업 실행 이력 */
export function useJobs(orgId: string | undefined, n = 100) {
  return useQueryList<Job>(
    orgId ? () => query(collection(firebase().db, "jobs"), where("orgId", "==", orgId), orderBy("createdAt", "desc"), qLimit(n)) : null,
    [orgId, n],
  );
}

/** 내 알림(최근 50건) */
export function useNotifications(uid: string | undefined, n = 50) {
  return useQueryList<AppNotification>(
    uid ? () => query(collection(firebase().db, "notifications"), where("uid", "==", uid), orderBy("createdAt", "desc"), qLimit(n)) : null,
    [uid, n],
  );
}

export async function markNotificationRead(id: string, read = true) {
  const { db } = firebase();
  await updateDoc(doc(db, "notifications", id), { read, readAt: read ? serverTimestamp() : null });
}

/** 승인 이력(조직 전체 최근 또는 프로젝트별) */
export function useApprovalRecords(orgId: string | undefined, projectId?: string, n = 200) {
  return useQueryList<ApprovalRecord>(
    orgId
      ? () =>
          projectId
            ? query(collection(firebase().db, "approvalRecords"), where("orgId", "==", orgId), where("projectId", "==", projectId), orderBy("createdAt", "desc"), qLimit(n))
            : query(collection(firebase().db, "approvalRecords"), where("orgId", "==", orgId), orderBy("createdAt", "desc"), qLimit(n))
      : null,
    [orgId, projectId, n],
  );
}
