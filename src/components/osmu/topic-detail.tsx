"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertTriangle, BookImage, BookOpen, GraduationCap, ListChecks, MessagesSquare, ChevronLeft, GalleryHorizontalEnd, Globe, History, Image as ImageIcon, Loader2, Save, Shuffle, Trash2 } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { acknowledgeSourceUpdate, pickTopicFields, topicSourceRef, trashTopic, updateTopic, useLinkedProjects, useTopic } from "@/lib/data/topics";
import { createWebtoon, DEFAULT_BASICS } from "@/lib/data/webtoon";
import { notifyError, notifySuccess } from "@/lib/notify";
import { changedTopicFields, needsSourceUpdate, TOPIC_FIELD_LABELS, topicContext, type SourceTopic, type TopicFields } from "@/lib/domain/content";
import { CONTENT_TYPES, labelOf } from "@/lib/domain/constants";
import type { Project } from "@/lib/domain/types";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { TopicFieldsForm, usePiiGate, validateTopic } from "./topic-form";

export function TopicDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: t, loading, error } = useTopic(id);
  if (loading) return <Skeleton className="h-96 w-full" />;
  if (error || !t || t.deleted)
    return <EmptyState icon={Shuffle} title="원소스를 찾을 수 없습니다." description="삭제되었거나 접근 권한이 없습니다." action={<Button asChild variant="outline"><Link href="/osmu">목록으로</Link></Button>} />;
  return <Detail t={t} />;
}

type Episode = "case" | "rules";

