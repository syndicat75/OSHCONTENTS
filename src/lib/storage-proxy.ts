"use client";

import { firebase } from "@/lib/firebase/client";
import { ClientApiError } from "@/lib/api-client";

const cache = new Map<string, Promise<string>>();

/**
 * 같은 조직 Storage 파일을 서버 프록시(/api/storage/file)로 받아 blob URL로 반환.
 * 캔버스(편집기·내보내기)에서 교차 출처 오염 없이 사용하기 위함.
 */
export function orgFileUrl(path: string): Promise<string> {
  if (!cache.has(path)) {
    const p = (async () => {
      const token = await firebase().auth.currentUser?.getIdToken();
      const res = await fetch(`/api/storage/file?path=${encodeURIComponent(path)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new ClientApiError(res.status, body?.error?.code ?? "HTTP_" + res.status, body?.error?.message ?? "파일을 불러오지 못했습니다.", body?.error?.hint);
      }
      return URL.createObjectURL(await res.blob());
    })();
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return cache.get(path)!;
}

export async function orgFileBlob(path: string): Promise<Blob> {
  const url = await orgFileUrl(path);
  return (await fetch(url)).blob();
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("이미지를 불러오지 못했습니다."));
    img.src = src;
  });
}

/** 업로드 전 이미지 크기 확인 */
export async function imageFileDims(file: File): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(url);
    return { width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}
