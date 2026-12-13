"use client";

import * as React from "react";
import { Copy, History, Loader2, Pencil, Plus, RotateCcw, ScrollText, Search, Star, Trash2 } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { createPrompt, deleteAsset, markUsed, PromptInputSchema, splitList, togglePromptFavorite, updatePrompt, usePrompts, type PromptInput } from "@/lib/data/library";
import { notifyError, notifySuccess } from "@/lib/notify";
import { labelOf } from "@/lib/domain/constants";
import { PROMPT_KINDS, type PromptItem } from "@/lib/domain/webtoon";
import { cn, formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function PromptsView() {
  const { profile, can } = useSession();
  const { data, loading, error } = usePrompts(profile.orgId);
  const [q, setQ] = React.useState("");
  const [kind, setKind] = React.useState("");
  const [editing, setEditing] = React.useState<PromptItem | "new" | null>(null);
  const [historyOf, setHistoryOf] = React.useState<PromptItem | null>(null);
  const [deleting, setDeleting] = React.useState<PromptItem | null>(null);
  const canCreate = can("asset.manage");
  const canEdit = (p: PromptItem) => canCreate && (p.ownerId === profile.uid || can("project.updateAny"));

  const list = data
    .filter((p) => (!kind || p.kind === kind) && (!q || [p.title, p.body, ...(p.tags ?? [])].join(" ").toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite));

  const copy = async (p: PromptItem) => {
    try {
      await navigator.clipboard.writeText(p.body);
      if (canCreate) await markUsed("prompts", p.id);
      notifySuccess("프롬프트를 복사했습니다.");
    } catch (e) {
      notifyError(e, "복사 실패");
    }
  };

  return (
    <div>
      <PageHeader
        title="프롬프트 라이브러리"
        description="자주 쓰는 스토리·그림체·컷 프롬프트를 저장합니다. 본문을 수정하면 이전 내용이 버전 이력으로 보관되어 언제든 복원할 수 있습니다."
        actions={
          canCreate && (
            <Button onClick={() => setEditing("new")} data-testid="new-prompt">
              <Plus /> 프롬프트 추가
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex w-full max-w-xs items-center gap-2">
          <Search className="size-4 text-muted-foreground" />
          <Input placeholder="제목·내용·태그 검색" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <NativeSelect aria-label="유형" className="w-36" value={kind} onChange={(e) => setKind(e.target.value)} options={PROMPT_KINDS} placeholder="전체 유형" />
      </div>
      {error ? (
        <EmptyState icon={ScrollText} title="프롬프트를 불러오지 못했습니다." description={String((error as Error).message)} />
      ) : loading ? (
        <Skeleton className="h-40" />
      ) : list.length === 0 ? (
        <EmptyState icon={ScrollText} title={data.length ? "검색 결과가 없습니다." : "저장된 프롬프트가 없습니다."} />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2" data-testid="prompt-list">
          {list.map((p) => (
            <Card key={p.id}>
              <CardContent className="pt-4">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate font-semibold">{p.title}</h3>
                      <Badge variant="secondary">{labelOf(PROMPT_KINDS, p.kind)}</Badge>
                      <Badge variant="outline">v{p.version}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      사용 {p.usageCount ?? 0}회 · 수정 {formatDate(p.updatedAt, true)}
                    </p>
                  </div>
                  {canEdit(p) && (
                    <button type="button" aria-label="즐겨찾기" onClick={() => togglePromptFavorite(profile, p).catch((e) => notifyError(e))}>
                      <Star className={cn("size-4", p.favorite && "fill-warning text-warning")} />
                    </button>
                  )}
                </div>
                <pre className="mt-2 line-clamp-4 whitespace-pre-wrap rounded-md bg-muted p-2 font-sans text-sm">{p.body}</pre>
                <div className="mt-2 flex flex-wrap gap-1">
                  <Button size="sm" variant="outline" onClick={() => copy(p)}>
                    <Copy /> 복사
                  </Button>
                  {canEdit(p) && (
                    <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                      <Pencil /> 편집
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => setHistoryOf(p)} disabled={!p.history?.length} data-testid="prompt-history">
                    <History /> 이력 {p.history?.length ?? 0}
                  </Button>
                  {canEdit(p) && (
                    <Button size="sm" variant="ghost" aria-label="삭제" onClick={() => setDeleting(p)}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {editing && <PromptDialog key={editing === "new" ? "new" : editing.id} item={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {historyOf && <HistoryDialog item={data.find((d) => d.id === historyOf.id) ?? historyOf} canRestore={canEdit(historyOf)} onClose={() => setHistoryOf(null)} />}
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="프롬프트를 삭제할까요?"
        description={`'${deleting?.title}'과(와) 버전 이력이 모두 삭제됩니다.`}
        destructive
        confirmLabel="삭제"
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await deleteAsset("prompts", deleting.id);
            notifySuccess("삭제했습니다.");
          } catch (e) {
            notifyError(e, "삭제 실패");
          }
          setDeleting(null);
        }}
      />
    </div>
  );
}

function PromptDialog({ item, onClose }: { item: PromptItem | null; onClose: () => void }) {
  const { profile } = useSession();
  const [form, setForm] = React.useState<PromptInput>({ title: item?.title ?? "", kind: item?.kind ?? "panel", body: item?.body ?? "", tags: item?.tags ?? [] });
  const [tags, setTags] = React.useState((item?.tags ?? []).join(", "));
  const [note, setNote] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);

  const save = async () => {
    const parsed = PromptInputSchema.safeParse({ ...form, tags: splitList(tags) });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setSaving(true);
    try {
      if (item) await updatePrompt(profile, item, parsed.data, note);
      else await createPrompt(profile, parsed.data);
      notifySuccess("저장했습니다.");
      onClose();
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{item ? `프롬프트 편집 (현재 v${item.version})` : "프롬프트 추가"}</DialogTitle>
          <DialogDescription>개인정보·실명·사내 기밀은 프롬프트에 넣지 마세요.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="제목" htmlFor="pr-title" required error={errors.title}>
            <Input id="pr-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <Field label="유형" htmlFor="pr-kind">
            <NativeSelect id="pr-kind" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} options={PROMPT_KINDS} />
          </Field>
          <Field label="내용" htmlFor="pr-body" required error={errors.body} className="sm:col-span-2">
            <Textarea id="pr-body" rows={8} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          </Field>
          <Field label="태그(쉼표 구분)" htmlFor="pr-tags">
            <Input id="pr-tags" value={tags} onChange={(e) => setTags(e.target.value)} />
          </Field>
          {item && (
            <Field label="수정 메모(이력에 기록)" htmlFor="pr-note">
              <Input id="pr-note" value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            취소
          </Button>
          <Button onClick={save} disabled={saving} data-testid="save-prompt">
            {saving && <Loader2 className="animate-spin" />} 저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HistoryDialog({ item, canRestore, onClose }: { item: PromptItem; canRestore: boolean; onClose: () => void }) {
  const { profile } = useSession();
  const [busy, setBusy] = React.useState(false);
  const restore = async (body: string, version: number) => {
    setBusy(true);
    try {
      // 복원도 새 버전으로 기록(현재 본문은 이력에 보관)
      await updatePrompt(profile, item, { title: item.title, kind: item.kind, body, tags: item.tags ?? [] }, `v${version} 복원`);
      notifySuccess(`v${version} 내용으로 복원했습니다.`);
      onClose();
    } catch (e) {
      notifyError(e, "복원 실패");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>버전 이력 — {item.title}</DialogTitle>
          <DialogDescription>복원하면 현재 내용은 이력에 보관되고 새 버전으로 저장됩니다.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {[...(item.history ?? [])].reverse().map((h) => (
            <div key={`${h.version}-${h.savedAt}`} className="rounded-lg border p-3">
              <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="outline">v{h.version}</Badge> {formatDate(h.savedAt, true)} · {h.savedBy} {h.note && `· ${h.note}`}
                {canRestore && (
                  <Button size="sm" variant="ghost" className="ml-auto h-7" disabled={busy} onClick={() => restore(h.body, h.version)}>
                    <RotateCcw /> 복원
                  </Button>
                )}
              </div>
              <pre className="whitespace-pre-wrap font-sans text-sm">{h.body}</pre>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
