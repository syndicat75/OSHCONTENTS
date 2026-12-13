"use client";

import * as React from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { firebase } from "@/lib/firebase/client";
import { DEFAULT_SETTINGS, deepMergeSettings } from "@/lib/config/defaults";
import type { AppSettings } from "@/lib/domain/types";

/** 조직 설정 실시간 구독 (쓰기는 /api/settings 서버 API로만 가능) */
export function useAppSettings(orgId: string | undefined) {
  const [settings, setSettings] = React.useState<AppSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = React.useState(false);
  React.useEffect(() => {
    if (!orgId) return;
    const { db } = firebase();
    return onSnapshot(
      doc(db, "settings", orgId),
      (snap) => {
        setSettings(deepMergeSettings(DEFAULT_SETTINGS, snap.exists() ? (snap.data() as Partial<AppSettings>) : null));
        setLoaded(true);
      },
      () => setLoaded(true),
    );
  }, [orgId]);
  return { settings, loaded };
}