function Detail({ t }: { t: SourceTopic }) {
  const { profile, can } = useSession();
  const router = useRouter();
  const linked = useLinkedProjects(profile.orgId, t.id);
  const [v, setV] = React.useState<TopicFields>(() => pickTopicFields(t));
  const [base, setBase] = React.useState<{ version: number; fields: TopicFields }>(() => ({ version: t.version, fields: pickTopicFields(t) }));
  const [note, setNote] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [creating, setCreating] = React.useState<Episode | null>(null);
  const [delOpen, setDelOpen] = React.useState(false);
  const pii = usePiiGate();
  const canEdit = t.ownerId === profile.uid || can("project.updateAny");
  const canCreate = can("project.create");
  // 원본이 새 버전이 되면(본인 저장·다른 사용자 수정) 폼을 최신으로 맞춤
  if (t.version !== base.version) {
    const fields = pickTopicFields(t);
    // 저장하지 않은 수정이 없을 때만 폼을 최신 원본으로 교체
    if (!changedTopicFields(base.fields, v).length || changedTopicFields(fields, v).length === 0) setV(fields);
    setBase({ version: t.version, fields });
  }
  const changed = changedTopicFields(pickTopicFields(t), v);

  const save = async () => {
    const e = validateTopic(v);
    setErrors(e);
    if (Object.keys(e).length) return;
    const checked = await pii.check(v);
    if (!checked) return;
    setSaving(true);
    try {
      const r = await updateTopic(profile, t, checked, note || "내용 수정");
      if (!r.changed.length) notifySuccess("바뀐 내용이 없습니다.");
      else {
        notifySuccess(`원본을 v${r.version}로 저장했습니다.`, linked.data.length ? `연결된 결과물 ${linked.data.length}건에 '변경 확인 필요'가 표시됩니다. 결과물은 자동으로 바뀌지 않습니다.` : undefined);
        setNote("");
      }
    } catch (err) {
      notifyError(err, "저장 실패");
    } finally {
      setSaving(false);
    }
  };

  const makeWebtoon = async (ep: Episode) => {
    setCreating(ep);
    try {
      const title = `${t.title} — ${ep === "case" ? "사고 발생편" : "핵심 안전수칙편"}`;
      const id = await createWebtoon(
        profile,
        {
          ...DEFAULT_BASICS,
          title,
          topic: t.topic,
          purpose: ep === "case" ? "사고가 어떻게 발생하는지와 그 원인을 보여 주어 경각심을 높인다" : "올바른 작업방법과 핵심 안전수칙을 쉽게 익히게 한다",
          industry: t.industry,
          accidentType: t.accidentType,
          tone: t.keyMessage,
        },
        {
          sourceRef: topicSourceRef(t),
          sources: {
            text: topicContext(t),
            anonymized: true,
            confirmedAt: new Date().toISOString(),
            confirmedBy: profile.uid,
            analysis: { summary: t.summary || t.topic, hazards: t.hazards, causes: t.causes, preventions: t.preventions, keyMessage: t.keyMessage, unverified: t.laws.map((l) => `참고 법령(원문 확인 필요): ${l}`) },
          },
        },
      );
      notifySuccess("원소스로 웹툰을 만들었습니다.", "원소스 내용이 자료·분석 단계에 미리 채워져 있습니다.");
      router.push(`/webtoon/${id}`);
    } catch (e) {
      notifyError(e, "웹툰 만들기 실패");
    } finally {
      setCreating(null);
    }
  };

  const outdatedCount = linked.data.filter((p) => needsSourceUpdate(p.sourceRef, t)).length;

  return (
    <div className="space-y-6">
      <Link href="/osmu" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> 원소스 목록
      </Link>
      <PageHeader
        title={t.title}
        description={`${t.topic} · 버전 v${t.version} · ${t.ownerName}`}
        actions={
          canEdit ? (
            <Button variant="ghost" onClick={() => setDelOpen(true)} data-testid="trash-topic">
              <Trash2 /> 삭제
            </Button>
          ) : null
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>이 원소스로 만들기</CardTitle>
          <CardDescription>만든 결과물은 이 원소스에 연결되어 독립적으로 관리됩니다. 원소스를 고치면 결과물에 &lsquo;변경 확인 필요&rsquo;만 표시됩니다.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" data-testid="osmu-create">
          <Button variant="outline" className="justify-start" disabled={!canCreate || Boolean(creating)} onClick={() => makeWebtoon("case")} data-testid="osmu-webtoon-case">
            {creating === "case" ? <Loader2 className="animate-spin" /> : <BookImage />} 사고 발생편 웹툰
          </Button>
          <Button variant="outline" className="justify-start" disabled={!canCreate || Boolean(creating)} onClick={() => makeWebtoon("rules")} data-testid="osmu-webtoon-rules">
            {creating === "rules" ? <Loader2 className="animate-spin" /> : <BookImage />} 핵심 안전수칙편 웹툰
          </Button>
          <Button asChild variant="outline" className="justify-start" disabled={!canCreate}>
            <Link href={`/poster?new=1&topic=${t.id}&paper=A3`} data-testid="osmu-poster">
              <ImageIcon /> A3 안전보건 포스터
            </Link>
          </Button>
          <Button asChild variant="outline" className="justify-start" disabled={!canCreate}>
            <Link href={`/cardnews?new=1&topic=${t.id}`} data-testid="osmu-cardnews">
              <GalleryHorizontalEnd /> 8페이지 카드뉴스
            </Link>
          </Button>
          <Button asChild variant="outline" className="justify-start" disabled={!canCreate}>
            <Link href={`/publishing?new=1&topic=${t.id}`} data-testid="osmu-publishing">
              <Globe /> 홈페이지 게시글·썸네일
            </Link>
          </Button>
          <Button asChild variant="outline" className="justify-start" disabled={!canCreate}>
            <Link href={`/education?new=1&topic=${t.id}`} data-testid="osmu-education">
              <GraduationCap /> 30분 근로자 교육자료
            </Link>
          </Button>
          <Button asChild variant="outline" className="justify-start" disabled={!canCreate}>
            <Link href={`/tbm?new=1&topic=${t.id}`} data-testid="osmu-tbm">
              <MessagesSquare /> 5분 TBM 교육자료
            </Link>
          </Button>
          <Button asChild variant="outline" className="justify-start" disabled={!canCreate}>
            <Link href={`/quiz?new=1&topic=${t.id}`} data-testid="osmu-quiz">
              <ListChecks /> 안전보건 퀴즈
            </Link>
          </Button>
          <Button asChild variant="outline" className="justify-start" disabled={!canCreate}>
            <Link href={`/ebook?new=1&topic=${t.id}`} data-testid="osmu-ebook">
              <BookOpen /> 전자책(이 원소스로 만든 결과물 수록)
            </Link>
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            연결된 결과물 ({linked.data.length})
            {outdatedCount > 0 && <Badge variant="warning">변경 확인 필요 {outdatedCount}</Badge>}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {linked.loading ? (
            <Skeleton className="h-20 w-full" />
          ) : linked.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">아직 이 원소스로 만든 결과물이 없습니다.</p>
          ) : (
            <ul className="divide-y" data-testid="linked-list">
              {linked.data.map((p) => (
                <LinkedRow key={p.id} p={p} t={t} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader>
            <CardTitle>원소스 내용</CardTitle>
            <CardDescription>수정하면 버전이 올라가고 이력이 남습니다.</CardDescription>
          </CardHeader>
          <CardContent>
            <TopicFieldsForm value={v} onChange={setV} errors={errors} disabled={!canEdit || saving} />
          </CardContent>
          {canEdit && (
            <CardFooter className="flex-wrap items-end justify-between gap-2">
              <Field label="변경 메모" htmlFor="tp-note" className="min-w-64 flex-1">
                <Input id="tp-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 재발방지대책 보완" />
              </Field>
              <Button onClick={save} disabled={saving || !changed.length} data-testid="save-topic">
                {saving ? <Loader2 className="animate-spin" /> : <Save />} 저장{changed.length ? ` (${changed.length}개 항목 변경)` : ""}
              </Button>
            </CardFooter>
          )}
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5 text-base">
              <History className="size-4" /> 변경 이력
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="space-y-2 text-sm" data-testid="topic-history">
              {[...(t.history ?? [])].reverse().map((h, i, arr) => {
                const prev = arr[i + 1]?.snapshot ?? null;
                const diff = prev ? changedTopicFields(prev, h.snapshot) : [];
                return (
                  <li key={h.version} className="rounded border p-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">v{h.version}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {formatDate(h.at, true)} · {h.byName}
                      </span>
                    </div>
                    <p className="mt-1">{h.note}</p>
                    {diff.length > 0 && <p className="text-xs text-muted-foreground">변경: {diff.map((k) => TOPIC_FIELD_LABELS[k]).join(", ")}</p>}
                  </li>
                );
              })}
            </ol>
          </CardContent>
        </Card>
      </div>
      <ConfirmDialog
        open={delOpen}
        onOpenChange={setDelOpen}
        title="이 원소스를 삭제할까요?"
        description="원소스만 삭제되며, 이미 만든 결과물은 그대로 남습니다(원소스 연결 표시는 사라짐)."
        confirmLabel="삭제"
        destructive
        onConfirm={async () => {
          try {
            await trashTopic(profile, t.id);
            notifySuccess("원소스를 삭제했습니다.");
            router.push("/osmu");
          } catch (e) {
            notifyError(e, "삭제 실패");
          }
        }}
      />
      {pii.dialog}
    </div>
  );
}

function LinkedRow({ p, t }: { p: Project; t: SourceTopic }) {
  const { profile, can } = useSession();
  const [busy, setBusy] = React.useState(false);
  const outdated = needsSourceUpdate(p.sourceRef, t);
  const canAck = p.ownerId === profile.uid || can("project.updateAny");
  return (
    <li className="flex flex-wrap items-center gap-2 py-2 text-sm" data-testid="linked-item">
      <Badge variant="secondary">{labelOf(CONTENT_TYPES, p.contentType)}</Badge>
      <Link href={`/projects/${p.id}`} className="font-medium hover:underline">
        {p.title || p.name}
      </Link>
      <span className="text-xs text-muted-foreground">연결 v{p.sourceRef?.version ?? 0}</span>
      {outdated ? (
        <>
          <Badge variant="warning" data-testid="linked-outdated">
            <AlertTriangle className="mr-0.5 size-3" /> 변경 확인 필요
          </Badge>
          {canAck && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await acknowledgeSourceUpdate(profile, p.id, t.version);
                  notifySuccess("변경 확인 완료로 표시했습니다.");
                } catch (e) {
                  notifyError(e, "처리 실패");
                } finally {
                  setBusy(false);
                }
              }}
              data-testid="linked-ack"
            >
              변경 확인 완료
            </Button>
          )}
        </>
      ) : (
        <Badge variant="outline">최신</Badge>
      )}
    </li>
  );
}
