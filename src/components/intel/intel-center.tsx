"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink, Loader2, Plus, Radar, RefreshCw, Search, Tag, Upload } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { apiFetch } from "@/lib/api-client";
import { createInfoSource, saveKeywords, setCollectedStatus, updateInfoSource, useCollectedItems, useInfoSources, useIntelProfile } from "@/lib/data/knowledge";
import { uploadFile } from "@/lib/data/storage";
import { notifyError, notifySuccess } from "@/lib/notify";
import { detectHighRisk, FINDING_LABELS } from "@/lib/privacy/anonymize";
import { extractText } from "@/lib/webtoon/extract";
import { labelOf } from "@/lib/domain/constants";
import { COLLECTED_STATUSES, INFO_CATEGORIES, SOURCE_ORGS, type CollectedItem, type CollectedStatus, type InfoSource } from "@/lib/domain/safety";
import type { StoredFile } from "@/lib/domain/types";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { VerificationBadge } from "@/components/knowledge/shared";

export function IntelCenter() {
  const { profile } = useSession();
  const items = useCollectedItems(profile.orgId);
  const sources = useInfoSources(profile.orgId);
  const kw = useIntelProfile(profile.orgId);
  const fresh = items.data.filter((i) => i.status === "new").length;
  return (
    <div className="space-y-6">
      <PageHeader
        title="안전보건 정보수집센터"
        description="고용노동부·한국산업안전보건공단 등 공식기관 자료를 RSS로 수집하거나 URL·파일로 등록합니다. 같은 주소는 자동으로 중복 제거하며, 수집 자료는 검증 전까지 '미검증'으로 표시됩니다."
      />
      <Tabs defaultValue="items">
        <TabsList>
          <TabsTrigger value="items" data-testid="tab-items">
            수집 자료 {fresh > 0 && <Badge className="ml-1">{fresh}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="sources" data-testid="tab-sources">
            수집 출처
          </TabsTrigger>
          <TabsTrigger value="keywords" data-testid="tab-keywords">
            관심 키워드
          </TabsTrigger>
        </TabsList>
        <TabsContent value="items" className="mt-4">
          <ItemsTab items={items.data} loading={items.loading} keywords={kw.keywords} />
        </TabsContent>
        <TabsContent value="sources" className="mt-4">
          <SourcesTab sources={sources.data} loading={sources.loading} />
        </TabsContent>
        <TabsContent value="keywords" className="mt-4">
          <KeywordsTab keywords={kw.keywords} loading={kw.loading} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ItemsTab({ items, loading, keywords }: { items: CollectedItem[]; loading: boolean; keywords: string[] }) {
  const { profile, can } = useSession();
  const [q, setQ] = React.useState("");
  const [status, setStatus] = React.useState<string>("active");
  const [category, setCategory] = React.useState("");
  const [onlyKw, setOnlyKw] = React.useState(false);
  const [add, setAdd] = React.useState(false);
  const canEdit = can("knowledge.edit");
  const list = items
    .filter(
      (i) =>
        (status === "active" ? i.status === "new" || i.status === "reviewed" : !status || i.status === status) &&
        (!category || i.category === category) &&
        (!onlyKw || i.matchedKeywords?.length) &&
        (!q || `${i.title} ${i.summary}`.includes(q)),
    )
    .sort((a, b) => (b.source?.publishedAt || "").localeCompare(a.source?.publishedAt || ""));
  const mark = async (i: CollectedItem, s: CollectedStatus) => {
    try {
      await setCollectedStatus(profile, i.id, s);
    } catch (e) {
      notifyError(e, "상태 변경 실패");
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="제목·요약 검색" value={q} onChange={(e) => setQ(e.target.value)} aria-label="수집 자료 검색" />
        </div>
        <NativeSelect className="w-36" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: "active", label: "처리 전(새·확인)" }, ...COLLECTED_STATUSES]} placeholder="전체" aria-label="처리 상태 필터" />
        <NativeSelect className="w-36" value={category} onChange={(e) => setCategory(e.target.value)} options={INFO_CATEGORIES} placeholder="전체 분류" aria-label="분류 필터" />
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={onlyKw} onCheckedChange={setOnlyKw} aria-label="관심 키워드 일치만" /> 관심 키워드 일치만
        </label>
        {canEdit && (
          <Button onClick={() => setAdd(true)} data-testid="add-item">
            <Plus /> URL 등록·자료 업로드
          </Button>
        )}
      </div>
      {!keywords.length && <p className="text-xs text-muted-foreground">관심 키워드를 등록하면 수집 자료에 일치 여부가 표시됩니다.</p>}
      {loading ? (
        <Skeleton className="h-48 w-full" />
      ) : !list.length ? (
        <EmptyState icon={Radar} title={items.length ? "조건에 맞는 자료가 없습니다." : "수집된 자료가 없습니다."} description="[수집 출처] 탭에서 공식기관 RSS를 등록해 수집하거나, URL·파일을 직접 등록하세요." />
      ) : (
        <div className="space-y-2" data-testid="item-list">
          {list.map((i) => (
            <Card key={i.id} data-testid="collected-item">
              <CardContent className="space-y-2 p-4">
                <div className="flex flex-wrap items-start gap-2">
                  <a href={i.url} target="_blank" rel="noopener noreferrer" className="mr-auto font-medium hover:underline">
                    {i.title} <ExternalLink className="inline size-3" />
                  </a>
                  <Badge variant="outline">{labelOf(INFO_CATEGORIES, i.category)}</Badge>
                  <Badge variant={i.status === "new" ? "default" : "secondary"}>{COLLECTED_STATUSES.find((s) => s.value === i.status)?.label}</Badge>
                  <VerificationBadge source={i.source} />
                </div>
                {i.summary && <p className="line-clamp-2 text-sm text-muted-foreground">{i.summary}</p>}
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{i.source?.orgName || i.sourceName}</span>
                  {i.source?.publishedAt && <span>게시 {i.source.publishedAt}</span>}
                  <span>수집 {i.source?.collectedAt || formatDate(i.createdAt)}</span>
                  {i.attachment && (
                    <a href={i.attachment.url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                      첨부: {i.attachment.name}
                    </a>
                  )}
                  {(i.matchedKeywords ?? []).map((k) => (
                    <Badge key={k} variant="warning" data-testid="kw-match">
                      <Tag className="size-3" /> {k}
                    </Badge>
                  ))}
                  {i.duplicateOf && <Badge variant="outline">제목이 비슷한 자료가 있어 자동 제외</Badge>}
                  {i.convertedTo && <Badge variant="success">등록됨</Badge>}
                </div>
                {canEdit && (
                  <div className="flex flex-wrap gap-2">
                    {i.status === "new" && (
                      <Button size="sm" variant="outline" onClick={() => mark(i, "reviewed")} data-testid="item-reviewed">
                        확인함
                      </Button>
                    )}
                    {i.status !== "ignored" ? (
                      <Button size="sm" variant="ghost" onClick={() => mark(i, "ignored")} data-testid="item-ignore">
                        제외
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => mark(i, "new")}>
                        제외 취소
                      </Button>
                    )}
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/accidents/new?item=${i.id}`} data-testid="item-to-case">
                        재해사례로 등록
                      </Link>
                    </Button>
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/laws?new=1&item=${i.id}`}>법령으로 등록</Link>
                    </Button>
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/planner?item=${i.id}`}>기획에 활용</Link>
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {add && <AddItemDialog open={add} onOpenChange={setAdd} />}
    </div>
  );
}

function AddItemDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { profile } = useSession();
  const [v, setV] = React.useState({ title: "", url: "", org: "", category: "press", publishedAt: "", effectiveAt: "", summary: "" });
  const [body, setBody] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  const set = (k: keyof typeof v, x: string) => setV((s) => ({ ...s, [k]: x }));
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const t = f.type.startsWith("image/") ? "" : await extractText(f);
      setBody(t.slice(0, 20000));
      setFile(f);
      if (!v.title) set("title", f.name.replace(/\.[^.]+$/, ""));
    } catch (e) {
      notifyError(e, "파일 읽기 실패");
    }
  };
  const submit = async () => {
    const risky = detectHighRisk(`${v.title} ${v.summary} ${body}`);
    if (risky.length) return notifyError(new Error(`개인정보로 보이는 항목이 있습니다: ${risky.map((r) => FINDING_LABELS[r]).join(", ")}. 해당 내용을 지운 뒤 등록하세요.`), "등록 차단");
    setBusy(true);
    try {
      let attachment: StoredFile | null = null;
      if (file) attachment = await uploadFile(`orgs/${profile.orgId}/knowledge/collectedItems/${Date.now()}`, file, file.type.startsWith("image/") ? "image" : "document");
      const r = await apiFetch<{ id: string | null; duplicate: boolean }>("/api/intel/items", { method: "POST", json: { ...v, body, attachment } });
      if (r.duplicate) notifySuccess("이미 등록된 자료입니다(같은 주소 또는 매우 비슷한 제목).", "중복 자료는 새로 추가하지 않았습니다.");
      else notifySuccess("자료를 등록했습니다.", "검증 전까지 '미검증'으로 표시됩니다.");
      onOpenChange(false);
    } catch (e) {
      notifyError(e, "등록 실패");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" data-testid="add-item-form">
        <DialogHeader>
          <DialogTitle>URL 등록·자료 업로드</DialogTitle>
          <DialogDescription>자동 수집이 어려운 정보원(보도자료 페이지·PDF 자료 등)을 직접 등록합니다. 원문 URL은 필수입니다.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="제목" htmlFor="it-title" required className="sm:col-span-2">
            <Input id="it-title" value={v.title} onChange={(e) => set("title", e.target.value)} />
          </Field>
          <Field label="원문 URL" htmlFor="it-url" required className="sm:col-span-2">
            <Input id="it-url" type="url" value={v.url} onChange={(e) => set("url", e.target.value)} placeholder="https://" />
          </Field>
          <Field label="출처 기관" htmlFor="it-org">
            <NativeSelect id="it-org" value={v.org} onChange={(e) => set("org", e.target.value)} options={SOURCE_ORGS} placeholder="선택" />
          </Field>
          <Field label="분류" htmlFor="it-cat">
            <NativeSelect id="it-cat" value={v.category} onChange={(e) => set("category", e.target.value)} options={INFO_CATEGORIES} />
          </Field>
          <Field label="게시일" htmlFor="it-pub">
            <Input id="it-pub" type="date" value={v.publishedAt} onChange={(e) => set("publishedAt", e.target.value)} />
          </Field>
          <Field label="시행일(해당 시)" htmlFor="it-eff">
            <Input id="it-eff" type="date" value={v.effectiveAt} onChange={(e) => set("effectiveAt", e.target.value)} />
          </Field>
          <Field label="요약" htmlFor="it-summary" className="sm:col-span-2">
            <Textarea id="it-summary" rows={3} value={v.summary} onChange={(e) => set("summary", e.target.value)} />
          </Field>
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed p-3 text-sm text-muted-foreground hover:bg-accent sm:col-span-2">
            <Upload className="size-4" /> {file ? file.name : "자료 파일 첨부(선택, PDF·DOCX·PPTX·TXT·이미지)"}
            <input type="file" className="hidden" accept=".pdf,.docx,.pptx,.txt,.png,.jpg,.jpeg,.webp" data-testid="item-file" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {body && <p className="text-xs text-muted-foreground sm:col-span-2">파일에서 본문 {body.length.toLocaleString()}자를 추출했습니다(재해사례·법령 등록 시 활용).</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button onClick={submit} disabled={busy || !v.title.trim() || !/^https?:\/\//.test(v.url)} data-testid="submit-item">
            {busy && <Loader2 className="animate-spin" />} 등록
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SourcesTab({ sources, loading }: { sources: InfoSource[]; loading: boolean }) {
  const { profile, can } = useSession();
  const [hosts, setHosts] = React.useState<string[]>([]);
  const [v, setV] = React.useState({ name: "", org: "moel", url: "", category: "press" });
  const [busy, setBusy] = React.useState<string | null>(null);
  const [removing, setRemoving] = React.useState<InfoSource | null>(null);
  const canEdit = can("knowledge.edit");
  React.useEffect(() => {
    apiFetch<{ hosts: string[] }>("/api/intel/items")
      .then((r) => setHosts(r.hosts))
      .catch(() => setHosts([]));
  }, []);
  const add = async () => {
    setBusy("add");
    try {
      await createInfoSource(profile, { ...v, kind: "rss", enabled: true });
      notifySuccess("수집 출처를 등록했습니다.", "[지금 수집]을 눌러 자료를 가져오세요.");
      setV({ name: "", org: "moel", url: "", category: "press" });
    } catch (e) {
      notifyError(e, "등록 실패");
    } finally {
      setBusy(null);
    }
  };
  const collect = async (s: InfoSource) => {
    setBusy(s.id);
    try {
      const r = await apiFetch<{ message: string }>(`/api/intel/sources/${s.id}/collect`, { method: "POST" });
      notifySuccess("수집을 완료했습니다.", r.message);
    } catch (e) {
      notifyError(e, "수집 실패");
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
      <div className="space-y-2">
        {loading ? (
          <Skeleton className="h-32 w-full" />
        ) : !sources.length ? (
          <EmptyState icon={Radar} title="등록된 수집 출처가 없습니다." description="공식기관 홈페이지의 RSS 주소를 등록하세요." />
        ) : (
          sources.map((s) => (
            <Card key={s.id} data-testid="info-source">
              <CardContent className="flex flex-wrap items-center gap-3 p-4">
                <div className="mr-auto min-w-0">
                  <p className="font-medium">
                    {s.name} <Badge variant="outline">{labelOf(INFO_CATEGORIES, s.category)}</Badge>
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{s.url}</p>
                  {s.lastResult && (
                    <p className={`text-xs ${s.lastResult.ok ? "text-muted-foreground" : "text-destructive"}`} data-testid="source-result">
                      {s.lastCollectedAt && new Date(s.lastCollectedAt).toLocaleString("ko-KR")} · {s.lastResult.message}
                    </p>
                  )}
                </div>
                {canEdit && (
                  <>
                    <label className="flex items-center gap-1 text-xs">
                      <Switch checked={s.enabled} onCheckedChange={(x) => updateInfoSource(profile, s.id, { enabled: x }).catch((e) => notifyError(e, "변경 실패"))} aria-label={`${s.name} 사용`} /> 사용
                    </label>
                    <Button size="sm" onClick={() => collect(s)} disabled={!s.enabled || busy === s.id} data-testid="collect-now">
                      {busy === s.id ? <Loader2 className="animate-spin" /> : <RefreshCw />} 지금 수집
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRemoving(s)} aria-label={`${s.name} 삭제`}>
                      삭제
                    </Button>
                  </>
                )}
              </CardContent>
            </Card>
          ))
        )}
        <ConfirmDialog
          open={Boolean(removing)}
          onOpenChange={(o) => !o && setRemoving(null)}
          title="수집 출처를 삭제할까요?"
          description="이미 수집한 자료는 그대로 남습니다."
          destructive
          confirmLabel="삭제"
          onConfirm={async () => {
            try {
              await updateInfoSource(profile, removing!.id, { deleted: true });
              notifySuccess("수집 출처를 삭제했습니다.");
            } catch (e) {
              notifyError(e, "삭제 실패");
            }
            setRemoving(null);
          }}
        />
        <p className="text-xs text-muted-foreground">
          자동 수집은 사용자가 [지금 수집]을 누를 때만 실행됩니다. 정기 자동 수집(예약)은 6단계(운영 자동화)에서 제공합니다.
        </p>
      </div>
      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">RSS 출처 추가</CardTitle>
            <CardDescription>
              허용된 공식기관 도메인만 자동 수집합니다: {hosts.join(", ") || "-"}. 다른 사이트는 [URL 등록·자료 업로드]를 사용하세요.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Field label="이름" htmlFor="src-name">
              <Input id="src-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="예: 고용노동부 보도자료" />
            </Field>
            <Field label="출처 기관" htmlFor="src-org2">
              <NativeSelect id="src-org2" value={v.org} onChange={(e) => setV({ ...v, org: e.target.value })} options={SOURCE_ORGS} />
            </Field>
            <Field label="RSS/Atom 주소" htmlFor="src-url" hint="https 주소만 가능합니다.">
              <Input id="src-url" value={v.url} onChange={(e) => setV({ ...v, url: e.target.value })} placeholder="https://www.moel.go.kr/…" />
            </Field>
            <Field label="분류" htmlFor="src-cat">
              <NativeSelect id="src-cat" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} options={INFO_CATEGORIES} />
            </Field>
            <Button onClick={add} disabled={busy === "add" || !v.name.trim() || !v.url.trim()} data-testid="add-source">
              <Plus /> 출처 추가
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function KeywordsTab({ keywords, loading }: { keywords: string[]; loading: boolean }) {
  const { profile, can } = useSession();
  const [text, setText] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const value = text ?? keywords.join(", ");
  const save = async () => {
    setBusy(true);
    try {
      const saved = await saveKeywords(profile, value.split(","));
      setText(null);
      notifySuccess(`관심 키워드 ${saved.length}개를 저장했습니다.`, "이후 수집·등록하는 자료부터 일치 여부가 표시됩니다.");
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy(false);
    }
  };
  if (loading) return <Skeleton className="h-32 w-full" />;
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle className="text-base">관심 키워드</CardTitle>
        <CardDescription>수집 자료의 제목·요약·본문에 키워드가 있으면 표시합니다(최대 50개, 쉼표로 구분).</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Textarea rows={3} value={value} onChange={(e) => setText(e.target.value)} disabled={!can("knowledge.edit")} aria-label="관심 키워드" placeholder="예: 레미콘, 석산, 믹서트럭, 추락, 끼임, 폭염" data-testid="keywords-input" />
        <div className="flex flex-wrap gap-1">
          {keywords.map((k) => (
            <Badge key={k} variant="secondary">
              {k}
            </Badge>
          ))}
        </div>
        {can("knowledge.edit") && (
          <Button onClick={save} disabled={busy || text === null} data-testid="save-keywords">
            저장
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
