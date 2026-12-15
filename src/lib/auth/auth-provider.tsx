"use client";

import * as React from "react";
import {
  onIdTokenChanged,
  signOut as fbSignOut,
  type User,
} from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { firebase } from "@/lib/firebase/client";
import { missingFirebaseConfig } from "@/lib/firebase/config";
import { apiFetch } from "@/lib/api-client";
import { describeError } from "@/lib/notify";
import { can, type Permission } from "./roles";
import type { UserProfile } from "@/lib/domain/types";

/** 저장된 로그인 정보가 더 이상 유효하지 않은 경우(로컬 설치판 재시작 후 등): 오류 화면 대신 로그아웃 후 다시 로그인 안내 */
// INVALID_TOKEN: 서버(/api/me)가 토큰을 거부(401) — 로그인 저장소가 다시 시작되어 이전 로그인이 무효가 된 경우
const STALE_SESSION_CODES = new Set(["auth/invalid-refresh-token", "auth/user-token-expired", "auth/user-not-found", "auth/invalid-user-token", "INVALID_TOKEN"]);
export const SESSION_EXPIRED_FLAG = "scs-session-expired";

interface AuthState {
  status: "loading" | "unconfigured" | "signedOut" | "signedIn" | "error";
  user: User | null;
  profile: UserProfile | null;
  missingConfig: string[];
  error: string | null;
  /** 오류 해결 방법(서버 응답의 hint) */
  errorHint: string | null;
  pendingAdminVerification: boolean;
  can: (p: Permission) => boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = React.createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // 환경변수 누락 여부는 빌드 시 결정되므로 초기 상태로 계산
  const [missingConfig] = React.useState<string[]>(() => missingFirebaseConfig());
  const [status, setStatus] = React.useState<AuthState["status"]>(() => (missingConfig.length ? "unconfigured" : "loading"));
  const [user, setUser] = React.useState<User | null>(null);
  const [profile, setProfile] = React.useState<UserProfile | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [errorHint, setErrorHint] = React.useState<string | null>(null);
  const [pendingAdminVerification, setPending] = React.useState(false);
  const bootstrapped = React.useRef<string | null>(null);

  const bootstrap = React.useCallback(async () => {
    const res = await apiFetch<{ profile: UserProfile; pendingAdminVerification: boolean }>("/api/me", { method: "POST" });
    setPending(res.pendingAdminVerification);
    setProfile(res.profile);
  }, []);

  React.useEffect(() => {
    if (missingConfig.length) return;
    const fb = firebase();
    let unsubProfile: (() => void) | null = null;
    const unsub = onIdTokenChanged(fb.auth, async (u) => {
      setUser(u);
      if (!u) {
        unsubProfile?.();
        unsubProfile = null;
        bootstrapped.current = null;
        setProfile(null);
        setStatus("signedOut");
        return;
      }
      if (bootstrapped.current === u.uid) return;
      bootstrapped.current = u.uid;
      // 서버 확인(/api/me) 동안 로딩 표시(로그인 버튼이 무반응처럼 보이지 않게)
      setStatus("loading");
      try {
        await bootstrap();
        // 역할 변경 등 프로필 변경을 실시간 반영
        unsubProfile?.();
        unsubProfile = onSnapshot(doc(fb.db, "users", u.uid), (snap) => {
          if (snap.exists()) setProfile({ uid: snap.id, ...(snap.data() as Omit<UserProfile, "uid">) });
        });
        setError(null);
        setErrorHint(null);
        setStatus("signedIn");
      } catch (e) {
        bootstrapped.current = null;
        const code = (e as { code?: unknown })?.code;
        if (typeof code === "string" && STALE_SESSION_CODES.has(code)) {
          try {
            sessionStorage.setItem(SESSION_EXPIRED_FLAG, "1");
          } catch {
            /* 저장소를 쓸 수 없어도 로그아웃은 진행 */
          }
          await fbSignOut(fb.auth).catch(() => undefined);
          return; // onIdTokenChanged(null) → 로그인 화면
        }
        const d = describeError(e);
        setError(d.message);
        setErrorHint(d.hint ?? null);
        setStatus("error");
      }
    });
    return () => {
      unsub();
      unsubProfile?.();
    };
  }, [bootstrap, missingConfig.length]);

  const value = React.useMemo<AuthState>(
    () => ({
      status,
      user,
      profile,
      missingConfig,
      error,
      errorHint,
      pendingAdminVerification,
      can: (p) => can(profile?.role, p),
      signOut: async () => {
        await fbSignOut(firebase().auth);
      },
      refreshProfile: bootstrap,
    }),
    [status, user, profile, missingConfig, error, errorHint, pendingAdminVerification, bootstrap],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

/** 로그인된 상태에서만 사용하는 훅(프로필 보장) */
export function useSession() {
  const a = useAuth();
  if (!a.profile || !a.user) throw new Error("로그인이 필요합니다.");
  return { ...a, profile: a.profile, user: a.user };
}
