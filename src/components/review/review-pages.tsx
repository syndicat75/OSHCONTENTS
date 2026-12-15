"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { ArrowLeft, ClipboardCheck } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useDocument, useReviewRecords } from "@/lib/data/knowledge";
import { formatDate } from "@/lib/utils";
import { REVIEW_DISCLAIMER, type ReviewRecord } from "@/lib/domain/safety";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ReviewDisclaimer, ReviewResult, VerdictBadge } from "./ai-review";

const KIND_LABEL: Record<string, string> = { webtoon: "웹툰", poster: "포스터", cardnews: "카드뉴스", publishing: "게시자료" };

export function ReviewList({ embedded = false }: { embedded?: boolean }) {
  const { profile } = useSession();
  const params = useSearchParams();
  const projectId = params.get("project");
  const { data, loading } = useReviewRecords(profile.orgId);
  const rows = projectId ? data.filter((r) => r.projectId === projectId) : data;
  return (
    <div className="space-y-6">
      {!embedded && <PageHeader title="AI 콘텐츠 검토" description="프로젝트 화면에서 실행한 AI 검토 기록입니다. 새 검토는 각 프로젝트 상세 화면에서 실행하세요." />}
      <ReviewDisclaimer text={REVIEW_DISCLAIMER} />
      {loading ? (
        <Skeleton className="h-40 w-full" />
      ) : rows.length === 0 ? (
        <EmptyState icon={ClipboardCheck} title="검토 기록이 없습니다." description="프로젝트 상세 화면의 'AI 검토 실행'으로 검토를 시작하세요." action={<Button asChild variant="outline"><Link href="/projects">프로젝트로</Link></Button>} />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y" data-testid="review-list">
              {rows.map((r) => {
                const open = r.items.filter((i) => i.verdict !== "ok" && (r.decisions?.[i.key]?.value ?? "open") === "open").length;
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 p-3 text-sm" data-testid="review-row">
                    <VerdictBadge verdict={r.overall} />
                    <Link href={`/reviews/${r.id}`} className="font-medium hover:underline">
                      [{KIND_LABEL[r.target.kind] ?? r.target.kind}] {r.target.title}
                    </Link>
                    <span className="text-xs text-muted-foreground">미처리 {open}건</span>
                    <span className="ml-auto text-xs text-muted-foreground">
                      {r.createdByName} · {formatDate(r.createdAt, true)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function ReviewDetail() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error } = useDocument<ReviewRecord>("reviewRecords", id);
  if (loading) return <Skeleton className="h-96 w-full" />;
  if (error || !data) return <EmptyState icon={ClipboardCheck} title="검토 기록을 찾을 수 없습니다." action={<Button asChild variant="outline"><Link href="/reviews">목록으로</Link></Button>} />;
  return (
    <div className="space-y-6">
      <PageHeader
        title={`AI 검토: ${data.target.title}`}
        description={`${KIND_LABEL[data.target.kind] ?? data.target.kind} · AI는 콘텐츠를 자동 수정하지 않습니다. 제작 화면에서 직접 수정한 뒤 처리 상태를 기록하세요.`}
        actions={
          <>
            <Button variant="ghost" asChild>
              <Link href="/reviews">
                <ArrowLeft /> 목록
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/projects/${data.projectId}`}>프로젝트 열기</Link>
            </Button>
          </>
        }
      />
      <ReviewResult record={data} />
    </div>
  );
}
