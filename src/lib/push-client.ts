"use client";

import { apiFetch } from "./api-client";

/* =====================================================================
 * Web Push 구독(브라우저). 지원 여부·권한 상태를 먼저 확인한다.
 * - iOS/iPadOS Safari는 '홈 화면에 추가'한 PWA에서만 Web Push를 지원한다(iOS 16.4+).
 * - 알림 권한 요청은 사용자가 버튼을 눌렀을 때만 한다(자동 요청하지 않음).
 * ===================================================================== */

export interface PushSupport {
  supported: boolean;
  permission: NotificationPermission | "unsupported";
  /** iOS에서 홈 화면 앱으로 설치해야 사용 가능 */
  needsInstall: boolean;
  reason: string;
}

export function detectPushSupport(): PushSupport {
  if (typeof window === "undefined") return { supported: false, permission: "unsupported", needsInstall: false, reason: "" };
  const ua = navigator.userAgent;
  const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const hasApis = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!window.isSecureContext) return { supported: false, permission: "unsupported", needsInstall: false, reason: "HTTPS 연결에서만 알림을 사용할 수 있습니다." };
  if (isIos && !standalone) {
    return { supported: false, permission: "unsupported", needsInstall: true, reason: "iPhone·iPad는 Safari 공유 메뉴 → '홈 화면에 추가'로 설치한 앱에서만 알림을 받을 수 있습니다(iOS 16.4 이상)." };
  }
  if (!hasApis) return { supported: false, permission: "unsupported", needsInstall: false, reason: "이 브라우저는 Web Push 알림을 지원하지 않습니다. 최신 Chrome·Edge·Firefox·Safari를 사용하세요." };
  return { supported: true, permission: Notification.permission, needsInstall: false, reason: "" };
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) return existing;
  return navigator.serviceWorker.register("/sw.js");
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!detectPushSupport().supported) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** 알림 켜기: 서버 설정 확인 → 권한 요청 → 구독 → 서버 저장 */
export async function enablePush(): Promise<void> {
  const support = detectPushSupport();
  if (!support.supported) throw new Error(support.reason);
  const cfg = await apiFetch<{ configured: boolean; publicKey: string | null }>("/api/push/config");
  if (!cfg.configured || !cfg.publicKey) {
    throw new Error("서버에 Web Push(VAPID) 키가 설정되지 않았습니다. 관리자에게 VAPID_PUBLIC_KEY·VAPID_PRIVATE_KEY·VAPID_SUBJECT 설정을 요청하세요.");
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("알림 권한이 허용되지 않았습니다. 브라우저 주소창의 사이트 설정에서 알림을 '허용'으로 바꾸세요.");
  const reg = await registration();
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(cfg.publicKey) });
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  await apiFetch("/api/push/subscribe", { method: "POST", json: { endpoint: json.endpoint, keys: json.keys, device: navigator.userAgent.slice(0, 200) } });
}

/** 이 기기 알림 끄기 */
export async function disablePush(): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) return;
  await apiFetch("/api/push/subscribe", { method: "DELETE", json: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe();
}
