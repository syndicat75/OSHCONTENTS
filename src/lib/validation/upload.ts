import { UPLOAD_POLICY } from "@/lib/config/defaults";

export type UploadKind = keyof typeof UPLOAD_POLICY;

export interface UploadCheck {
  ok: boolean;
  error?: string;
}

/** 파일 업로드 사전 검증 (크기·확장자·MIME). Storage Rules에서도 동일 기준을 다시 강제한다. */
export function validateUpload(file: { name: string; size: number; type: string }, kind: UploadKind): UploadCheck {
  const policy = UPLOAD_POLICY[kind];
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!(policy.extensions as readonly string[]).includes(ext)) {
    return { ok: false, error: `허용되지 않는 확장자입니다(.${ext}). 허용: ${policy.extensions.join(", ")}` };
  }
  if (!(policy.mimeTypes as readonly string[]).includes(file.type)) {
    return { ok: false, error: `허용되지 않는 파일 형식입니다(${file.type || "알 수 없음"}).` };
  }
  if (file.size <= 0) return { ok: false, error: "빈 파일입니다." };
  if (file.size > policy.maxBytes) {
    return { ok: false, error: `파일이 너무 큽니다. 최대 ${Math.round(policy.maxBytes / 1024 / 1024)}MB` };
  }
  return { ok: true };
}

/** Storage 경로에 안전한 파일명 생성 */
export function safeFileName(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "bin";
  const base = name
    .replace(/\.[^.]+$/, "")
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}_-]+/gu, "_")
    .slice(0, 60);
  return `${Date.now()}_${base || "file"}.${ext}`;
}
