"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  CloudOff,
  Copy,
  History,
  Loader2,
  RotateCcw,
  Save,
  Trash2,
  Link2,
} from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useBrands } from "@/lib/data/hooks";
import {
  duplicateProject,
  listVersions,
  patchProject,
  pickVersioned,
  restoreVersion,
  saveVersion,
  snapshotToInput,
  subscribeProject,
  trashProject,
  updateProject,
} from "@/lib/data/projects";
import { REVIEWER_STATUSES, labelOf, PROJECT_STATUSES, CONTENT_TYPES } from "@/lib/domain/constants";
import type { Project, ProjectInput, ProjectVersion } from "@/lib/domain/types";
import { describeError, notifyError, notifySuccess } from "@/lib/notify";
import { formatDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { StatusBadge } from "@/components/projects/status-badge";
import { ProjectFields } from "@/components/projects/project-fields";
import { OpenStudioButton, STUDIO_CONTENT_TYPES } from "@/components/webtoon/open-studio-button";
import { SourceBanner } from "@/components/content/studio-shell";
import { AiReviewPanel } from "@/components/review/ai-review";

type SaveState = { kind: "idle" } | { kind: "saving" } | { kind: "saved"; at: Date } | { kind: "error"; message: string };

const AUTOSAVE_MS = 1200;

export function ProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const { profile, can } = useSession();
  const router = useRouter();
  const brands = useBrands(profile.orgId);
  const [project, setProject] = React.useState<Project | null | undefined>(undefined);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [form, setForm] = React.useState<ProjectInput | null>(null);
  const dirtyRef = React.useRef(false);
  const [save, setSave] = React.useState<SaveState>({ kind: "idle" });
  const [versions, setVersions] = React.useState<ProjectVersion[] | null>(null);
  const [versionDialog, setVersionDialog] = React.useState(false);
  const [versionNote, setVersionNote] = React.useState("");
  const [versionBusy, setVersionBusy] = React.useState(false);
  const [restoreTarget, setRestoreTarget] = React.useState<ProjectVersion | null>(null);
  const [trashOpen, setTrashOpen] = React.useState(false);

  React.useEffect(() => {
    return subscribeProject(
      id,
      (p) => {
        setProject(p);
        // 사용자가 편집 중이 아닐 때만 원격 변경을 폼에 반영(편집 내용 보호)
        if (p && !dirtyRef.current) setForm(snapshotToInput(pickVersioned(p)));
      },
      (e) => setLoadError(describeError(e).message),
    );
  }, [id]);

  const loadVersions = React.useCallback(async () => {
    try {
      setVersions(await listVersions(profile.orgId, id));
    } catch (e) {
      notifyError(e, "버전 이력 조회 실패");
      setVersions([]);
    }
  }, [profile.orgId, id]);

  React.useEffect(() => {
    // 버전 수가 바뀌면 이력을 다시 읽는다(외부 시스템 조회)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (project) void loadVersions();
  }, [project?.versionCount, loadVersions]); // eslint-disable-line react-hooks/exhaustive-deps

  const canEdit = Boolean(project) && (can("project.updateAny") || (can("project.updateOwn") && project?.ownerId === profile.uid));
  const canReview = can("project.review");

  // 자동 저장 (디바운스)
  React.useEffect(() => {
    if (!form || !dirtyRef.current || !canEdit || project?.deleted) return;
    const t = setTimeout(async () => {
      if (!form.name.trim()) {
        setSave({ kind: "error", message: "프로젝트명은 비워둘 수 없습니다." });
        return;
      }
      setSave({ kind: "saving" });
      try {
        await updateProject(profile, id, form);
        dirtyRef.current = false;
        setSave({ kind: "saved", at: new Date() });
      } catch (e) {
        const d = describeError(e);
        setSave({ kind: "error", message: d.hint ? `${d.message} (${d.hint})` : d.message });
      }
    }, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [form, canEdit, id, profile, project?.deleted]);

  // 저장되지 않은 변경이 있으면 이탈 경고
  React.useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, []);

  if (loadError) return <EmptyState title="프로젝트를 불러오지 못했습니다." description={loadError} action={<Button asChild variant="outline"><Link href="/projects">목록으로</Link></Button>} />;
  if (project === undefined || (project && !form)) return <Skeleton className="h-[480px] w-full" />;
  if (project === null) return <EmptyState title="프로젝트를 찾을 수 없습니다." description="삭제되었거나 접근 권한이 없습니다." action={<Button asChild variant="outline"><Link href="/projects">목록으로</Link></Button>} />;

  const onChange = (v: ProjectInput) => {
    dirtyRef.current = true;
    setForm(v);
  };

  const doSaveVersion = async () => {
    setVersionBusy(true);
    try {
      if (dirtyRef.current && form) {
        await updateProject(profile, id, form);
        dirtyRef.current = false;
      }
      // 최신 저장 상태 기준으로 스냅샷
      await saveVersion(profile, { ...project, ...(form ? { ...form } : {}) } as unknown as Project, versionNote || "수동 저장");
      setVersionDialog(false);
      setVersionNote("");
      notifySuccess("현재 상태를 새 버전으로 저장했습니다.");
    } catch (e) {
      notifyError(e, "버전 저장 실패");
    } finally {
      setVersionBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <Button asChild variant="ghost" size="icon" aria-label="목록으로">
          <Link href="/projects">
            <ArrowLeft />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-xl font-bold" data-testid="project-title">{project.name}</h1>
            <StatusBadge status={project.status} />
            {project.deleted && <span className="text-sm text-destructive">휴지통에 있음</span>}
          </div>
          <p className="text-xs text-muted-foreground">
            {labelOf(CONTENT_TYPES, project.contentType)} · 작성자 {project.ownerName} · 최초 생성 {formatDate(project.createdAt, true)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SaveIndicator state={save} editable={canEdit && !project.deleted} />
          {(STUDIO_CONTENT_TYPES as readonly string[]).includes(project.contentType) && !project.deleted && <OpenStudioButton project={project} canEdit={canEdit && can("ai.generate")} />}
          {canEdit && !project.deleted && (
            <Button variant="outline" onClick={() => setVersionDialog(true)} data-testid="save-version">
              <Save /> 버전 저장
            </Button>
          )}
          {can("project.create") && (
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  const nid = await duplicateProject(profile, project);
                  notifySuccess("복제했습니다.");
                  router.push(`/projects/${nid}`);
                } catch (e) {
                  notifyError(e);
                }
              }}
            >
              <Copy /> 복제
            </Button>
          )}
          {canEdit && can("project.trash") && !project.deleted && (
            <Button variant="outline" className="text-destructive" onClick={() => setTrashOpen(true)}>
              <Trash2 /> 휴지통
            </Button>
          )}
        </div>
      </div>
      <SourceBanner project={project} canEdit={canEdit && !project.deleted} />

      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <Card>
          <CardHeader>
            <CardTitle>기본 정보</CardTitle>
            <CardDescription>
              {canEdit ? "입력 내용은 자동 저장됩니다. 중요한 시점에는 '버전 저장'으로 복원 지점을 남기세요." : "열람 전용입니다. 수정 권한이 없습니다."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {form && (
              <ProjectFields
                value={form}
                onChange={onChange}
                brands={brands.data}
                canApprove={can("project.approve")}
                readOnly={!canEdit || project.deleted}
              />
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          {!project.deleted && <AiReviewPanel project={project} />}
          {canReview && !project.deleted && <ReviewPanel project={project} />}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <History className="size-4" /> 버전 이력
              </CardTitle>
              <CardDescription>복원 시 현재 상태가 자동 백업된 후 선택한 버전으로 되돌립니다.</CardDescription>
            </CardHeader>
            <CardContent>
              {versions === null ? (
                <Skeleton className="h-20 w-full" />
              ) : versions.length === 0 ? (
                <p className="text-sm text-muted-foreground">저장된 버전이 없습니다.</p>
              ) : (
                <ul className="flex flex-col divide-y text-sm" data-testid="version-list">
                  {versions.map((v) => (
                    <li key={v.id} className="flex items-center gap-2 py-2">
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">v{v.versionNo}</span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate">{v.note || "-"}</div>
                        <div className="text-xs text-muted-foreground">
                          {formatDate(v.createdAt, true)} · {v.createdByName}
                        </div>
                      </div>
                      {canEdit && !project.deleted && (
                        <Button size="sm" variant="ghost" onClick={() => setRestoreTarget(v)} aria-label={`v${v.versionNo} 복원`}>
                          <RotateCcw /> 복원
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>제작 정보</CardTitle>
            </CardHeader>
            <CardContent className="text-sm">
              <dl className="grid grid-cols-[96px_1fr] gap-y-2">
                <dt className="text-muted-foreground">최종 수정</dt>
                <dd>{formatDate(project.updatedAt, true)}</dd>
                <dt className="text-muted-foreground">버전 수</dt>
                <dd>{project.versionCount ?? 0}</dd>
                <dt className="text-muted-foreground">원본 연결</dt>
                <dd className="flex items-center gap-1">
                  {project.sourceRef ? (
                    <>
                      <Link2 className="size-3.5" /> {project.sourceRef.kind === "accidentCase" ? "재해사례" : "주제"} {project.sourceRef.id}
                    </>
                  ) : (
                    "-"
                  )}
                </dd>
                <dt className="text-muted-foreground">AI 생성 이력</dt>
                <dd className="text-muted-foreground">웹툰 제작소(2단계)부터 기록됩니다.</dd>
                <dt className="text-muted-foreground">게시 URL</dt>
                <dd className="truncate">
                  {project.publishedUrl ? (
                    <a href={project.publishedUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                      {project.publishedUrl}
                    </a>
                  ) : (
                    "-"
                  )}
                </dd>
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog open={versionDialog} onOpenChange={setVersionDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>버전 저장</DialogTitle>
            <DialogDescription>현재 상태를 v{(project.versionCount ?? 0) + 1}로 저장합니다.</DialogDescription>
          </DialogHeader>
          <Field label="버전 메모" htmlFor="v-note">
            <Input id="v-note" value={versionNote} onChange={(e) => setVersionNote(e.target.value)} maxLength={200} placeholder="예: 1차 검토 반영" />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVersionDialog(false)}>
              취소
            </Button>
            <Button onClick={doSaveVersion} disabled={versionBusy} data-testid="confirm-save-version">
              {versionBusy && <Loader2 className="animate-spin" />}
              저장
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        onOpenChange={(o) => !o && setRestoreTarget(null)}
        title={`v${restoreTarget?.versionNo}(으)로 복원할까요?`}
        description="현재 상태는 자동으로 새 버전에 백업된 후 복원됩니다."
        confirmLabel="복원"
        onConfirm={async () => {
          if (!restoreTarget) return;
          try {
            dirtyRef.current = false;
            await restoreVersion(profile, id, restoreTarget);
            notifySuccess(`v${restoreTarget.versionNo}(으)로 복원했습니다.`);
          } catch (e) {
            notifyError(e, "복원 실패");
          }
        }}
      />
      <ConfirmDialog
        open={trashOpen}
        onOpenChange={setTrashOpen}
        title="휴지통으로 이동할까요?"
        description="휴지통에서 언제든 복원할 수 있습니다."
        confirmLabel="이동"
        destructive
        onConfirm={async () => {
          try {
            await trashProject(profile, id);
            notifySuccess("휴지통으로 이동했습니다.");
            router.push("/projects");
          } catch (e) {
            notifyError(e);
          }
        }}
      />
    </div>
  );
}

function SaveIndicator({ state, editable }: { state: SaveState; editable: boolean }) {
  if (!editable) return null;
  const base = "flex items-center gap-1.5 text-xs";
  switch (state.kind) {
    case "saving":
      return (
        <span className={`${base} text-muted-foreground`} data-testid="save-state">
          <Loader2 className="size-3.5 animate-spin" /> 저장 중...
        </span>
      );
    case "saved":
      return (
        <span className={`${base} text-success`} data-testid="save-state">
          <CheckCircle2 className="size-3.5" /> 자동 저장됨 {state.at.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
        </span>
      );
    case "error":
      return (
        <span className={`${base} max-w-72 text-destructive`} title={state.message} data-testid="save-state">
          <CloudOff className="size-3.5 shrink-0" /> <span className="truncate">저장 실패: {state.message}</span>
        </span>
      );
    default:
      return (
        <span className={`${base} text-muted-foreground`} data-testid="save-state">
          <CheckCircle2 className="size-3.5" /> 자동 저장 켜짐
        </span>
      );
  }
}

function ReviewPanel({ project }: { project: Project }) {
  const { profile, can } = useSession();
  const [note, setNote] = React.useState(project.reviewNote ?? "");
  const [busy, setBusy] = React.useState(false);

  const setStatus = async (status: Project["status"]) => {
    setBusy(true);
    try {
      await patchProject(profile, project.id, { status, reviewNote: note });
      notifySuccess(`상태를 '${labelOf(PROJECT_STATUSES, status)}'(으)로 변경했습니다.`);
    } catch (e) {
      notifyError(e, "상태 변경 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>검토 및 승인</CardTitle>
        <CardDescription>검토 의견을 남기고 상태를 변경합니다. AI 검토 결과는 참고용이며 승인 여부는 담당자가 결정합니다.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} placeholder="검토 의견" aria-label="검토 의견" />
        <div className="flex flex-wrap gap-2">
          {REVIEWER_STATUSES.map((s) => (
            <Button key={s} size="sm" variant={s === "revisionRequested" ? "outline" : "secondary"} disabled={busy} onClick={() => setStatus(s)}>
              {labelOf(PROJECT_STATUSES, s)}
            </Button>
          ))}
          {can("project.approve") && (
            <Button size="sm" disabled={busy} onClick={() => setStatus("approved")}>
              승인
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
