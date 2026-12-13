"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { collection, getDocs, query, where } from "firebase/firestore";
import { BookImage, Loader2 } from "lucide-react";
import { createContentForProject, findContentForProject } from "@/lib/data/content";
import { CONTENT_KIND_LABEL, CONTENT_KIND_PATH, type ContentKind } from "@/lib/domain/content";
import { firebase } from "@/lib/firebase/client";
import { useSession } from "@/lib/auth/auth-provider";
import { createEpisodeForProject } from "@/lib/data/webtoon";
import { notifyError } from "@/lib/notify";
import type { Project } from "@/lib/domain/types";
import { Button } from "@/components/ui/button";

export const STUDIO_CONTENT_TYPES = ["webtoon", "poster", "cardnews", "publishing", "education", "tbm", "quiz", "ebook"] as const;

/** 프로젝트 → 해당 제작소 열기(연결된 제작 데이터가 없으면 소유자·관리자가 새로 연결) */
export function OpenStudioButton({ project, canEdit }: { project: Project; canEdit: boolean }) {
  const { profile } = useSession();
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const kind = project.contentType;
  const label = kind === "webtoon" ? "웹툰 제작소" : `${CONTENT_KIND_LABEL[kind as ContentKind]} 제작소`;
  const open = async () => {
    setBusy(true);
    try {
      if (kind !== "webtoon") {
        const existing = await findContentForProject(profile.orgId, project.id);
        if (existing) return router.push(`${CONTENT_KIND_PATH[kind as ContentKind]}/${existing}`);
        if (!canEdit) throw new Error("아직 제작 데이터가 없습니다. 작성자에게 요청하세요.");
        return router.push(`${CONTENT_KIND_PATH[kind as ContentKind]}/${await createContentForProject(profile, project)}`);
      }
      const { db } = firebase();
      const snap = await getDocs(query(collection(db, "webtoonEpisodes"), where("orgId", "==", profile.orgId), where("projectId", "==", project.id)));
      const live = snap.docs.find((d) => !d.data().deleted);
      if (live) return router.push(`/webtoon/${live.id}`);
      if (!canEdit) throw new Error("아직 웹툰 제작 데이터가 없습니다. 작성자에게 요청하세요.");
      router.push(`/webtoon/${await createEpisodeForProject(profile, project)}`);
    } catch (e) {
      notifyError(e, `${label} 열기 실패`);
      setBusy(false);
    }
  };
  return (
    <Button onClick={open} disabled={busy} data-testid="open-studio">
      {busy ? <Loader2 className="animate-spin" /> : <BookImage />} {label}에서 열기
    </Button>
  );
}
