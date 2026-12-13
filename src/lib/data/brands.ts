"use client";

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { z } from "zod";
import { firebase } from "@/lib/firebase/client";
import type { BrandProfile, UserProfile } from "@/lib/domain/types";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "색상은 #RRGGBB 형식이어야 합니다.");

export const BrandInputSchema = z.object({
  companyName: z.string().trim().min(1, "회사명을 입력하세요.").max(100),
  primaryColor: hex,
  secondaryColor: hex,
  defaultFont: z.string().max(60),
  slogan: z.string().max(200),
  footerText: z.string().max(300),
  copyright: z.string().max(200),
  homepageUrl: z.union([z.literal(""), z.url({ protocol: /^https?$/, error: "http(s) URL을 입력하세요." }).max(300)]),
});
export type BrandInput = z.infer<typeof BrandInputSchema>;

export const EMPTY_BRAND: BrandInput = {
  companyName: "",
  primaryColor: "#1F4E9E",
  secondaryColor: "#F5A400",
  defaultFont: "Noto Sans KR",
  slogan: "",
  footerText: "",
  copyright: "",
  homepageUrl: "",
};

export function subscribeBrands(orgId: string, onData: (b: BrandProfile[]) => void, onError: (e: unknown) => void) {
  const { db } = firebase();
  return onSnapshot(
    query(collection(db, "brandProfiles"), where("orgId", "==", orgId)),
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BrandProfile, "id">) }));
      list.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.companyName.localeCompare(b.companyName, "ko"));
      onData(list);
    },
    onError,
  );
}

export async function createBrand(profile: UserProfile, input: BrandInput, makeDefault: boolean): Promise<string> {
  const v = BrandInputSchema.parse(input);
  const { db } = firebase();
  const ref = await addDoc(collection(db, "brandProfiles"), {
    ...v,
    orgId: profile.orgId,
    logo: null,
    officialCharacterId: null,
    defaultTemplateId: null,
    isDefault: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  });
  if (makeDefault) await setDefaultBrand(profile, ref.id, []);
  return ref.id;
}

export async function updateBrand(profile: UserProfile, id: string, patch: Partial<BrandInput> & { logo?: BrandProfile["logo"] }) {
  const { db } = firebase();
  const data: Record<string, unknown> = { ...patch };
  if (Object.keys(patch).some((k) => k !== "logo")) {
    Object.assign(data, BrandInputSchema.partial().parse(patch));
  }
  await updateDoc(doc(db, "brandProfiles", id), { ...data, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

/** 기본 브랜드 지정: 다른 브랜드의 기본 지정을 해제(일괄 처리) */
export async function setDefaultBrand(profile: UserProfile, id: string, all: BrandProfile[]) {
  const { db } = firebase();
  const batch = writeBatch(db);
  all.filter((b) => b.isDefault && b.id !== id).forEach((b) => batch.update(doc(db, "brandProfiles", b.id), { isDefault: false, updatedAt: serverTimestamp(), updatedBy: profile.uid }));
  batch.update(doc(db, "brandProfiles", id), { isDefault: true, updatedAt: serverTimestamp(), updatedBy: profile.uid });
  await batch.commit();
}

export async function deleteBrand(id: string) {
  const { db } = firebase();
  await deleteDoc(doc(db, "brandProfiles", id));
}
