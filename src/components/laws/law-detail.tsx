"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, History, Loader2, Pencil, RefreshCw, Scale, Trash2 } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { apiFetch } from "@/lib/api-client";
import { trashKnowledge, useDocument } from "@/lib/data/knowledge";
import { notifyError, notifySuccess } from "@/lib/notify";
import { INDUSTRIES, labelOf } from "@/lib/domain/constants";
import { diffWords, LAW_TYPES, OBLIGATIONS, type LegalReference } from "@/lib/domain/safety";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DiffView, SourceInfo, UnverifiedWarning, VerificationBadge, VerifyActions } from "@/components/knowledge/shared";
import { LawFormDialog } from "./law-form";

interface CheckResult {
  changed: boolean;
  missing: boolean;
  before: string;
  after: string;
  effectiveAt: string;
  lawEffectiveAt: string;
}

export function LawDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: l, loading, error } = useDocument<LegalReference>("legalReferences", id);
  if (loading) return <Skeleton className="h-96 w-full" />;
  if (error || !l || l.deleted)
    return <EmptyState icon={Scale} title="법령을 찾을 수 없습니다." description="삭제되었거나 접근 권한이 없습니다." action={<Button asChild variant="outline"><Link href="/laws">목록으로</Link></Button>} />;
  return <Detail l={l} />;
}

