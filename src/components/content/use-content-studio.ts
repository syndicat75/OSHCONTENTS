"use client";

import * as React from "react";
import { useSession } from "@/lib/auth/auth-provider";
import { updateContent } from "@/lib/data/content";
import { notifyError } from "@/lib/notify";
import type { ContentItem } from "@/lib/domain/content";

/** 콘텐츠 스튜디오 공통: 편집 권한, 단계 이동(저장), 검토 확인(낙관적 반영) */
export function useContentStudio(c: ContentItem | null, defaultStep: string) {
  const { profile, can } = useSession();
  const [step, setStep] = React.useState<string | null>(null);
  const [reviewOverride, setReviewOverride] = React.useState<boolean | null>(null);
  const canEdit = Boolean(c) && can("ai.generate") && (c!.ownerId === profile.uid || can("project.updateAny"));
  const current = step ?? c?.step ?? defaultStep;
  const goto = React.useCallback(
    (s: string) => {
      setStep(s);
      window.scrollTo({ top: 0 });
      if (c && canEdit && s !== c.step) void updateContent(profile, c.id, { step: s }).catch(() => {});
    },
    [c, canEdit, profile],
  );
  const reviewed = reviewOverride ?? Boolean(c?.reviewChecked);
  const setReviewed = async (v: boolean) => {
    if (!c) return;
    setReviewOverride(v);
    try {
      await updateContent(profile, c.id, { reviewChecked: v });
    } catch (e) {
      setReviewOverride(null);
      notifyError(e, "저장 실패");
    }
  };
  return { profile, canEdit, current, goto, reviewed, setReviewed };
}

export const listToText = (xs: string[] | undefined) => (xs ?? []).join("\n");
export const textToList = (s: string) =>
  s
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 12);
