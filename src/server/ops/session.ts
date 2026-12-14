import "server-only";
import type { DecodedIdToken } from "firebase-admin/auth";
import { adminDb } from "../firebase-admin";
import { ApiError } from "../api";
import type { Session } from "../auth";
import { can, isRole, type Permission } from "@/lib/auth/roles";
import type { UserProfile } from "@/lib/domain/types";

/**
 * 예약 작업 실행용 세션: 작업을 등록한 사용자의 '현재' 프로필로 권한을 다시 확인한다.
 * (등록 후 계정이 비활성화되거나 역할이 낮아지면 실행하지 않음)
 */
export async function sessionForOwner(uid: string, orgId: string, permissions: Permission[]): Promise<Session> {
  const snap = await adminDb().collection("users").doc(uid).get();
  if (!snap.exists) throw new ApiError(403, "OWNER_MISSING", "예약 작업을 등록한 사용자를 찾을 수 없습니다.", "다른 사용자가 예약 작업을 다시 등록하세요.");
  const profile = { uid: snap.id, ...snap.data() } as UserProfile;
  if (profile.disabled || !isRole(profile.role) || profile.orgId !== orgId) {
    throw new ApiError(403, "OWNER_NOT_PERMITTED", "예약 작업 등록자의 계정이 비활성화되었거나 조직이 다릅니다.", "관리자가 예약 작업을 중지하거나 다른 사용자로 다시 등록하세요.");
  }
  for (const p of permissions) {
    if (!can(profile.role, p)) {
      throw new ApiError(403, "OWNER_NOT_PERMITTED", `예약 작업 등록자에게 필요한 권한(${p})이 없습니다.`, "권한이 있는 사용자가 예약 작업을 다시 등록하세요.");
    }
  }
  return {
    uid: profile.uid,
    email: profile.email,
    // 예약 작업은 ID 토큰 없이 서버에서 실행된다(토큰 값은 사용하지 않음)
    token: { uid: profile.uid, email: profile.email } as DecodedIdToken,
    profile,
    role: profile.role,
    orgId: profile.orgId,
  };
}
