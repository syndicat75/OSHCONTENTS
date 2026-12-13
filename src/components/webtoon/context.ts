"use client";

import * as React from "react";
import type { BrandProfile } from "@/lib/domain/types";
import type { Character, LibraryAsset, WebtoonEpisode, WebtoonPanel, WebtoonStep } from "@/lib/domain/webtoon";

export interface StudioCtx {
  ep: WebtoonEpisode;
  panels: WebtoonPanel[];
  characters: Character[];
  backgrounds: LibraryAsset[];
  brands: BrandProfile[];
  canEdit: boolean;
  goto: (s: WebtoonStep) => void;
}

export const StudioContext = React.createContext<StudioCtx | null>(null);

export function useStudio(): StudioCtx {
  const v = React.useContext(StudioContext);
  if (!v) throw new Error("StudioContext 없음");
  return v;
}

/** AI 결과 안내 배너 문구 */
export const AI_DISCLAIMER = "AI가 생성한 내용은 사실과 다를 수 있습니다. 사고 경위·법령·수치는 원문과 대조해 검토한 후 사용하세요.";
