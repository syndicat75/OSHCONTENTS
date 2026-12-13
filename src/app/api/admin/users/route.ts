import { NextResponse } from "next/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "@/server/firebase-admin";
import { handler, readJson, ApiError } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { writeAudit } from "@/server/audit";
import { ROLES } from "@/lib/auth/roles";

/** 사용자 목록 (최고관리자 전용) */
export const GET = handler(async (req: Request) => {
  const s = await requirePermission(req, "users.manage");
  const snap = await adminDb().collection("users").where("orgId", "==", s.orgId).get();
  const users = snap.docs.map((d) => {
    const v = d.data();
    return {
      uid: d.id,
      email: v.email,
      displayName: v.displayName,
      role: v.role,
      disabled: Boolean(v.disabled),
      createdAt: v.createdAt?.toDate?.()?.toISOString() ?? null,
      lastLoginAt: v.lastLoginAt?.toDate?.()?.toISOString() ?? null,
    };
  });
  return NextResponse.json({ users });
});

const PatchSchema = z.object({
  uid: z.string().min(1).max(128),
  role: z.enum(ROLES).optional(),
  disabled: z.boolean().optional(),
});

/** 역할 변경·계정 비활성화 (최고관리자 전용, 감사 로그 기록) */
export const PATCH = handler(async (req: Request) => {
  const s = await requirePermission(req, "users.manage");
  const body = PatchSchema.parse(await readJson(req));
  if (body.uid === s.uid && (body.role && body.role !== "superAdmin" || body.disabled)) {
    throw new ApiError(400, "SELF_DEMOTION", "본인의 최고관리자 권한을 해제하거나 본인 계정을 비활성화할 수 없습니다.", "다른 최고관리자 계정에서 변경하세요.");
  }
  const ref = adminDb().collection("users").doc(body.uid);
  const snap = await ref.get();
  if (!snap.exists || snap.data()!.orgId !== s.orgId) {
    throw new ApiError(404, "USER_NOT_FOUND", "사용자를 찾을 수 없습니다.");
  }
  const before = snap.data()!;
  const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  if (body.role) update.role = body.role;
  if (body.disabled !== undefined) update.disabled = body.disabled;
  await ref.update(update);
  if (body.disabled !== undefined) {
    // 비활성화 시 Firebase Auth 계정도 비활성화하고 기존 토큰을 폐기
    await adminAuth().updateUser(body.uid, { disabled: body.disabled });
    if (body.disabled) await adminAuth().revokeRefreshTokens(body.uid);
  }
  await writeAudit(s, "user.update", { type: "user", id: body.uid }, {
    before: { role: before.role, disabled: Boolean(before.disabled) },
    after: { role: body.role ?? before.role, disabled: body.disabled ?? Boolean(before.disabled) },
  });
  return NextResponse.json({ ok: true });
});