function Detail({ l }: { l: LegalReference }) {
  const { profile, can } = useSession();
  const router = useRouter();
  const [edit, setEdit] = React.useState(false);
  const [trash, setTrash] = React.useState(false);
  const [check, setCheck] = React.useState<CheckResult | null>(null);
  const [busy, setBusy] = React.useState<"check" | "apply" | null>(null);
  const [compare, setCompare] = React.useState<number | null>(null);
  const canEdit = can("knowledge.edit") && (l.ownerId === profile.uid || can("project.updateAny"));
  const canCheck = can("knowledge.edit") || can("knowledge.verify");

  const runCheck = async (apply: boolean) => {
    setBusy(apply ? "apply" : "check");
    try {
      const r = await apiFetch<CheckResult>(`/api/laws/${l.id}/check`, { method: "POST", json: { apply } });
      if (apply) {
        notifySuccess(r.missing ? "현행 법령에서 조문을 찾을 수 없어 '개정·폐지됨'으로 표시했습니다." : r.changed ? "개정 원문을 반영했습니다. 이전 원문은 개정 이력에 보관했습니다." : "현행 원문과 일치합니다. 최종 검증일을 갱신했습니다.");
        setCheck(null);
      } else setCheck(r);
    } catch (e) {
      notifyError(e, "개정사항 확인 실패");
    } finally {
      setBusy(null);
    }
  };

  const revs = l.revisions ?? [];
  const cmpBase = compare !== null ? revs[compare] : null;
  const cmpNext = compare !== null ? (revs[compare + 1]?.text ?? l.text) : "";

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${l.lawName} ${l.article}`.trim()}
        description={l.articleTitle}
        actions={
          <>
            <Button variant="ghost" asChild>
              <Link href="/laws">
                <ArrowLeft /> 목록
              </Link>
            </Button>
            {l.api && canCheck && (
              <Button variant="outline" onClick={() => runCheck(false)} disabled={Boolean(busy)} data-testid="law-check">
                {busy === "check" ? <Loader2 className="animate-spin" /> : <RefreshCw />} 개정사항 확인
              </Button>
            )}
            {canEdit && (
              <Button variant="outline" onClick={() => setEdit(true)} data-testid="edit-law">
                <Pencil /> 수정
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <UnverifiedWarning source={l.source} what="법령 정보" />
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                원문 <VerificationBadge source={l.source} />
                <Badge variant={l.obligation === "mandatory" ? "default" : "secondary"}>{labelOf(OBLIGATIONS, l.obligation)}</Badge>
                <Badge variant="outline">{labelOf(LAW_TYPES, l.lawType)}</Badge>
              </CardTitle>
              <CardDescription>
                시행일 {l.source.effectiveAt || "미상"}
                {(l.industries ?? []).length > 0 && ` · 업종: ${l.industries.map((i) => labelOf(INDUSTRIES, i)).join(", ")}`}
                {(l.keywords ?? []).length > 0 && ` · 키워드: ${l.keywords.join(", ")}`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="whitespace-pre-wrap text-sm leading-relaxed" data-testid="law-text">
                {l.text || <span className="text-muted-foreground">원문이 없습니다.</span>}
              </p>
              {l.summary && (
                <div className="mt-4 rounded-md bg-muted/50 p-3 text-sm">
                  <b>쉬운 설명</b>
                  <p className="mt-1 whitespace-pre-wrap">{l.summary}</p>
                </div>
              )}
            </CardContent>
          </Card>
          <Card data-testid="law-revisions">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <History className="size-4" /> 개정 이력 · 전후 비교
              </CardTitle>
              <CardDescription>원문이 바뀔 때마다 이전 원문을 보관합니다(최근 20개).</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {!revs.length && <p className="text-sm text-muted-foreground">아직 개정 이력이 없습니다.</p>}
              {revs
                .map((r, i) => ({ r, i }))
                .reverse()
                .map(({ r, i }) => (
                  <div key={i} className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm">
                    <span>
                      {r.at} 보관 · 당시 시행일 {r.effectiveAt || "미상"} · {r.by}
                      {r.note && <span className="text-muted-foreground"> — {r.note}</span>}
                    </span>
                    <Button size="sm" variant="outline" onClick={() => setCompare(compare === i ? null : i)} data-testid="compare-revision">
                      {compare === i ? "닫기" : "다음 원문과 비교"}
                    </Button>
                  </div>
                ))}
              {cmpBase && (
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">
                    <del className="bg-destructive/15 px-1 text-destructive">삭제</del> <ins className="bg-success/20 px-1 no-underline">추가</ins> — {cmpBase.at} 보관 원문 → {compare === revs.length - 1 ? "현재 원문" : "다음 원문"}
                  </p>
                  <DiffView parts={diffWords(cmpBase.text, cmpNext)} />
                </div>
              )}
            </CardContent>
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">출처·검증</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <SourceInfo source={l.source} />
              <VerifyActions col="legalReferences" id={l.id} source={l.source} />
              {canEdit && (
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setTrash(true)} data-testid="trash-law">
                  <Trash2 /> 삭제
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
      {edit && <LawFormDialog open={edit} onOpenChange={setEdit} existing={l} />}
      <Dialog open={Boolean(check)} onOpenChange={(o) => !o && setCheck(null)}>
        <DialogContent className="max-w-3xl" data-testid="law-check-result">
          <DialogHeader>
            <DialogTitle>{check?.missing ? "현행 법령에서 조문을 찾을 수 없습니다" : check?.changed ? "개정된 내용이 있습니다" : "현행 원문과 같습니다"}</DialogTitle>
            <DialogDescription>
              국가법령정보센터 현행 법령(시행 {check?.lawEffectiveAt}) 기준입니다. {check?.changed ? "반영하면 현재 원문은 개정 이력으로 보관됩니다." : "확인 결과를 반영하면 최종 검증일이 갱신됩니다."}
            </DialogDescription>
          </DialogHeader>
          {check && check.changed && !check.missing && <DiffView parts={diffWords(check.before, check.after)} testId="law-check-diff" />}
          {check?.missing && <p className="text-sm">조문이 삭제·이동되었을 수 있습니다. 반영하면 “개정·폐지됨”으로 표시됩니다.</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setCheck(null)}>
              닫기
            </Button>
            <Button onClick={() => runCheck(true)} disabled={busy === "apply"} data-testid="law-check-apply">
              {busy === "apply" && <Loader2 className="animate-spin" />} {check?.changed ? "개정 내용 반영" : "확인 결과 기록"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={trash}
        onOpenChange={setTrash}
        title="법령을 삭제할까요?"
        description="목록에서 사라집니다. 이 법령을 참고한 콘텐츠는 바뀌지 않습니다."
        destructive
        confirmLabel="삭제"
        onConfirm={async () => {
          try {
            await trashKnowledge(profile, "legalReferences", l.id);
            notifySuccess("삭제했습니다.");
            router.push("/laws");
          } catch (e) {
            notifyError(e, "삭제 실패");
          }
        }}
      />
    </div>
  );
}
