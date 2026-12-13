/**
 * Firebase 웹 앱 설정 (공개 가능한 값).
 * NEXT_PUBLIC_* 값은 빌드 시 클라이언트 번들에 포함된다. 비밀키를 넣지 말 것.
 * Next.js는 process.env.NEXT_PUBLIC_X 형태의 "정적 참조"만 인라인하므로 개별로 참조한다.
 */
export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? "",
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
};

export const useEmulator = process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === "true";

export function missingFirebaseConfig(): string[] {
  const map: Record<string, string> = {
    NEXT_PUBLIC_FIREBASE_API_KEY: firebaseConfig.apiKey,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: firebaseConfig.authDomain,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: firebaseConfig.projectId,
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: firebaseConfig.storageBucket,
    NEXT_PUBLIC_FIREBASE_APP_ID: firebaseConfig.appId,
  };
  if (useEmulator) {
    // 에뮬레이터 모드에서는 projectId만 필수
    return firebaseConfig.projectId ? [] : ["NEXT_PUBLIC_FIREBASE_PROJECT_ID"];
  }
  return Object.entries(map)
    .filter(([, v]) => !v)
    .map(([k]) => k);
}
