"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, ArrowDown, ArrowUp, BookOpen, Download, FileJson, FileText, ImagePlus, LayoutTemplate, Loader2, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useBrands } from "@/lib/data/hooks";
import { updateContent, useContent, useContents, useProjectDoc } from "@/lib/data/content";
import { useEpisodes } from "@/lib/data/webtoon";
import { useAccidentCases } from "@/lib/data/knowledge";
import { markTemplateUsed, useTemplates } from "@/lib/data/templates";
import { notifyError, notifySuccess } from "@/lib/notify";
import { composeEbookCover } from "@/lib/design/education";
import { slotImage } from "@/lib/design/compose";
import { fillSlots } from "@/lib/design/templates";
import { imageSizeFor, type EbookContent } from "@/lib/domain/content";
import { EBOOK_SOURCE_KINDS, EBOOK_STEPS, type EbookBook, type EbookChapter, type EbookItem, type EbookSourceKind } from "@/lib/domain/education";
import type { BrandProfile } from "@/lib/domain/types";
import type { EditorDoc } from "@/lib/domain/webtoon";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { DesignEditor } from "@/components/design/design-editor";
import { StudioShell } from "@/components/content/studio-shell";
import { ImagePanel } from "@/components/content/image-panel";
import { useContentStudio } from "@/components/content/use-content-studio";
import { AI_DISCLAIMER } from "@/components/webtoon/context";
import { EbookBasicsForm, validateEbook } from "@/components/education/edu-forms";
import { baseFileName, useEduGenerate } from "@/components/education/shared";
import type { BuiltBook } from "./build";

const uid = () => Math.random().toString(36).slice(2, 10);
const emptyBook = (): EbookBook => ({ preface: "", chapters: [], references: [] });
const DISPLAY_OPTIONS = [
  { value: "auto", label: "책 방식 따름" },
  { value: "image", label: "그림으로" },
  { value: "text", label: "글로" },
  { value: "both", label: "그림+글" },
];

export function EbookStudio() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error } = useContent(id);
  const c = data?.kind === "ebook" ? data : null;
  const project = useProjectDoc(c?.projectId);
  const st = useContentStudio(c, "basics");
  const { data: brands } = useBrands(st.profile.orgId);

  if (loading) return <Skeleton className="h-96 w-full" />;
  if (error || !c || c.deleted)
    return <EmptyState icon={BookOpen} title="전자책을 찾을 수 없습니다." description={error ? String((error as Error).message) : "삭제되었거나 접근 권한이 없습니다."} action={<Button asChild variant="outline"><Link href="/ebook">목록으로</Link></Button>} />;
  const brand = brands.find((b) => b.id === c.basics.brandId) ?? null;

  return (
    <StudioShell backHref="/ebook" title={c.title} steps={EBOOK_STEPS} current={st.current} onStep={st.goto} canEdit={st.canEdit} project={project}>
      {st.current === "basics" && <StepBasics c={c} brands={brands} canEdit={st.canEdit} onNext={() => st.goto("cover")} />}
      {st.current === "cover" && <StepCover c={c} brand={brand} canEdit={st.canEdit} onNext={() => st.goto("chapters")} />}
      {st.current === "chapters" && <StepChapters c={c} canEdit={st.canEdit} onNext={() => st.goto("export")} />}
      {st.current === "export" && <StepExport c={c} brand={brand} canEdit={st.canEdit} reviewed={st.reviewed} onReviewed={st.setReviewed} />}
    </StudioShell>
  );
}

