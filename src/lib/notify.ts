"use client";

import { toast } from "sonner";
import { ClientApiError } from "./api-client";
import { FirebaseError } from "firebase/app";

const FIREBASE_MESSAGES: Record<string, [string, string?]> = {
  "permission-denied": ["권한이 없어 작업이 거부되었습니다.", "역할(권한)을 확인하거나 최고관리자에게 문의하세요."],
  "unavailable": ["데이터베이스에 연결할 수 없습니다.", "네트워크 상태를 확인하세요."],
  "auth/invalid-credential": ["이메일 또는 비밀번호가 올바르지 않습니다."],
  "auth/email-already-in-use": ["이미 가입된 이메일입니다.", "로그인 화면에서 로그인하세요."],
  "auth/weak-password": ["비밀번호가 너무 약합니다.", "8자 이상으로 입력하세요."],
  "auth/too-many-requests": ["시도 횟수가 많아 잠시 차단되었습니다.", "잠시 후 다시 시도하세요."],
  "auth/popup-closed-by-user": ["로그인 창이 닫혔습니다."],
  "auth/operation-not-allowed": ["이 로그인 방식이 활성화되어 있지 않습니다.", "Firebase 콘솔 → Authentication → 로그인 방법에서 활성화하세요."],
  "storage/unauthorized": ["파일 업로드 권한이 없거나 허용되지 않는 파일입니다.", "파일 형식과 크기를 확인하세요."],
};

/** 오류 원인과 해결 방법을 사용자에게 표시 */
export function describeError(e: unknown): { message: string; hint?: string } {
  if (e instanceof ClientApiError) return { message: e.message, hint: e.hint };
  if (e instanceof FirebaseError) {
    const m = FIREBASE_MESSAGES[e.code];
    if (m) return { message: m[0], hint: m[1] };
    return { message: `${e.message}`, hint: `오류 코드: ${e.code}` };
  }
  if (e instanceof Error) return { message: e.message };
  return { message: "알 수 없는 오류가 발생했습니다." };
}

export function notifyError(e: unknown, title?: string) {
  const d = describeError(e);
  toast.error(title ? `${title}: ${d.message}` : d.message, { description: d.hint });
}

export function notifySuccess(message: string, description?: string) {
  toast.success(message, { description });
}
