import "server-only";
import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";

let app: App | null = null;

export class AdminNotConfiguredError extends Error {
  constructor(public missing: string[]) {
    super(`서버 Firebase Admin 설정이 없습니다: ${missing.join(", ")}`);
    this.name = "AdminNotConfiguredError";
  }
}

function usingEmulator() {
  return Boolean(process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST);
}

/**
 * Firebase Admin SDK (서버 전용).
 * - 운영: FIREBASE_ADMIN_PROJECT_ID / FIREBASE_ADMIN_CLIENT_EMAIL / FIREBASE_ADMIN_PRIVATE_KEY
 * - 에뮬레이터: FIRESTORE_EMULATOR_HOST 등이 설정되면 projectId만으로 초기화
 */
export function adminApp(): App {
  if (app) return app;
  const existing = getApps()[0];
  if (existing) {
    app = existing;
    return app;
  }
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const storageBucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || (projectId ? `${projectId}.appspot.com` : undefined);

  if (usingEmulator()) {
    if (!projectId) throw new AdminNotConfiguredError(["FIREBASE_ADMIN_PROJECT_ID"]);
    app = initializeApp({ projectId, storageBucket });
    return app;
  }

  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  // 흔한 입력 실수 보정: 앞뒤 공백·따옴표 제거, 이스케이프된 줄바꿈(\\n)을 실제 줄바꿈으로
  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.trim()
    .replace(/^["']|["']$/g, "")
    .replace(/\\n/g, "\n");
  const missing = [
    !projectId && "FIREBASE_ADMIN_PROJECT_ID",
    !clientEmail && "FIREBASE_ADMIN_CLIENT_EMAIL",
    !privateKey && "FIREBASE_ADMIN_PRIVATE_KEY",
  ].filter(Boolean) as string[];
  if (missing.length) throw new AdminNotConfiguredError(missing);

  app = initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), projectId, storageBucket });
  return app;
}

export const adminAuth = () => getAuth(adminApp());
export const adminDb = () => getFirestore(adminApp());
export const adminStorage = () => getStorage(adminApp());
