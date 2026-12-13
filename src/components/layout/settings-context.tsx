"use client";

import * as React from "react";
import { DEFAULT_SETTINGS } from "@/lib/config/defaults";
import type { AppSettings } from "@/lib/domain/types";

export const SettingsContext = React.createContext<{ settings: AppSettings; loaded: boolean }>({
  settings: DEFAULT_SETTINGS,
  loaded: false,
});

export function useSettings() {
  return React.useContext(SettingsContext);
}
