"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArchiveRestore,
  Copy,
  FolderOpen,
  History,
  MoreHorizontal,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useProjects } from "@/lib/data/hooks";
import { deleteProjectPermanently, duplicateProject, patchProject, restoreProject, trashProject } from "@/lib/data/projects";
import { CONTENT_TYPES, PROJECT_STATUSES, labelOf, ACCIDENT_TYPES, INDUSTRIES, type ContentType } from "@/lib/domain/constants";
import type { Project } from "@/lib/domain/types";
import { notifyError, notifySuccess } from "@/lib/notify";
import { formatDate, cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { StatusBadge } from "@/components/projects/status-badge";
import { NewProjectDialog } from "@/components/projects/new-project-dialog";
import { ContentTypeIcon } from "@/components/projects/content-type-icon";

type View = "all" | "favorite" | "trash";

export function ProjectsView() {
  const { profile, can } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const { data, loading, error } = useProjects(profile.orgId);

  const [view, setView] = React.useState<View>((params.get("view") as View) || "all");
  const [q, setQ] = React.useState(params.get("q") ?? "");
  const [status, setStatus] = React.useState(params.get("status") ?? "");
  const [type, setType] = React.useState(params.get("type") ?? "");
  const [tag, setTag] = React.useState(params.get("tag") ?? "");
  const newParam = params.get("new");
  const [newOpen, setNewOpen] = React.useState(Boolean(newParam));
  const [confirm, setConfirm] = React.useState<{ kind: "trash" | "delete"; project: Project } | null>(null);

  // 페이지가 Activity로 유지된 상태에서 다른 링크(?new=, ?status=)로 다시 진입하면 URL 값을 반영
  const statusParam = params.get("status");
  const typeParam = params.get("type");
  React.useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    if (newParam) setNewOpen(true);
    if (statusParam !== null) setStatus(statusParam);
    if (typeParam !== null) setType(typeParam);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [newParam, statusParam, typeParam]);

  const filtered = React.useMemo(() => {
    const needle = q.trim().toLowerCase();
    const statusSet = status ? new Set(status.split(",")) : null;
    return data.filter((p) => {
      if (view === "trash" ? !p.deleted : p.deleted) return false;
      if (view === "favorite" && !p.favorite) return false;
      if (statusSet && !statusSet.has(p.status)) return false;
      if (type && p.contentType !== type) return false;
      if (tag && !(p.tags ?? []).includes(tag)) return false;
      if (!needle) return true;
      return [p.name, p.title, p.topic, p.description, ...(p.tags ?? [])].some((s) => s?.toLowerCase().includes(needle));
    });
  }, [data, view, q, status, type, tag]);

  const trashCount = data.filter((p) => p.deleted).length;

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      notifySuccess(ok);
    } catch (e) {
      notifyError(e);
    }
  };

  const canEdit = (p: Project) => can("project.updateAny") || (can("project.updateOwn") && p.ownerId === profile.uid);

  return (
    <div>
      <PageHeader
        title="콘텐츠 제작 이력"
        description="모든 콘텐츠를 프로젝트 단위로 관리합니다. 검색·필터·태그·즐겨찾기·휴지통·버전 복원을 지원합니다."
        actions={
          can("project.create") && (
            <Button onClick={() => setNewOpen(true)} data-testid="new-project">
              <Plus /> 새 프로젝트
            </Button>
          )
        }
      />

      <Card className="mb-4 p-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <Tabs value={view} onValueChange={(v) => setView(v as View)}>
            <TabsList>
              <TabsTrigger value="all">전체</TabsTrigger>
              <TabsTrigger value="favorite">
                <Star /> 즐겨찾기
              </TabsTrigger>
              <TabsTrigger value="trash">
                <Trash2 /> 휴지통{trashCount > 0 && ` (${trashCount})`}
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="프로젝트명, 제목, 주제, 태그 검색" className="pl-8" aria-label="검색" />
          </div>
          <NativeSelect
            className="lg:w-40"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            options={[
              ...PROJECT_STATUSES,
              ...(status.includes(",") ? [{ value: status, label: "선택한 상태 묶음" }] : []),
            ]}
            placeholder="모든 상태"
            aria-label="상태 필터"
          />
          <NativeSelect className="lg:w-40" value={type} onChange={(e) => setType(e.target.value)} options={CONTENT_TYPES} placeholder="모든 유형" aria-label="유형 필터" />
        </div>
        {tag && (
          <div className="mt-2 flex items-center gap-2 text-sm">
            태그 필터:
            <Badge>
              #{tag}
              <button type="button" onClick={() => setTag("")} aria-label="태그 필터 해제" className="cursor-pointer">
                <X className="size-3" />
              </button>
            </Badge>
          </div>
        )}
      </Card>

      {error ? (
        <EmptyState icon={FolderOpen} title="프로젝트를 불러오지 못했습니다." description={String((error as Error).message ?? error)} />
      ) : loading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={view === "trash" ? Trash2 : FolderOpen}
          title={view === "trash" ? "휴지통이 비어 있습니다." : data.length === 0 ? "아직 프로젝트가 없습니다." : "조건에 맞는 프로젝트가 없습니다."}
          description={view !== "trash" && data.length === 0 ? "새 프로젝트를 만들어 콘텐츠 제작을 시작하세요." : undefined}
          action={
            view !== "trash" && data.length === 0 && can("project.create") ? (
              <Button onClick={() => setNewOpen(true)}>
                <Plus /> 새 프로젝트
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card className="divide-y overflow-hidden" data-testid="project-list">
          {filtered.map((p) => {
            return (
              <div key={p.id} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40" data-testid="project-row">
                <button
                  type="button"
                  aria-label={p.favorite ? "즐겨찾기 해제" : "즐겨찾기"}
                  disabled={!canEdit(p) || p.deleted}
                  onClick={() => act(() => patchProject(profile, p.id, { favorite: !p.favorite }), p.favorite ? "즐겨찾기를 해제했습니다." : "즐겨찾기에 추가했습니다.")}
                  className="cursor-pointer disabled:cursor-default"
                >
                  <Star className={cn("size-4", p.favorite ? "fill-warning text-warning" : "text-muted-foreground")} />
                </button>
                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <ContentTypeIcon type={p.contentType} className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {p.deleted ? (
                      <span className="truncate font-medium text-muted-foreground">{p.name}</span>
                    ) : (
                      <Link href={`/projects/${p.id}`} className="truncate font-medium hover:underline">
                        {p.name}
                      </Link>
                    )}
                    <StatusBadge status={p.status} />
                    {p.versionCount > 0 && (
                      <span className="flex items-center gap-0.5 text-xs text-muted-foreground">
                        <History className="size-3" />v{p.versionCount}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>{labelOf(CONTENT_TYPES, p.contentType)}</span>
                    {p.industry && <span>{labelOf(INDUSTRIES, p.industry)}</span>}
                    {p.accidentType && <span>{labelOf(ACCIDENT_TYPES, p.accidentType)}</span>}
                    <span>수정 {formatDate(p.updatedAt, true)}</span>
                    <span className="hidden md:inline">작성 {p.ownerName}</span>
                    {(p.tags ?? []).slice(0, 4).map((t) => (
                      <button key={t} type="button" className="text-primary hover:underline cursor-pointer" onClick={() => setTag(t)}>
                        #{t}
                      </button>
                    ))}
                  </div>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label="작업 메뉴">
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {!p.deleted && (
                      <>
                        <DropdownMenuItem onClick={() => router.push(`/projects/${p.id}`)}>
                          <FolderOpen /> 열기
                        </DropdownMenuItem>
                        {can("project.create") && (
                          <DropdownMenuItem
                            onClick={() =>
                              act(async () => {
                                const id = await duplicateProject(profile, p);
                                router.push(`/projects/${id}`);
                              }, "프로젝트를 복제했습니다.")
                            }
                          >
                            <Copy /> 복제하여 새로 만들기
                          </DropdownMenuItem>
                        )}
                        {canEdit(p) && can("project.trash") && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setConfirm({ kind: "trash", project: p })}>
                              <Trash2 /> 휴지통으로 이동
                            </DropdownMenuItem>
                          </>
                        )}
                      </>
                    )}
                    {p.deleted && (
                      <>
                        {canEdit(p) && (
                          <DropdownMenuItem onClick={() => act(() => restoreProject(profile, p.id), "프로젝트를 복원했습니다.")}>
                            <ArchiveRestore /> 복원
                          </DropdownMenuItem>
                        )}
                        {can("project.deletePermanent") && (
                          <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setConfirm({ kind: "delete", project: p })}>
                            <Trash2 /> 영구 삭제
                          </DropdownMenuItem>
                        )}
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            );
          })}
        </Card>
      )}

      <p className="mt-3 text-xs text-muted-foreground">
        {filtered.length}건 표시 · 전체 {data.length - trashCount}건
      </p>

      <NewProjectDialog
        open={newOpen}
        onOpenChange={(o) => {
          setNewOpen(o);
          if (!o && newParam) router.replace("/projects");
        }}
        presetType={(newParam as ContentType) || undefined}
      />
      <ConfirmDialog
        open={confirm?.kind === "trash"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="휴지통으로 이동할까요?"
        description={`'${confirm?.project.name}' 프로젝트를 휴지통으로 이동합니다. 휴지통에서 복원할 수 있습니다.`}
        confirmLabel="이동"
        destructive
        onConfirm={async () => {
          if (confirm) await act(() => trashProject(profile, confirm.project.id), "휴지통으로 이동했습니다.");
        }}
      />
      <ConfirmDialog
        open={confirm?.kind === "delete"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="영구 삭제할까요?"
        description={`'${confirm?.project.name}' 프로젝트와 모든 버전 이력이 영구 삭제되며 복구할 수 없습니다.`}
        confirmLabel="영구 삭제"
        destructive
        onConfirm={async () => {
          if (confirm) await act(() => deleteProjectPermanently(profile, confirm.project.id), "영구 삭제했습니다.");
        }}
      />
    </div>
  );
}
