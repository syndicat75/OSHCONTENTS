"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { BookImage, ChevronLeft, ChevronRight, FolderOpen } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useBrands } from "@/lib/data/hooks";
import { useCharacters, useLibrary } from "@/lib/data/library";
import { updateEpisode, useEpisode, usePanels } from "@/lib/data/webtoon";
import { WEBTOON_STEPS, type WebtoonStep } from "@/lib/domain/webtoon";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { StudioContext, type StudioCtx } from "@/components/webtoon/context";
import { SourceBanner } from "@/components/content/studio-shell";
import { useProjectDoc } from "@/lib/data/content";
import { StepBasics } from "@/components/webtoon/step-basics";
import { StepSources } from "@/components/webtoon/step-sources";
import { StepCharacters } from "@/components/webtoon/step-characters";
import { StepStory } from "@/components/webtoon/step-story";
import { StepStoryboard } from "@/components/webtoon/step-storyboard";
import { StepImages } from "@/components/webtoon/step-images";

// Konva는 브라우저 전용 — 편집기·출력 단계는 클라이언트에서만 로드
const loading = () => <Skeleton className="h-[600px] w-full" />;
const StepEditor = dynamic(() => import("@/components/webtoon/step-editor").then((m) => m.StepEditor), { ssr: false, loading });
const StepExport = dynamic(() => import("@/components/webtoon/step-export").then((m) => m.StepExport), { ssr: false, loading });

export function WebtoonStudio() {
  const { id } = useParams<{ id: string }>();
  const { profile, can } = useSession();
  const { data: ep, loading: epLoading, error } = useEpisode(id);
  const { data: panels } = usePanels(profile.orgId, id);
  const { data: characters } = useCharacters(profile.orgId);
  const { data: backgrounds } = useLibrary("backgrounds", profile.orgId);
  const { data: brands } = useBrands(profile.orgId);
  const [step, setStep] = React.useState<WebtoonStep | null>(null);
  const project = useProjectDoc(ep?.projectId);

  if (epLoading) return <Skeleton className="h-96 w-full" />;
  if (error || !ep || ep.deleted)
    return <EmptyState icon={BookImage} title="웹툰을 찾을 수 없습니다." description={error ? String((error as Error).message) : "삭제되었거나 접근 권한이 없습니다."} action={<Button asChild variant="outline"><Link href="/webtoon">목록으로</Link></Button>} />;

  const canEdit = can("ai.generate") && (ep.ownerId === profile.uid || can("project.updateAny"));
  const current = step ?? ep.step ?? "basics";
  const idx = WEBTOON_STEPS.findIndex((s) => s.key === current);
  const goto = (s: WebtoonStep) => {
    setStep(s);
    window.scrollTo({ top: 0 });
    if (canEdit && s !== ep.step) void updateEpisode(profile, ep.id, { step: s }).catch(() => {});
  };
  const ctx: StudioCtx = { ep, panels, characters, backgrounds, brands, canEdit, goto };

  return (
    <StudioContext.Provider value={ctx}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link href="/webtoon">
            <ChevronLeft /> 목록
          </Link>
        </Button>
        <h1 className="truncate text-xl font-bold" data-testid="webtoon-title">
          {ep.basics.title}
        </h1>
        {!canEdit && <Badge variant="secondary">읽기 전용</Badge>}
        <Button asChild variant="outline" size="sm" className="ml-auto">
          <Link href={`/projects/${ep.projectId}`}>
            <FolderOpen /> 제작 이력·검토
          </Link>
        </Button>
      </div>
      <nav aria-label="웹툰 제작 단계" className="mb-6 overflow-x-auto">
        <ol className="flex min-w-max gap-1 rounded-xl border bg-card p-1">
          {WEBTOON_STEPS.map((s, i) => (
            <li key={s.key}>
              <button
                type="button"
                onClick={() => goto(s.key)}
                data-testid={`step-${s.key}`}
                aria-current={s.key === current ? "step" : undefined}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm transition-colors",
                  s.key === current ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <span className={cn("flex size-5 items-center justify-center rounded-full text-xs", s.key === current ? "bg-white/20" : "bg-muted")}>{i + 1}</span>
                {s.label}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <SourceBanner project={project} canEdit={canEdit} />

      {current === "basics" && <StepBasics />}
      {current === "sources" && <StepSources />}
      {current === "characters" && <StepCharacters />}
      {current === "story" && <StepStory />}
      {current === "storyboard" && <StepStoryboard />}
      {current === "images" && <StepImages />}
      {current === "editor" && <StepEditor />}
      {current === "export" && <StepExport />}

      <div className="mt-8 flex justify-between border-t pt-4">
        <Button variant="outline" disabled={idx <= 0} onClick={() => goto(WEBTOON_STEPS[idx - 1].key)}>
          <ChevronLeft /> 이전 단계
        </Button>
        <Button variant="outline" disabled={idx >= WEBTOON_STEPS.length - 1} onClick={() => goto(WEBTOON_STEPS[idx + 1].key)} data-testid="next-step">
          다음 단계 <ChevronRight />
        </Button>
      </div>
    </StudioContext.Provider>
  );
}