function StepBasics({ c, brands, canEdit, onNext }: { c: EbookContent; brands: BrandProfile[]; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const [v, setV] = React.useState(c.basics);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const save = async (next: boolean) => {
    const e = validateEbook(v);
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      await updateContent(profile, c.id, { basics: v, title: v.title, reviewChecked: false });
      notifySuccess("책 정보를 저장했습니다.");
      if (next) onNext();
    } catch (err) {
      notifyError(err, "저장 실패");
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>1. 책 정보</CardTitle>
        <CardDescription>제목·부제목·저자·발행기관, 구성 방식(이미지/텍스트 중심), 판형, 머리글·바닥글·쪽 번호·로고, 판권 정보를 정합니다. 외부 서점 등록은 하지 않습니다.</CardDescription>
      </CardHeader>
      <CardContent>
        <EbookBasicsForm value={v} onChange={setV} brands={brands} errors={errors} disabled={!canEdit || saving} />
      </CardContent>
      {canEdit && (
        <CardFooter className="gap-2">
          <Button variant="outline" onClick={() => save(false)} disabled={saving}>
            <Save /> 저장
          </Button>
          <Button onClick={() => save(true)} disabled={saving} data-testid="basics-next">
            {saving && <Loader2 className="animate-spin" />} 저장하고 다음
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}

function StepCover({ c, brand, canEdit, onNext }: { c: EbookContent; brand: BrandProfile | null; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const { data: templates } = useTemplates(profile.orgId);
  const [busy, setBusy] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);
  const cover = c.pages.find((p) => p.role === "cover") ?? null;
  const key = c.basics.coverTemplate ?? "ebook-classic";

  const compose = async () => {
    setBusy(true);
    try {
      const page = composeEbookCover({ basics: c.basics, brand, templates, templateKey: key, image: cover ? slotImage(cover.doc) : null, previousId: cover?.id });
      await updateContent(profile, c.id, { pages: [page], reviewChecked: false });
      if (key.startsWith("tpl:")) void markTemplateUsed(key.slice(4));
      notifySuccess("표지를 만들었습니다.");
    } catch (e) {
      notifyError(e, "표지 만들기 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>2. 표지</CardTitle>
          <CardDescription>책 정보의 제목·부제목·저자·발행기관과 브랜드 로고로 표지를 만듭니다. 템플릿은 책 정보 단계에서 바꿀 수 있습니다.</CardDescription>
        </CardHeader>
        {canEdit && (
          <CardFooter className="flex-wrap gap-2">
            <Button disabled={busy} onClick={() => (cover ? setConfirm(true) : compose())} data-testid="compose-cover">
              {busy ? <Loader2 className="animate-spin" /> : <LayoutTemplate />} {cover ? "표지 다시 만들기" : "표지 만들기"}
            </Button>
            {cover && (
              <Button variant="outline" onClick={onNext} data-testid="cover-next">
                다음: 구성·챕터
              </Button>
            )}
          </CardFooter>
        )}
      </Card>
      {cover ? (
        <DesignEditor
          key={cover.id + (cover.doc.layers.length ?? 0)}
          initial={cover.doc}
          readOnly={!canEdit}
          onSave={(doc: EditorDoc) => updateContent(profile, c.id, { pages: c.pages.map((p) => (p.id === cover.id ? { ...p, doc } : p)), reviewChecked: false })}
          brandLogo={brand?.logo ?? null}
          resizable="none"
          templateKind="ebook"
          templateName={`${c.title} 표지`}
          note={<span>전자책 표지 · 판형 {c.basics.trim}</span>}
          side={(api) => (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">표지 그림</CardTitle>
              </CardHeader>
              <CardContent>
                <ImagePanel
                  compact
                  content={c}
                  target={cover.id}
                  size={imageSizeFor(800, 1000)}
                  defaultPrompt=""
                  selectedPath={slotImage(api.doc)?.path ?? null}
                  onUse={(img) => api.commit(fillSlots(api.doc, { image: { path: img.path, url: img.url } }))}
                  canEdit={canEdit}
                  hasCharacters={false}
                />
              </CardContent>
            </Card>
          )}
        />
      ) : (
        <EmptyState icon={ImagePlus} title="아직 표지가 없습니다." description="[표지 만들기]를 누르세요." />
      )}
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="표지를 다시 만들까요?" description="현재 책 정보로 표지를 새로 만듭니다. 편집기에서 고친 배치·글자는 사라지고, 넣은 표지 그림은 유지됩니다." confirmLabel="다시 만들기" onConfirm={compose} />
    </div>
  );
}

/* ───────────── 구성·챕터 ───────────── */

function StepChapters({ c, canEdit, onNext }: { c: EbookContent; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const [book, setBook] = React.useState<EbookBook>(c.copy ?? emptyBook());
  const [dirty, setDirty] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [proposal, setProposal] = React.useState<{ preface: string; model: string; instruction?: string } | null>(null);
  const [removeCh, setRemoveCh] = React.useState<string | null>(null);
  const gen = useEduGenerate<{ preface: string }>(c, "AI 머리말 초안", { inputChars: 1500, maxOutputTokens: 1800 });
  const update = (fn: (b: EbookBook) => EbookBook) => {
    setBook(fn);
    setDirty(true);
  };
  const setChapter = (id: string, fn: (ch: EbookChapter) => EbookChapter) => update((b) => ({ ...b, chapters: b.chapters.map((ch) => (ch.id === id ? fn(ch) : ch)) }));
  const move = <T,>(xs: T[], i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= xs.length) return xs;
    const out = [...xs];
    [out[i], out[j]] = [out[j], out[i]];
    return out;
  };

  const save = async (b: EbookBook, ai?: { model: string; instruction: string }) => {
    setBusy(true);
    try {
      await updateContent(profile, c.id, {
        copy: b,
        copyMeta: {
          generatedBy: ai ? "ai" : (c.copyMeta?.generatedBy ?? "manual"),
          model: ai?.model ?? c.copyMeta?.model ?? "",
          verified: false,
          revisions: [...(c.copyMeta?.revisions ?? []), ...(ai ? [{ instruction: ai.instruction, at: new Date().toISOString(), by: profile.displayName }] : [])].slice(-30),
        },
        reviewChecked: false,
      });
      setDirty(false);
      return true;
    } catch (e) {
      notifyError(e, "저장 실패");
      return false;
    } finally {
      setBusy(false);
    }
  };
  const itemCount = book.chapters.reduce((a, ch) => a + ch.items.length, 0);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>3. 머리말</CardTitle>
          <CardDescription>직접 쓰거나, 저장된 책 정보·목차를 바탕으로 AI 초안을 받아 검토 후 적용합니다.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Textarea rows={6} value={book.preface} disabled={!canEdit || busy} onChange={(e) => update((b) => ({ ...b, preface: e.target.value.slice(0, 6000) }))} placeholder="이 책을 펴내며…" data-testid="ebook-preface" />
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={gen.busy || busy}
                data-testid="gen-preface"
                onClick={async () => {
                  if (dirty && !(await save(book))) return;
                  const r = await gen.run("create");
                  if (r) setProposal({ preface: r.result.preface, model: r.model });
                }}
              >
                {gen.busy ? <Loader2 className="animate-spin" /> : <Sparkles />} AI 머리말 초안
              </Button>
              <span className="text-xs text-muted-foreground">
                <AlertTriangle className="mr-1 inline size-3.5 text-warning" />
                {AI_DISCLAIMER}
              </span>
            </div>
          )}
          {proposal && (
            <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm" data-testid="preface-proposal">
              <p className="font-semibold">AI 머리말 제안</p>
              <p className="whitespace-pre-wrap text-xs">{proposal.preface}</p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  data-testid="apply-preface"
                  onClick={async () => {
                    const next = { ...book, preface: proposal.preface };
                    setBook(next);
                    if (await save(next, { model: proposal.model, instruction: "AI 머리말 초안" })) {
                      setProposal(null);
                      notifySuccess("머리말을 적용했습니다.");
                    }
                  }}
                >
                  적용
                </Button>
                <Button size="sm" variant="outline" onClick={() => setProposal(null)}>
                  버리기
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>챕터 구성</CardTitle>
          <CardDescription>
            챕터를 만들고 웹툰·포스터·카드뉴스·교육자료·TBM·퀴즈·재해사례를 불러오거나 새 글 페이지를 넣습니다. 원본 콘텐츠는 바뀌지 않으며, 출력할 때 최신 내용을 불러옵니다. 목차와 쪽 번호는 자동으로 만들어집니다.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!book.chapters.length && <p className="text-sm text-muted-foreground">아직 챕터가 없습니다.</p>}
          {book.chapters.map((ch, ci) => (
            <div key={ch.id} className="space-y-3 rounded-lg border p-3" data-testid="ebook-chapter">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{ci + 1}장</Badge>
                <Input className="min-w-40 flex-1" aria-label="챕터 제목" value={ch.title} disabled={!canEdit} onChange={(e) => setChapter(ch.id, (x) => ({ ...x, title: e.target.value.slice(0, 80) }))} data-testid="chapter-title" />
                {canEdit && (
                  <>
                    <Button size="icon" variant="ghost" aria-label="위로" disabled={ci === 0} onClick={() => update((b) => ({ ...b, chapters: move(b.chapters, ci, -1) }))}>
                      <ArrowUp />
                    </Button>
                    <Button size="icon" variant="ghost" aria-label="아래로" disabled={ci === book.chapters.length - 1} onClick={() => update((b) => ({ ...b, chapters: move(b.chapters, ci, 1) }))}>
                      <ArrowDown />
                    </Button>
                    <Button size="icon" variant="ghost" aria-label="챕터 삭제" onClick={() => (ch.items.length ? setRemoveCh(ch.id) : update((b) => ({ ...b, chapters: b.chapters.filter((x) => x.id !== ch.id) })))}>
                      <Trash2 />
                    </Button>
                  </>
                )}
              </div>
              {ch.items.map((it, ii) => (
                <ItemRow
                  key={it.id}
                  item={it}
                  canEdit={canEdit}
                  first={ii === 0}
                  last={ii === ch.items.length - 1}
                  onChange={(next) => setChapter(ch.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === it.id ? next : y)) }))}
                  onMove={(d) => setChapter(ch.id, (x) => ({ ...x, items: move(x.items, ii, d) }))}
                  onRemove={() => setChapter(ch.id, (x) => ({ ...x, items: x.items.filter((y) => y.id !== it.id) }))}
                />
              ))}
              {canEdit && (
                <div className="flex flex-wrap gap-2 border-t pt-3">
                  <SourcePicker onPick={(ref) => setChapter(ch.id, (x) => ({ ...x, items: [...x.items, { id: uid(), type: "content" as const, ref, title: ref.title, text: "", display: "auto" as const }].slice(0, 40) }))} />
                  <Button size="sm" variant="outline" onClick={() => setChapter(ch.id, (x) => ({ ...x, items: [...x.items, { id: uid(), type: "text" as const, ref: null, title: "", text: "", display: "text" as const }].slice(0, 40) }))} data-testid="add-text-page">
                    <FileText /> 새 글 페이지
                  </Button>
                </div>
              )}
            </div>
          ))}
          {canEdit && (
            <Button variant="outline" disabled={book.chapters.length >= 30} onClick={() => update((b) => ({ ...b, chapters: [...b.chapters, { id: uid(), title: `${b.chapters.length + 1}장`, items: [] }] }))} data-testid="add-chapter">
              <Plus /> 챕터 추가
            </Button>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>참고문헌·출처</CardTitle>
          <CardDescription>직접 인용한 법령·자료의 출처를 적습니다. 불러온 콘텐츠·재해사례의 출처는 자동으로 덧붙습니다.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {book.references.map((r, i) => (
            <div key={r.id} className="flex flex-wrap gap-2">
              <Input className="min-w-48 flex-[2]" aria-label="출처" value={r.text} disabled={!canEdit} placeholder="예: 산업안전보건기준에 관한 규칙 제42조(시행 2025.1.1.)" onChange={(e) => update((b) => ({ ...b, references: b.references.map((x) => (x.id === r.id ? { ...x, text: e.target.value.slice(0, 300) } : x)) }))} data-testid="ref-text" />
              <Input className="min-w-32 flex-1" aria-label="URL" value={r.url} disabled={!canEdit} placeholder="https://" onChange={(e) => update((b) => ({ ...b, references: b.references.map((x) => (x.id === r.id ? { ...x, url: e.target.value.slice(0, 500) } : x)) }))} />
              {canEdit && (
                <Button size="icon" variant="ghost" aria-label={`출처 ${i + 1} 삭제`} onClick={() => update((b) => ({ ...b, references: b.references.filter((x) => x.id !== r.id) }))}>
                  <Trash2 />
                </Button>
              )}
            </div>
          ))}
          {canEdit && (
            <Button size="sm" variant="outline" disabled={book.references.length >= 50} onClick={() => update((b) => ({ ...b, references: [...b.references, { id: uid(), text: "", url: "" }] }))} data-testid="add-ref">
              <Plus /> 출처 추가
            </Button>
          )}
        </CardContent>
        {canEdit && (
          <CardFooter className="flex-wrap gap-2">
            <Button variant="outline" disabled={busy || !dirty} onClick={async () => { if (await save(book)) notifySuccess("구성을 저장했습니다."); }} data-testid="save-book">
              <Save /> 저장 {dirty && "(변경 있음)"}
            </Button>
            <Button disabled={busy || !itemCount} onClick={async () => { if (!dirty || (await save(book))) onNext(); }} data-testid="chapters-next">
              {busy && <Loader2 className="animate-spin" />} 저장하고 미리보기
            </Button>
          </CardFooter>
        )}
      </Card>
      <ConfirmDialog
        open={Boolean(removeCh)}
        onOpenChange={(o) => !o && setRemoveCh(null)}
        title="챕터를 삭제할까요?"
        description="챕터와 그 안의 구성 항목이 책에서 빠집니다(원본 콘텐츠는 삭제되지 않습니다). 저장하기 전까지는 되돌릴 수 있도록 다른 단계로 이동하지 마세요."
        confirmLabel="삭제"
        destructive
        onConfirm={() => {
          update((b) => ({ ...b, chapters: b.chapters.filter((x) => x.id !== removeCh) }));
          setRemoveCh(null);
        }}
      />
      {gen.costDialog}
    </div>
  );
}

function ItemRow({ item, canEdit, first, last, onChange, onMove, onRemove }: { item: EbookItem; canEdit: boolean; first: boolean; last: boolean; onChange: (i: EbookItem) => void; onMove: (d: number) => void; onRemove: () => void }) {
  const kind = item.ref ? EBOOK_SOURCE_KINDS.find((k) => k.value === item.ref!.kind)?.label : "글 페이지";
  return (
    <div className="space-y-2 rounded-md bg-muted/40 p-2" data-testid="ebook-item">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={item.ref ? "secondary" : "outline"}>{kind}</Badge>
        <Input className="min-w-40 flex-1" aria-label="항목 제목" value={item.title} disabled={!canEdit} placeholder="소제목(비우면 생략)" onChange={(e) => onChange({ ...item, title: e.target.value.slice(0, 100) })} />
        {item.ref && (
          <NativeSelect aria-label="수록 방식" className="w-32" value={item.display} disabled={!canEdit} onChange={(e) => onChange({ ...item, display: e.target.value as EbookItem["display"] })} options={DISPLAY_OPTIONS} />
        )}
        {canEdit && (
          <>
            <Button size="icon" variant="ghost" aria-label="위로" disabled={first} onClick={() => onMove(-1)}>
              <ArrowUp />
            </Button>
            <Button size="icon" variant="ghost" aria-label="아래로" disabled={last} onClick={() => onMove(1)}>
              <ArrowDown />
            </Button>
            <Button size="icon" variant="ghost" aria-label="항목 삭제" onClick={onRemove}>
              <Trash2 />
            </Button>
          </>
        )}
      </div>
      <Textarea rows={item.ref ? 2 : 5} value={item.text} disabled={!canEdit} placeholder={item.ref ? "덧붙일 설명(선택)" : "본문(빈 줄로 문단 구분)"} onChange={(e) => onChange({ ...item, text: e.target.value.slice(0, 20000) })} data-testid="item-text" />
    </div>
  );
}

type Ref = NonNullable<EbookItem["ref"]>;

function SourcePicker({ onPick }: { onPick: (ref: Ref) => void }) {
  const [kind, setKind] = React.useState<EbookSourceKind>("webtoon");
  const [id, setId] = React.useState("");
  const [options, setOptions] = React.useState<{ value: string; label: string }[]>([]);
  const onOptions = React.useCallback((o: { value: string; label: string }[]) => setOptions(o), []);
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="source-picker">
      <NativeSelect aria-label="불러올 종류" className="w-28" value={kind} onChange={(e) => { setKind(e.target.value as EbookSourceKind); setId(""); }} options={EBOOK_SOURCE_KINDS} />
      {kind === "webtoon" ? <EpisodeOptions onOptions={onOptions} /> : kind === "accidentCase" ? <CaseOptions onOptions={onOptions} /> : <ContentOptions key={kind} kind={kind} onOptions={onOptions} />}
      <NativeSelect aria-label="불러올 콘텐츠" className="w-56" value={id} onChange={(e) => setId(e.target.value)} options={[{ value: "", label: options.length ? "선택하세요" : "불러올 항목 없음" }, ...options]} data-testid="source-select" />
      <Button
        size="sm"
        variant="outline"
        disabled={!id}
        data-testid="add-source"
        onClick={() => {
          const o = options.find((x) => x.value === id);
          if (o) onPick({ kind, id, title: o.label.replace(/ \(.*\)$/, "") });
          setId("");
        }}
      >
        <Plus /> 불러오기
      </Button>
    </div>
  );
}

function ContentOptions({ kind, onOptions }: { kind: Exclude<EbookSourceKind, "webtoon" | "accidentCase">; onOptions: (o: { value: string; label: string }[]) => void }) {
  const { profile } = useSession();
  const { data } = useContents(profile.orgId, kind);
  React.useEffect(() => onOptions(data.map((x) => ({ value: x.id, label: `${x.title} (${x.pages.length}쪽)` }))), [data, onOptions]);
  return null;
}
function EpisodeOptions({ onOptions }: { onOptions: (o: { value: string; label: string }[]) => void }) {
  const { profile } = useSession();
  const { data } = useEpisodes(profile.orgId);
  React.useEffect(() => onOptions(data.map((x) => ({ value: x.id, label: `${x.basics.title} (${x.editor ? "편집본 있음" : "편집본 없음"})` }))), [data, onOptions]);
  return null;
}
function CaseOptions({ onOptions }: { onOptions: (o: { value: string; label: string }[]) => void }) {
  const { profile } = useSession();
  const { data } = useAccidentCases(profile.orgId);
  React.useEffect(() => onOptions(data.filter((x) => !x.deleted).map((x) => ({ value: x.id, label: `${x.title} (${x.source?.status === "verified" ? "검증됨" : "미검증"})` }))), [data, onOptions]);
  return null;
}

/* ───────────── 미리보기·출력 ───────────── */

function StepExport({ c, brand, canEdit, reviewed, onReviewed }: { c: EbookContent; brand: BrandProfile | null; canEdit: boolean; reviewed: boolean; onReviewed: (v: boolean) => void }) {
  const [built, setBuilt] = React.useState<BuiltBook | null>(null);
  const [thumbs, setThumbs] = React.useState<string[]>([]);
  const [progress, setProgress] = React.useState<string | null>(null);
  const [ratio, setRatio] = React.useState(2);
  const itemCount = (c.copy?.chapters ?? []).reduce((a, ch) => a + ch.items.length, 0);

  const run = async (fn: () => Promise<void>, fail: string) => {
    setProgress("준비 중…");
    try {
      await fn();
    } catch (e) {
      notifyError(e, fail);
    } finally {
      setProgress(null);
    }
  };
  const ensure = async () => {
    if (built) return built;
    const { buildBook } = await import("./build");
    const b = await buildBook(c, brand, setProgress);
    setBuilt(b);
    return b;
  };

  if (!itemCount) return <EmptyState icon={BookOpen} title="수록할 내용이 없습니다." description="구성·챕터 단계에서 챕터와 항목을 추가하세요." />;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>4. 미리보기·출력</CardTitle>
          <CardDescription>표지 → 머리말 → 목차 → 챕터 → 참고문헌·출처 → 판권 순으로 쪽을 배치합니다. PDF는 판형({c.basics.trim}) 크기, EPUB은 전자책 리더용(EPUB 3)입니다.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button
            variant="outline"
            disabled={Boolean(progress)}
            data-testid="build-preview"
            onClick={() =>
              run(async () => {
                const { buildBook, previewPages } = await import("./build");
                const b = await buildBook(c, brand, setProgress);
                setBuilt(b);
                setProgress("미리보기 그리는 중…");
                setThumbs(await previewPages(b));
              }, "미리보기 만들기 실패")
            }
          >
            {progress ? <Loader2 className="animate-spin" /> : <BookOpen />} {built ? "최신 내용으로 다시 만들기" : "미리보기 만들기"}
          </Button>
          {progress && <p className="text-xs text-muted-foreground" aria-live="polite">{progress}</p>}
          {built && (
            <div className="space-y-2">
              <p className="text-sm" data-testid="ebook-page-count">
                총 {built.layout.pages.length}쪽 · 목차 {built.layout.toc.length}항목
              </p>
              {built.missing.length > 0 && (
                <p className="rounded-md border border-warning/50 bg-warning/10 p-2 text-xs" data-testid="ebook-missing">
                  <AlertTriangle className="mr-1 inline size-3.5" /> 찾을 수 없는 콘텐츠: {built.missing.join(", ")} — 구성에서 빼거나 다시 불러오세요.
                </p>
              )}
              <ol className="space-y-0.5 text-xs text-muted-foreground">
                {built.layout.toc.map((t, i) => (
                  <li key={i}>
                    {t.title} ······ {t.page}
                  </li>
                ))}
              </ol>
              {thumbs.length > 0 && (
                <div className="flex max-h-[28rem] flex-wrap gap-2 overflow-auto rounded-md border p-2" data-testid="ebook-thumbs">
                  {thumbs.map((src, i) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={i} src={src} alt={`${built.layout.pages[i]?.label ?? ""} ${i + 1}쪽`} className="h-40 w-auto border bg-white shadow-sm" />
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">파일 저장</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className={`rounded-lg border p-3 ${reviewed ? "border-success/40 bg-success/5" : "border-warning/50 bg-warning/10"}`}>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={reviewed} disabled={!canEdit} onChange={(e) => onReviewed(e.target.checked)} data-testid="review-check" />
              <span>수록 내용(법령·사례 출처, AI 생성 문구·이미지, 개인정보 포함 여부)을 사람이 검토했습니다. AI 검토 결과는 최종적인 법적 적합성·안전성을 보증하지 않습니다.</span>
            </label>
            {!reviewed && <p className="mt-1 text-xs text-muted-foreground">검토 확인 후 저장할 수 있습니다.</p>}
          </div>
          <label className="flex items-center gap-2 text-sm">
            PDF 해상도
            <NativeSelect aria-label="PDF 해상도" className="w-32" value={String(ratio)} onChange={(e) => setRatio(Number(e.target.value))} options={[{ value: "1", label: "보통(1x)" }, { value: "2", label: "인쇄(2x)" }]} />
          </label>
          <div className="grid gap-2 sm:grid-cols-3">
            <Button disabled={!reviewed || Boolean(progress)} data-testid="export-ebook-pdf" onClick={() => run(async () => { const b = await ensure(); const { saveBookPdf } = await import("./build"); await saveBookPdf(c, b, ratio, setProgress); notifySuccess("PDF를 저장했습니다."); }, "PDF 저장 실패")}>
              <Download /> PDF
            </Button>
            <Button variant="outline" disabled={!reviewed || Boolean(progress)} data-testid="export-ebook-epub" onClick={() => run(async () => { const b = await ensure(); const { saveBookEpub } = await import("./build"); await saveBookEpub(c, b, setProgress); notifySuccess("EPUB을 저장했습니다."); }, "EPUB 저장 실패")}>
              <BookOpen /> EPUB
            </Button>
            <Button
              variant="outline"
              disabled={!reviewed || Boolean(progress)}
              data-testid="export-ebook-json"
              onClick={async () => {
                const { saveBlob } = await import("@/components/design/render");
                saveBlob(new Blob([JSON.stringify({ format: "safety-content-studio/ebook", version: 1, title: c.title, basics: c.basics, book: c.copy, pages: c.pages }, null, 2)], { type: "application/json" }), `${baseFileName(c.title)}.json`);
              }}
            >
              <FileJson /> 구성 JSON
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">외부 서점·플랫폼 등록은 하지 않습니다. 저장한 파일을 배포하기 전에 사내 승인 절차를 거치세요.</p>
        </CardContent>
      </Card>
    </div>
  );
}
