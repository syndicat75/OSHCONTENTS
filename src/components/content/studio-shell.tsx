"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, ChevronLeft, ChevronRight, FolderOpen, Layers } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { acknowledgeSourceUpdate, useTopic } from "@/lib/data/topics";
import { notifyError, notifySuccess } from "@/lib/notify";
import { changedTopicFields, needsSourceUpdate, TOPIC_FIELD_LABELS } from "@/lib/domain/content";
import type { Project } from "@/lib/domain/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

/**
 * 원소스 연결 표시 + 원본 변경 시 '변경 확인 필요' 경고.
 * 결과물은 자동으로 바꾸지 않으며, 사용자가 직접 수정한 뒤 [확인 완료]를 누른다.
 */
export function SourceBanner({ project, canEdit }: { project: Project | null; canEdit: boolean }) {
  const { profile } = useSession();
  const ref = project?.sourceRef?.kind === "topic" ? project.sourceRef : null;
  const { data: topic } = useTopic(ref?.id);
  const [busy, setBusy] = React.useState(false);
  if (!ref || !project) return null;
  if (!topic) return null;
  const outdated = needsSourceUpdate(ref, topic);
  const base = topic.history?.find((h) => h.version === (ref.version ?? 0))?.snapshot ?? null;
  const changed = outdated ? changedTopicFields(base, topic) : [];

  const ack = async () => {
    setBusy(true);
    try {
      await acknowledgeSourceUpdate(profile, project.id, topic.version);
      notifySuccess("원본 변경 사항을 확인 완료로 표시했습니다.");
    } catch (e) {
      notifyError(e, "확인 처리 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn("mb-4 rounded-lg border p-3 text-sm", outdated ? "border-warning/60 bg-warning/10" : "bg-muted/40")} data-testid="source-banner">
      <div className="flex flex-wrap items-center gap-2">
        <Layers className="size-4 text-primary" />
        <span>
          원소스: <Link href={`/osmu/${topic.id}`} className="font-medium text-primary underline">{topic.title}</Link>
        </span>
        <Badge variant="outline">연결 v{ref.version ?? 0}</Badge>
        <Badge variant={outdated ? "warning" : "secondary"}>최신 v{topic.version}</Badge>
      </div>
      {outdated && (
        <div className="mt-2 space-y-2" data-testid="source-outdated">
          <p className="flex items-start gap-1.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>
              원본 주제가 변경되었습니다{changed.length ? ` (변경 항목: ${changed.map((k) => TOPIC_FIELD_LABELS[k]).join(", ")})` : ""}. 이 콘텐츠는 자동으로 바뀌지 않습니다. 필요한 부분을 직접 수정한 뒤 [변경 확인 완료]를 누르세요.
            </span>
          </p>
          {canEdit && (
            <Button size="sm" variant="outline" onClick={ack} disabled={busy} data-testid="ack-source">
              변경 확인 완료
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export interface StepDef {
  key: string;
  label: string;
}

export function StudioShell({
  backHref,
  title,
  steps,
  current,
  onStep,
  canEdit,
  project,
  children,
}: {
  backHref: string;
  title: string;
  steps: readonly StepDef[];
  current: string;
  onStep: (key: string) => void;
  canEdit: boolean;
  project: Project | null;
  children: React.ReactNode;
}) {
  const idx = Math.max(0, steps.findIndex((s) => s.key === current));
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link href={backHref}>
            <ChevronLeft /> 목록
          </Link>
        </Button>
        <h1 className="truncate text-xl font-bold" data-testid="content-title">
          {title || "제목 없음"}
        </h1>
        {!canEdit && <Badge variant="secondary">읽기 전용</Badge>}
        {project && (
          <Button asChild variant="outline" size="sm" className="ml-auto">
            <Link href={`/projects/${project.id}`}>
              <FolderOpen /> 제작 이력·검토
            </Link>
          </Button>
        )}
      </div>
      <SourceBanner project={project} canEdit={canEdit} />
      <nav aria-label="제작 단계" className="mb-6 overflow-x-auto">
        <ol className="flex min-w-max gap-1 rounded-xl border bg-card p-1">
          {steps.map((s, i) => (
            <li key={s.key}>
              <button
                type="button"
                onClick={() => onStep(s.key)}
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
      {children}
      <div className="mt-8 flex justify-between border-t pt-4">
        <Button variant="outline" disabled={idx <= 0} onClick={() => onStep(steps[idx - 1].key)}>
          <ChevronLeft /> 이전 단계
        </Button>
        <Button variant="outline" disabled={idx >= steps.length - 1} onClick={() => onStep(steps[idx + 1].key)} data-testid="next-step">
          다음 단계 <ChevronRight />
        </Button>
      </div>
    </div>
  );
}
