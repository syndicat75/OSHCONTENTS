"use client";

import { firebase } from "@/lib/firebase/client";

export class ClientApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public hint?: string,
  ) {
    super(message);
  }
}

/** 서버 API 호출: Firebase ID 토큰을 Authorization 헤더에 첨부한다. */
export async function apiFetch<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const user = firebase().auth.currentUser;
  const token = user ? await user.getIdToken() : null;
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(init.json);
  }
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers, body });
  } catch {
    throw new ClientApiError(0, "NETWORK_ERROR", "서버에 연결할 수 없습니다.", "네트워크 상태를 확인하세요.");
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = (data as { error?: { code: string; message: string; hint?: string } } | null)?.error;
    throw new ClientApiError(res.status, err?.code ?? "HTTP_" + res.status, err?.message ?? `요청 실패 (${res.status})`, err?.hint);
  }
  return data as T;
}
