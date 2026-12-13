"use client";

import { addDoc, collection, deleteDoc, doc, increment, serverTimestamp, updateDoc } from "firebase/firestore";
import { firebase } from "@/lib/firebase/client";
import { useOrgCollection } from "./library";
import { withFreshIds } from "@/lib/design/templates";
import type { UserProfile } from "@/lib/domain/types";
import type { DesignTemplate, TemplateKind } from "@/lib/domain/content";
import type { EditorDoc, EditorLayer, WebtoonPanel } from "@/lib/domain/webtoon";

export const useTemplates = (orgId?: string) => useOrgCollection<DesignTemplate>("designTemplates", orgId);

/**
 * 템플릿용 문서 정리: 콘텐츠마다 달라지는 자리(대표 이미지·로고·컷)는 비우고 배치·스타일만 남긴다.
 * 슬롯이 없는 장식 이미지는 그대로 유지한다.
 */
export function toTemplateDoc(d: EditorDoc, panels: WebtoonPanel[] = []): EditorDoc {
  const order = new Map(panels.map((p) => [p.id, p.order]));
  const layers: EditorLayer[] = d.layers.map((l) => {
    if (l.type === "panel") return { ...l, slot: l.slot ?? `panel:${order.get(l.panelId) ?? 0}`, panelId: "" };
    if ((l.type === "image" && l.slot === "image") || l.type === "logo") return { ...l, slot: l.slot ?? "logo", path: "", url: "" };
    return l;
  });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { savedAt, ...rest } = d;
  return { ...rest, layers };
}

export async function saveTemplate(profile: UserProfile, input: { kind: TemplateKind; name: string; description: string; doc: EditorDoc; panels?: WebtoonPanel[] }) {
  const { db } = firebase();
  await addDoc(collection(db, "designTemplates"), {
    orgId: profile.orgId,
    ownerId: profile.uid,
    ownerName: profile.displayName,
    kind: input.kind,
    name: input.name.slice(0, 80),
    description: input.description.slice(0, 300),
    doc: toTemplateDoc(input.doc, input.panels),
    tags: [],
    usageCount: 0,
    deleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  });
}

export async function renameTemplate(profile: UserProfile, id: string, name: string, description: string) {
  const { db } = firebase();
  await updateDoc(doc(db, "designTemplates", id), { name: name.slice(0, 80), description: description.slice(0, 300), updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

export async function deleteTemplate(id: string) {
  const { db } = firebase();
  await deleteDoc(doc(db, "designTemplates", id));
}

export async function markTemplateUsed(id: string) {
  const { db } = firebase();
  await updateDoc(doc(db, "designTemplates", id), { usageCount: increment(1) }).catch(() => {});
}

/** 사용자 웹툰 템플릿의 컷 자리(panel:N)를 실제 컷에 연결. 컷 수보다 많은 자리는 제거 */
export function applyWebtoonTemplate(t: EditorDoc, panels: WebtoonPanel[]): EditorDoc {
  const d = withFreshIds(t);
  return {
    ...d,
    layers: d.layers.flatMap<EditorLayer>((l) => {
      if (l.type !== "panel") return [l];
      const n = Number((l.slot ?? "").split(":")[1]);
      const p = panels[Number.isFinite(n) ? n : -1];
      return p ? [{ ...l, panelId: p.id, name: `컷 ${p.order + 1}` }] : [];
    }),
  };
}
