import "server-only";
import type { DecodedIdToken } from "firebase-admin/auth";
import { adminAuth, adminDb } from "./firebase-admin";
import { ApiError } from "./api";
import { isProjectMismatch } from "@/lib/infra-errors";
import { can, isRole, type Permission, type Role } from "@/lib/auth/roles";
import type { UserProfile } from "@/lib/domain/types";

export interface Session {
  uid: string;
  email: string;
  token: DecodedIdToken;
  profile: UserProfile;
  role: Role;
  orgId: string;
}

export async function verifyBearer(req: Request): Promise<DecodedIdToken> {
  const header = req.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer (.+)$/i);
  if (!match) {
    throw new ApiError(401, "UNAUTHENTICATED", "로그인이 필요합니다.", "다시 로그인한 후 시도하세요.");
  }
  try {
    // checkRevoked=true: 비활성화·토큰 폐기된 사용자를 즉시 차단
    return await adminAuth().verifyIdToken(match[1], true);
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    if (code.includes("not-configured") || code.includes("credential")) throw e;
    if (isProjectMismatch(e)) {
      console.error("[auth] project mismatch", e);
      throw new ApiError(503, "FIREBASE_PROJECT_MISMATCH", "웹 앱과 서버가 서로 다른 Firebase 프로젝트로 설정되어 있습니다.", "Vercel 환경변수 NEXT_PUBLIC_FIREBASE_PROJECT_ID와 FIREBASE_ADMIN_PROJECT_ID(서비스 계정 JSON의 project_id)가 같은 프로젝트인지 확인하고 재배포하세요.");
    }
    throw new ApiError(401, "INVALID_TOKEN", "인증 정보가 만료되었거나 올바르지 않습니다.", "로그아웃 후 다시 로그인하세요.");
  }
}

/**
 * 요청자의 세션을 확인한다. 화면 표시 여부와 무관하게 모든 보호된 API에서 호출해야 한다.
 */
export async function requireSession(req: Request): Promise<Session> {
  const token = await verifyBearer(req);
  const snap = await adminDb().collection("users").doc(token.uid).get();
  if (!snap.exists) {
    throw new ApiError(403, "PROFILE_MISSING", "사용자 프로필이 없습니다.", "로그아웃 후 다시 로그인하면 프로필이 생성됩니다.");
  }
  const profile = { uid: snap.id, ...snap.data() } as UserProfile;
  if (profile.disabled) {
    throw new ApiError(403, "USER_DISABLED", "비활성화된 계정입니다.", "최고관리자에게 문의하세요.");
  }
  if (!isRole(profile.role)) {
    throw new ApiError(403, "INVALID_ROLE", "권한 정보가 올바르지 않습니다.", "최고관리자에게 권한 재설정을 요청하세요.");
  }
  return { uid: token.uid, email: token.email ?? profile.email, token, profile, role: profile.role, orgId: profile.orgId };
}

export async function requirePermission(req: Request, permission: Permission): Promise<Session> {
  const session = await requireSession(req);
  if (!can(session.role, permission)) {
    throw new ApiError(403, "FORBIDDEN", "이 작업을 수행할 권한이 없습니다.", `필요 권한: ${permission}`);
  }
  return session;
}
