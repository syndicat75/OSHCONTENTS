import "server-only";
import { adminDb } from "./firebase-admin";
import { DEFAULT_SETTINGS, deepMergeSettings } from "@/lib/config/defaults";
import type { AppSettings } from "@/lib/domain/types";

export async function getSettings(orgId: string): Promise<AppSettings> {
  const snap = await adminDb().collection("settings").doc(orgId).get();
  return deepMergeSettings(DEFAULT_SETTINGS, snap.exists ? (snap.data() as Partial<AppSettings>) : null);
}

/** 모델 결정 순서: 관리자 설정 → 환경변수. 소스코드에 모델명을 고정하지 않는다. */
export function resolveModels(settings: AppSettings) {
  return {
    textModel: settings.ai.textModel || process.env.OPENAI_TEXT_MODEL || "",
    imageModel: settings.ai.imageModel || process.env.OPENAI_IMAGE_MODEL || "",
  };
}
