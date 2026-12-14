"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, ClipboardCheck, History, Inbox, Send, Sparkles, Undo2 } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useProjects } from "@/lib/data/hooks";
import { useApprovalRecords } from "@/lib/data/calendar";
import { actionLabel } from "@/lib/ops/workflow";
import { CONTENT_TYPES, labelOf, statusMeta, type ProjectStatus } from "@/lib/domain/constants";
import { formatDate, toDate } from "@/lib/utils";
import type { Project } from "@/lib/domain/types";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/projects/status-badge";
import { ReviewList } from "./review-pages";

const TABS = ["queue", "revision", "approved", "history", "ai"] as const;
type Tab = (typeof TABS)[number];

function daysSince(v: unknown): number | null {
  const d = toDate(v);
  return d ? Math.max(0, Math.floor((Date.now() - d.getTime()) / 86_400_000)) : null;
}

function ProjectQueue({ rows, empty, mineFirst }: { rows: Project[]; empty: string; mineFirst?: (p: Project) => boolean }) {
  const sorted = [...rows].sort((a, b) => Number(mineFirst?.(b) ?? 0) - Number(mineFirst?.(a) ?? 0) || (toDate(a.updatedAt)?.getTime() ?? 0) - (toDate(b.updatedAt)?.getTime() ?? 0));
  if (!sorted.length) return <EmptyState icon={Inbox} title={empty} />;
  return (
    <Card>
      <CardContent className="p-0">
        <ul className="divide-y" data-testid="review-queue">
          {sorted.map((p) => {
            const wait = daysSince(p.updatedAt);
            const due = toDate(p.dueDate);
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-2 p-3 text-sm" data-testid="queue-row">
                <StatusBadge status={p.status} />
                <Link href={`/projects/${p.id}`} className="font-medium hover:underline">{p.name}</Link>
                <Badge variant="outline">{labelOf(CONTENT_TYPES, p.contentType)}</Badge>
                {mineFirst?.(p) && <Badge>내 담당</Badge>}
                <span className="text-xs text-muted-foreground">작성 {p.ownerName} · 담당 {p.assigneeName || "-"} · 검토 {p.reviewerName || "-"} · 승인 {p.approverName || "-"}</span>
                <span className="ml-auto text-xs text-muted-foreground">
                  {due && `마감 ${formatDate(due)} · `}
                  {wait !== null && `${wait}일째`}
                </span>
                {p.reviewNote && <p className="w-full text-xs text-muted-foreground">의견: {p.reviewNote}</p>}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

/** 검토 및 승인 관리: 검토 대기·수정 요청·게시 대기 목록, 승인 이력, AI 검토 기록 */
export function ReviewCenter() {
  const { profile } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const raw = params.get("tab");
  const tab: Tab = params.get("project") ? "ai" : TABS.includes(raw as Tab) ? (raw as Tab) : "queue";
  const projects = useProjects(profile.orgId);
  const history = useApprovalRecords(profile.orgId, undefined, 200);
  const live = projects.data.filter((p) => !p.deleted);
  const by = (s: ProjectStatus[]) => live.filter((p) => s.includes(p.status));
  const me = profile.displayName;
  const queue = by(["reviewPending"]);
  const revision = by(["revisionRequested"]);
  const approved = by(["approved", "completed"]);

  return (
    <div className="space-y-4">
      <PageHeader title="검토 및 승인 관리" description="검토 요청 → 검토(수정 요청) → 승인 → 제작 완료 → 게시 완료. 상태 변경은 프로젝트 화면의 [검토 및 승인]에서 하며, 모든 변경은 승인 이력과 알림으로 남습니다." />
      <Tabs value={tab} onValueChange={(v) => router.replace(`/reviews?tab=${v}`, { scroll: false })}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="queue" data-testid="tab-queue"><ClipboardCheck /> 검토 대기 {queue.length}</TabsTrigger>
          <TabsTrigger value="revision" data-testid="tab-revision"><Undo2 /> 수정 요청 {revision.length}</TabsTrigger>
          <TabsTrigger value="approved" data-testid="tab-approved"><Send /> 승인·게시 대기 {approved.length}</TabsTrigger>
          <TabsTrigger value="history" data-testid="tab-history"><History /> 승인 이력</TabsTrigger>
          <TabsTrigger value="ai" data-testid="tab-ai"><Sparkles /> AI 검토 기록</TabsTrigger>
        </TabsList>
        <TabsContent value="queue">
          <ProjectQueue rows={queue} empty="검토 대기 중인 콘텐츠가 없습니다." mineFirst={(p) => Boolean(me) && (p.reviewerName === me || p.approverName === me)} />
        </TabsContent>
        <TabsContent value="revision">
          <ProjectQueue rows={revision} empty="수정 요청된 콘텐츠가 없습니다." mineFirst={(p) => p.ownerId === profile.uid || p.assigneeName === me} />
        </TabsContent>
        <TabsContent value="approved">
          <ProjectQueue rows={approved} empty="승인 후 게시를 기다리는 콘텐츠가 없습니다." />
        </TabsContent>
        <TabsContent value="history">
          <Card>
            <CardContent className="p-0">
              {history.data.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">승인 이력이 없습니다.</p>}
              <ul className="divide-y" data-testid="approval-log">
                {history.data.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 p-3 text-sm">
                    <Badge variant={r.action === "approve" ? "success" : r.action === "requestRevision" ? "destructive" : "outline"}>{actionLabel(r.action)}</Badge>
                    <Link href={`/projects/${r.projectId}`} className="font-medium hover:underline">{r.projectName}</Link>
                    <span className="text-xs text-muted-foreground">
                      {statusMeta(r.from).label} <ArrowRight className="inline size-3" /> {statusMeta(r.to).label} · {r.userName}
                    </span>
                    <span className="ml-auto text-xs text-muted-foreground">{formatDate(r.createdAt, true)}</span>
                    {r.note && <p className="w-full whitespace-pre-wrap text-xs">{r.note}</p>}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="ai">
          <ReviewList embedded />
        </TabsContent>
      </Tabs>
    </div>
  );
}
