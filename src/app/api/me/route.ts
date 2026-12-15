import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/server/firebase-admin";
import { handler, ApiError } from "@/server/api";
import { verifyBearer, requireSession } from "@/server/auth";
import { writeAudit } from "@/server/audit";
import { DEFAULT_ORG_ID } from "@/lib/config/defaults";
import type { Role } from "@/lib/auth/roles";

function initialAdmins(): string[] {
  return (process.env.INITIAL_SUPER_ADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function isEmulator() {
  return Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST);
}

/** 현재 사용자 프로필 조회 */
export const GET = handler(async (req: Request) => {
  const s = await requireSession(req);
  return NextResponse.json({ profile: s.profile });
});

/**
 * 로그인 직후 호출: 프로필이 없으면 생성(부트스트랩), 있으면 마지막 로그인 시각 갱신.
 * - 역할은 서버에서만 결정한다(클라이언트가 보낸 역할 값은 사용하지 않음).
 * - INITIAL_SUPER_ADMIN_EMAILS에 포함되고 이메일 인증이 완료된 계정만 최고관리자가 된다.
 *   (에뮬레이터 환경에서는 테스트를 위해 이메일 인증 요건을 생략)
 */
export const POST = handler(async (req: Request) => {
  const token = await verifyBearer(req);
  const email = (token.email ?? "").toLowerCase();
  if (!email) throw new ApiError(400, "EMAIL_REQUIRED", "이메일이 확인되지 않는 계정입니다.");
  const verified = token.email_verified === true || isEmulator();
  const db = adminDb();
  // 로컬 전용 모드(개인 PC 설치판): 이 PC의 데이터에 최고관리자가 아직 없으면 처음 로그인한 계정을 최고관리자로 지정
  const localOwner =
    process.env.LOCAL_MODE === "1" && isEmulator()
      ? (await db.collection("users").where("role", "==", "superAdmin").limit(1).get()).empty
      : false;
  const shouldBeSuperAdmin = (verified && initialAdmins().includes(email)) || localOwner;

  const userRef = db.collection("users").doc(token.uid);
  const orgId = process.env.DEFAULT_ORG_ID || DEFAULT_ORG_ID;

  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(userRef);
    const orgRef = db.collection("organizations").doc(orgId);
    const orgSnap = await tx.get(orgRef);
    if (!orgSnap.exists) {
      tx.set(orgRef, { name: "기본 조직", createdAt: FieldValue.serverTimestamp() });
    }
    if (!snap.exists) {
      const role: Role = shouldBeSuperAdmin ? "superAdmin" : "viewer";
      const profile = {
        email,
        displayName: (token.name as string | undefined) || email.split("@")[0],
        photoURL: (token.picture as string | undefined) ?? null,
        orgId,
        role,
        disabled: false,
        createdAt: FieldValue.serverTimestamp(),
        lastLoginAt: FieldValue.serverTimestamp(),
      };
      tx.set(userRef, profile);
      return { created: true, promoted: false, role };
    }
    const data = snap.data()!;
    const update: Record<string, unknown> = { lastLoginAt: FieldValue.serverTimestamp() };
    // 가입 직후 표시 이름이 기본값(이메일 앞부분)이면 토큰의 이름으로 갱신
    const tokenName = (token.name as string | undefined)?.trim();
    if (tokenName && data.displayName === email.split("@")[0] && tokenName !== data.displayName) {
      update.displayName = tokenName.slice(0, 40);
    }
    let promoted = false;
    if (shouldBeSuperAdmin && data.role !== "superAdmin") {
      update.role = "superAdmin";
      promoted = true;
    }
    tx.update(userRef, update);
    return { created: false, promoted, role: (update.role as Role) ?? (data.role as Role) };
  });

  if (result.created || result.promoted) {
    await writeAudit({ uid: token.uid, email, orgId }, result.created ? "user.bootstrap" : "user.promote.initialAdmin", { type: "user", id: token.uid }, { role: result.role });
  }
  const snap = await userRef.get();
  return NextResponse.json({
    profile: { uid: snap.id, ...snap.data() },
    created: result.created,
    emailVerified: token.email_verified === true,
    pendingAdminVerification: initialAdmins().includes(email) && !verified,
  });
});
