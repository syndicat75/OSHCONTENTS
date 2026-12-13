"use client";

import { ref, uploadBytes, getDownloadURL, deleteObject } from "firebase/storage";
import { firebase } from "@/lib/firebase/client";
import { safeFileName, validateUpload, type UploadKind } from "@/lib/validation/upload";
import type { StoredFile } from "@/lib/domain/types";

/**
 * 파일 업로드. 대용량 파일은 Storage에 저장하고 Firestore에는 반환된 메타데이터(경로·URL)만 저장한다.
 * @param folder 예: `orgs/{orgId}/brands/{brandId}`
 */
export async function uploadFile(folder: string, file: File, kind: UploadKind): Promise<StoredFile> {
  const check = validateUpload(file, kind);
  if (!check.ok) throw new Error(check.error);
  const { storage } = firebase();
  const path = `${folder}/${safeFileName(file.name)}`;
  const r = ref(storage, path);
  await uploadBytes(r, file, { contentType: file.type });
  const url = await getDownloadURL(r);
  return { path, url, contentType: file.type, size: file.size, name: file.name };
}

export async function deleteStoredFile(path: string) {
  const { storage } = firebase();
  try {
    await deleteObject(ref(storage, path));
  } catch (e) {
    // 이미 삭제된 파일은 무시
    if ((e as { code?: string }).code !== "storage/object-not-found") throw e;
  }
}
