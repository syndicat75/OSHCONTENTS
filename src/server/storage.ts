import "server-only";
import { randomUUID } from "node:crypto";
import { adminStorage } from "./firebase-admin";
import { ApiError } from "./api";
import type { StoredFile } from "@/lib/domain/types";

function bucketName() {
  return adminStorage().bucket().name;
}

/** Firebase Storage 다운로드 URL(토큰 방식) — 클라이언트 SDK getDownloadURL과 동일한 형식 */
function downloadUrl(path: string, token: string) {
  const enc = encodeURIComponent(path);
  const emu = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  const origin = emu ? `http://${emu}` : "https://firebasestorage.googleapis.com";
  return `${origin}/v0/b/${bucketName()}/o/${enc}?alt=media&token=${token}`;
}

/** 서버에서 생성한 파일 저장(Admin SDK — Storage Rules 우회이므로 호출 전 권한 검증 필수) */
export async function saveBuffer(path: string, data: Buffer, contentType: string, name: string): Promise<StoredFile> {
  const token = randomUUID();
  await adminStorage()
    .bucket()
    .file(path)
    .save(data, { contentType, resumable: false, metadata: { metadata: { firebaseStorageDownloadTokens: token } } });
  return { path, url: downloadUrl(path, token), contentType, size: data.length, name };
}

/** 조직 경로 검증: 다른 조직 파일·상위 경로 접근 차단 */
export function assertOrgPath(orgId: string, path: string) {
  if (typeof path !== "string" || !path.startsWith(`orgs/${orgId}/`) || path.includes("..") || path.includes("//")) {
    throw new ApiError(403, "PATH_FORBIDDEN", "접근할 수 없는 파일 경로입니다.", "같은 조직의 파일만 사용할 수 있습니다.");
  }
}

export async function readOrgFile(orgId: string, path: string): Promise<{ data: Buffer; contentType: string }> {
  assertOrgPath(orgId, path);
  const file = adminStorage().bucket().file(path);
  const [exists] = await file.exists();
  if (!exists) throw new ApiError(404, "FILE_NOT_FOUND", "파일을 찾을 수 없습니다.", "파일이 삭제되었는지 확인하세요.");
  const [[data], [meta]] = await Promise.all([file.download(), file.getMetadata()]);
  return { data, contentType: String(meta.contentType ?? "application/octet-stream") };
}
