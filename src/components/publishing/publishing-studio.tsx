"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, Check, ClipboardCopy, Download, ExternalLink, Globe, Loader2, Package, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { apiFetch } from "@/lib/api-client";
import { useBrands } from "@/lib/data/hooks";
import { loadContentOnce, loadEpisodeWithPanels, recordPublished, updateContent, useContent, useProjectDoc } from "@/lib/data/content";
import { useTemplates } from "@/lib/data/templates";
import { notifyError, notifySuccess } from "@/lib/notify";
import { orgFileUrl, loadImageElement } from "@/lib/storage-proxy";
import { composeThumbnail, slotImage } from "@/lib/design/compose";
import { fillSlots, type FileRef } from "@/lib/design/templates";
import { buildPostHtml, cardnewsImagePlan, EMPTY_POST, postPlainText, posterImagePlan, safeUrl, webtoonImagePlan, type PlanImage } from "@/lib/content/publishing";
import { imageSizeFor, PUBLISHING_STEPS, THUMB_SIZES, type PublishingBasics, type PublishingContent, type PublishingPost } from "@/lib/domain/content";
import { currentImage, type EditorDoc, type WebtoonPanel } from "@/lib/domain/webtoon";
import type { BrandProfile } from "@/lib/domain/types";
import { formatDate } from "@/lib/utils";
import { useCostConfirm } from "@/components/ai/cost-confirm";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { DesignCanvas } from "@/components/design/design-canvas";
import { DesignEditor } from "@/components/design/design-editor";
import { canvasToBlob, renderDoc, safeBaseName, saveBlob } from "@/components/design/render";
import { StudioShell } from "@/components/content/studio-shell";
import { PublishingBasicsForm, TemplateSelect, validateCommon } from "@/components/content/content-forms";
import { usePublishingSources } from "@/components/content/content-list";
import { ImagePanel } from "@/components/content/image-panel";
import { AiEditPanel, type FieldChange } from "@/components/content/ai-edit-panel";
import { listToText, textToList, useContentStudio } from "@/components/content/use-content-studio";
import { AI_DISCLAIMER } from "@/components/webtoon/context";

/* ---------------- 원본 콘텐츠 불러오기 ---------------- */

interface LoadedSource {
  title: string;
  plan: PlanImage[];
  /** 썸네일 기본 이미지(원본의 대표 이미지) */
  image: FileRef | null;
  render: (p: PlanImage) => Promise<HTMLCanvasElement>;
  aiUsed: boolean;
}

async function panelCanvas(panel: WebtoonPanel | undefined): Promise<HTMLCanvasElement> {
  const img = panel ? currentImage(panel) : null;
  if (!img) throw new Error("컷 이미지가 없습니다.");
  const el = await loadImageElement(await orgFileUrl(img.path));
  const c = document.createElement("canvas");
  c.width = el.naturalWidth;
  c.height = el.naturalHeight;
  c.getContext("2d")!.drawImage(el, 0, 0);
  return c;
}

async function loadSource(orgId: string, b: PublishingBasics): Promise<LoadedSource | null> {
  if (!b.sourceId || b.sourceKind === "none") return null;
  if (b.sourceKind === "webtoon") {
    const r = await loadEpisodeWithPanels(orgId, b.sourceId);
    if (!r) throw new Error("원본 웹툰을 찾을 수 없습니다. 삭제되었는지 확인하세요.");
    const { ep, panels } = r;
    const editor = ep.editor;
    const first = panels.map((p) => currentImage(p)).find(Boolean);
    return {
      title: ep.basics.title,
      plan: webtoonImagePlan(editor, panels),
      image: first ? { path: first.path, url: first.url } : null,
      aiUsed: panels.some((p) => p.images?.some((i) => i.kind !== "upload")),
      render: (p) => (p.kind === "webtoon-slice" && editor ? renderDoc(editor, { panels, area: p.area }) : panelCanvas(panels.find((x) => x.id === p.panelId))),
    };
  }
  const c = await loadContentOnce(b.sourceId);
  if (!c || c.deleted || (c.kind !== "poster" && c.kind !== "cardnews")) throw new Error("원본 콘텐츠를 찾을 수 없습니다. 삭제되었는지 확인하세요.");
  const pages = c.pages;
  const docAt = (i: number): EditorDoc => {
    const d = pages[i]?.doc;
    if (!d) throw new Error(`원본의 ${i + 1}쪽 디자인이 없습니다.`);
    return d;
  };
  return {
    title: c.title,
    plan: c.kind === "poster" ? posterImagePlan(c.copy) : cardnewsImagePlan(c.copy, pages.length),
    image: pages.map((p) => slotImage(p.doc)).find(Boolean) ?? null,
    aiUsed: c.images.some((i) => i.kind === "generate") || c.copyMeta?.generatedBy === "ai",
    render: (p) => {
      const d = docAt(p.pageIndex ?? 0);
      // 홈페이지 게시용: 가로 1200px 이하로 맞춤
      return renderDoc(d, { pixelRatio: Math.min(1, 1200 / d.width) });
    },
  };
}

function useSource(orgId: string, b: PublishingBasics) {
  const [state, setState] = React.useState<{ key: string; source: LoadedSource | null; error: string | null }>({ key: "", source: null, error: null });
  const key = `${b.sourceKind}:${b.sourceId ?? ""}`;
  React.useEffect(() => {
    let alive = true;
    loadSource(orgId, b)
      .then((source) => alive && setState({ key, source, error: null }))
      .catch((e: Error) => alive && setState({ key, source: null, error: e.message }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, key]);
  return { loading: state.key !== key, source: state.key === key ? state.source : null, error: state.key === key ? state.error : null };
}

/* ---------------- 스튜디오 ---------------- */

export function PublishingStudio() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error } = useContent(id);
  const c = data?.kind === "publishing" ? data : null;
  const project = useProjectDoc(c?.projectId);
  const st = useContentStudio(c, "basics");
  const { data: brands } = useBrands(st.profile.orgId);

  if (loading) return <Skeleton className="h-96 w-full" />;
  if (error || !c || c.deleted)
    return <EmptyState icon={Globe} title="게시자료를 찾을 수 없습니다." description={error ? String((error as Error).message) : "삭제되었거나 접근 권한이 없습니다."} action={<Button asChild variant="outline"><Link href="/publishing">목록으로</Link></Button>} />;
  const brand = brands.find((b) => b.id === c.basics.brandId) ?? null;

  return (
    <StudioShell backHref="/publishing" title={c.title} steps={PUBLISHING_STEPS} current={st.current} onStep={st.goto} canEdit={st.canEdit} project={project}>
      <Body c={c} brand={brand} brands={brands} st={st} />
    </StudioShell>
  );
}

function Body({ c, brand, brands, st }: { c: PublishingContent; brand: BrandProfile | null; brands: BrandProfile[]; st: ReturnType<typeof useContentStudio> }) {
  const src = useSource(st.profile.orgId, c.basics);
  return (
    <>
      {src.error && (
        <p className="mb-3 flex items-center gap-1.5 rounded-md border border-destructive/40 bg-destructive/5 p-2 text-sm text-destructive" data-testid="source-error">
          <AlertTriangle className="size-4" /> {src.error}
        </p>
      )}
      {st.current === "basics" && <StepBasics c={c} brands={brands} canEdit={st.canEdit} onNext={() => st.goto("post")} />}
      {st.current === "post" && <StepPost c={c} plan={src.source?.plan ?? []} canEdit={st.canEdit} onNext={() => st.goto("thumbnail")} />}
      {st.current === "thumbnail" && <StepThumbnails c={c} brand={brand} sourceImage={src.source?.image ?? null} canEdit={st.canEdit} />}
      {st.current === "package" && <StepPackage c={c} brand={brand} source={src.source} sourceLoading={src.loading} st={st} />}
    </>
  );
}

function StepBasics({ c, brands, canEdit, onNext }: { c: PublishingContent; brands: BrandProfile[]; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const sources = usePublishingSources(profile.orgId);
  const [v, setV] = React.useState(c.basics);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const save = async (next: boolean) => {
    const e = validateCommon(v);
    if (!v.sourceId) e.source = "게시할 원본 콘텐츠를 선택하세요.";
    if (v.homepageUrl && !safeUrl(v.homepageUrl)) e.url = "http(s) 주소를 입력하세요.";
    setErrors(e);
    if (Object.keys(e).length) return notifyError(new Error(Object.values(e)[0]), "입력 확인");
    setSaving(true);
    try {
      await updateContent(profile, c.id, { basics: v, title: v.title });
      notifySuccess("저장했습니다.", v.sourceId !== c.basics.sourceId && c.copy ? "원본이 바뀌었습니다. 게시글을 다시 생성하거나 수정하세요." : undefined);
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
        <CardTitle>1. 원본 선택</CardTitle>
        <CardDescription>완성된 웹툰·포스터·카드뉴스를 바탕으로 홈페이지 게시글·썸네일·HTML·ZIP을 만듭니다. 외부 홈페이지에 자동 게시하지 않습니다.</CardDescription>
      </CardHeader>
      <CardContent>
        <PublishingBasicsForm value={v} onChange={setV} brands={brands} errors={errors} disabled={!canEdit || saving} sources={sources} />
      </CardContent>
      {canEdit && (
        <CardFooter className="justify-end gap-2">
          <Button variant="outline" onClick={() => save(false)} disabled={saving} data-testid="save-basics">
            <Save /> 저장
          </Button>
          <Button onClick={() => save(true)} disabled={saving}>
            저장 후 다음
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}

/* ---------------- 게시글 ---------------- */

function PostForm({ value, onChange, plan, disabled }: { value: PublishingPost; onChange: (v: PublishingPost) => void; plan: PlanImage[]; disabled?: boolean }) {
  const set = <K extends keyof PublishingPost>(k: K, x: PublishingPost[K]) => onChange({ ...value, [k]: x });
  const list = (k: "causes" | "hazards" | "preventions" | "rules", label: string) => (
    <Field label={`${label}(한 줄에 하나)`} htmlFor={`pp-${k}`}>
      <Textarea id={`pp-${k}`} rows={4} value={listToText(value[k])} onChange={(e) => set(k, textToList(e.target.value))} />
    </Field>
  );
  return (
    <fieldset className="grid gap-3 md:grid-cols-2" disabled={disabled} data-testid="post-form">
      <Field label="게시글 제목" htmlFor="pp-title" className="md:col-span-2">
        <Input id="pp-title" value={value.title} onChange={(e) => set("title", e.target.value)} />
      </Field>
      <Field label="썸네일 문구" htmlFor="pp-thumb">
        <Input id="pp-thumb" value={value.thumbnailText} onChange={(e) => set("thumbnailText", e.target.value)} />
      </Field>
      <Field label="해시태그(띄어쓰기로 구분)" htmlFor="pp-tags">
        <Input id="pp-tags" value={value.hashtags.join(" ")} onChange={(e) => set("hashtags", e.target.value.split(/\s+/).filter(Boolean).slice(0, 15))} />
      </Field>
      <Field label="도입 문구" htmlFor="pp-intro" className="md:col-span-2">
        <Textarea id="pp-intro" rows={3} value={value.intro} onChange={(e) => set("intro", e.target.value)} />
      </Field>
      <Field label="제작 배경" htmlFor="pp-bg">
        <Textarea id="pp-bg" rows={3} value={value.background} onChange={(e) => set("background", e.target.value)} />
      </Field>
      <Field label="산업재해 사례 요약" htmlFor="pp-case">
        <Textarea id="pp-case" rows={3} value={value.caseSummary} onChange={(e) => set("caseSummary", e.target.value)} />
      </Field>
      {list("causes", "사고 발생 원인")}
      {list("hazards", "주요 위험요인")}
      <div className="space-y-2 md:col-span-2" data-testid="post-laws">
        <div className="flex items-center gap-2 text-sm font-medium">
          관련 법령 <Badge variant="warning">미검증 · 원문 확인 필요</Badge>
        </div>
        {value.laws.map((l, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_140px_1.5fr_auto]">
            <Input aria-label={`법령명 ${i + 1}`} value={l.name} onChange={(e) => set("laws", value.laws.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="법령명" />
            <Input aria-label={`조문 ${i + 1}`} value={l.article} onChange={(e) => set("laws", value.laws.map((x, j) => (j === i ? { ...x, article: e.target.value } : x)))} placeholder="조문" />
            <Input aria-label={`내용 ${i + 1}`} value={l.note} onChange={(e) => set("laws", value.laws.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} placeholder="관련 내용" />
            <Button type="button" variant="ghost" size="icon" aria-label="법령 삭제" onClick={() => set("laws", value.laws.filter((_, j) => j !== i))}>
              <Trash2 />
            </Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => set("laws", [...value.laws, { name: "", article: "", note: "" }].slice(0, 10))}>
          <Plus /> 법령 추가
        </Button>
        <p className="text-xs text-muted-foreground">AI가 제안한 법령명·조문은 틀릴 수 있습니다. 국가법령정보센터 원문으로 확인한 후 게시하세요.</p>
      </div>
      {list("preventions", "재해 예방대책")}
      {list("rules", "핵심 안전수칙")}
      <Field label="마무리 문구" htmlFor="pp-closing" className="md:col-span-2">
        <Textarea id="pp-closing" rows={2} value={value.closing} onChange={(e) => set("closing", e.target.value)} />
      </Field>
      <Field label="SEO 제목" htmlFor="pp-seot" hint={`${value.seoTitle.length}자 · 60자 이내 권장`}>
        <Input id="pp-seot" value={value.seoTitle} onChange={(e) => set("seoTitle", e.target.value)} />
      </Field>
      <Field label="SEO 설명" htmlFor="pp-seod" hint={`${value.seoDescription.length}자 · 160자 이내 권장`}>
        <Textarea id="pp-seod" rows={2} value={value.seoDescription} onChange={(e) => set("seoDescription", e.target.value)} />
      </Field>
      <div className="space-y-2 md:col-span-2" data-testid="post-alts">
        <p className="text-sm font-medium">이미지 대체 텍스트(시각장애인·검색엔진용)</p>
        {plan.length === 0 && <p className="text-xs text-muted-foreground">원본 이미지 정보를 불러오는 중이거나 이미지가 없습니다.</p>}
        {plan.map((p, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[100px_1fr]">
            <span className="pt-2 text-xs text-muted-foreground">{p.label}</span>
            <Input aria-label={`${p.label} 대체 텍스트`} value={value.altTexts[i] ?? ""} onChange={(e) => set("altTexts", plan.map((_, j) => (j === i ? e.target.value : (value.altTexts[j] ?? ""))))} />
          </div>
        ))}
      </div>
    </fieldset>
  );
}

function postDiff(a: PublishingPost, b: PublishingPost): FieldChange[] {
  const j = (x: string[]) => x.join(" / ");
  return [
    { label: "제목", before: a.title, after: b.title },
    { label: "썸네일 문구", before: a.thumbnailText, after: b.thumbnailText },
    { label: "도입", before: a.intro, after: b.intro },
    { label: "제작 배경", before: a.background, after: b.background },
    { label: "사례 요약", before: a.caseSummary, after: b.caseSummary },
    { label: "원인", before: j(a.causes), after: j(b.causes) },
    { label: "위험요인", before: j(a.hazards), after: j(b.hazards) },
    { label: "법령", before: a.laws.map((l) => `${l.name} ${l.article}`).join(" / "), after: b.laws.map((l) => `${l.name} ${l.article}`).join(" / ") },
    { label: "예방대책", before: j(a.preventions), after: j(b.preventions) },
    { label: "안전수칙", before: j(a.rules), after: j(b.rules) },
    { label: "마무리", before: a.closing, after: b.closing },
    { label: "해시태그", before: a.hashtags.join(" "), after: b.hashtags.join(" ") },
    { label: "SEO 제목", before: a.seoTitle, after: b.seoTitle },
    { label: "SEO 설명", before: a.seoDescription, after: b.seoDescription },
  ];
}

function StepPost({ c, plan, canEdit, onNext }: { c: PublishingContent; plan: PlanImage[]; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const { confirmCost, costDialog } = useCostConfirm();
  const [draft, setDraft] = React.useState<PublishingPost>({ ...EMPTY_POST, ...(c.copy ?? {}) });
  const [proposal, setProposal] = React.useState<{ copy: PublishingPost; model: string } | null>(null);
  const [verified, setVerified] = React.useState(Boolean(c.copyMeta?.verified));
  const [busy, setBusy] = React.useState<"ai" | "save" | null>(null);

  const generate = async () => {
    const est = await confirmCost("AI 홈페이지 게시글 생성", { kind: "text", inputChars: 5000, maxOutputTokens: 5000 });
    if (!est) return;
    setBusy("ai");
    try {
      setProposal(await apiFetch(`/api/contents/${c.id}/copy`, { method: "POST", json: { mode: "create", confirm: true, force: true } }));
    } catch (e) {
      notifyError(e, "AI 게시글 생성 실패");
    } finally {
      setBusy(null);
    }
  };
  const save = async (copy: PublishingPost, meta: { generatedBy?: "ai" | "manual"; model?: string; instruction?: string } = {}, v = verified) => {
    setBusy("save");
    try {
      const revisions = [...(c.copyMeta?.revisions ?? []), ...(meta.instruction ? [{ instruction: meta.instruction, at: new Date().toISOString(), by: profile.displayName }] : [])].slice(-30);
      await updateContent(profile, c.id, { copy, copyMeta: { generatedBy: meta.generatedBy ?? c.copyMeta?.generatedBy ?? "manual", model: meta.model ?? c.copyMeta?.model ?? "", verified: v, revisions } });
      return true;
    } catch (e) {
      notifyError(e, "저장 실패");
      return false;
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>2. 게시글</CardTitle>
            <CardDescription>원본 콘텐츠를 바탕으로 AI가 게시글 제목·도입·배경·사례 요약·원인·위험요인·법령·예방대책·안전수칙·해시태그·대체 텍스트·SEO 문구를 제안합니다.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {canEdit && (
              <Button onClick={generate} disabled={Boolean(busy) || !c.basics.sourceId} data-testid="gen-copy">
                {busy === "ai" ? <Loader2 className="animate-spin" /> : <Sparkles />} AI 게시글 제안 받기
              </Button>
            )}
            {proposal && (
              <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm" data-testid="copy-proposal">
                <p className="flex items-center gap-1 text-xs">
                  <AlertTriangle className="size-3.5 text-warning" /> {AI_DISCLAIMER} 관련 법령은 반드시 원문을 확인하세요.
                </p>
                <p className="text-base font-bold">{proposal.copy.title}</p>
                <p className="line-clamp-3">{proposal.copy.intro}</p>
                <p className="text-xs text-muted-foreground">
                  원인 {proposal.copy.causes.length} · 위험요인 {proposal.copy.hazards.length} · 법령 {proposal.copy.laws.length}(미검증) · 예방대책 {proposal.copy.preventions.length} · 수칙 {proposal.copy.rules.length}
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={async () => {
                      setDraft(proposal.copy);
                      setVerified(false);
                      if (await save(proposal.copy, { generatedBy: "ai", model: proposal.model }, false)) notifySuccess("AI 게시글을 적용했습니다.", "내용을 검토하고 필요한 부분을 고치세요.");
                      setProposal(null);
                    }}
                    data-testid="apply-copy"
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
          <CardContent className="pt-6">
            <PostForm value={draft} onChange={setDraft} plan={plan} disabled={!canEdit} />
          </CardContent>
          {canEdit && (
            <CardFooter className="flex-wrap justify-between gap-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} data-testid="copy-verified" />
                사실관계·법령 원문을 확인했습니다.
              </label>
              <div className="flex gap-2">
                <Button variant="outline" onClick={async () => (await save(draft)) && notifySuccess("게시글을 저장했습니다.")} disabled={Boolean(busy)} data-testid="save-copy">
                  <Save /> 저장
                </Button>
                <Button
                  onClick={async () => {
                    if (await save(draft)) onNext();
                  }}
                  disabled={Boolean(busy)}
                >
                  저장 후 다음
                </Button>
              </div>
            </CardFooter>
          )}
        </Card>
      </div>
      {canEdit && c.copy && (
        <div>
          <AiEditPanel<PublishingPost>
            contentId={c.id}
            current={() => draft}
            diff={(p) => postDiff(draft, p)}
            onApply={async (p, instruction) => {
              setDraft(p);
              setVerified(false);
              if (await save(p, { generatedBy: "ai", instruction }, false)) notifySuccess("수정안을 적용했습니다.");
            }}
            examples="예: 도입 문구를 현장 근로자 눈높이로 쉽게, 해시태그 5개로"
          />
        </div>
      )}
      {costDialog}
    </div>
  );
}

/* ---------------- 썸네일 ---------------- */

function StepThumbnails({ c, brand, sourceImage, canEdit }: { c: PublishingContent; brand: BrandProfile | null; sourceImage: FileRef | null; canEdit: boolean }) {
  const { profile } = useSession();
  const { data: templates } = useTemplates(profile.orgId);
  const [size, setSize] = React.useState<string>("og");
  const [custom, setCustom] = React.useState({ w: 1000, h: 1000 });
  const [tpl, setTpl] = React.useState("thumb-image");
  const [sel, setSel] = React.useState(0);
  const [del, setDel] = React.useState<string | null>(null);
  const latest = React.useRef(c);
  React.useEffect(() => {
    latest.current = c;
  }, [c]);
  const thumbs = c.pages;
  const index = Math.min(sel, Math.max(0, thumbs.length - 1));
  const page = thumbs[index];

  const add = async () => {
    const s = THUMB_SIZES.find((x) => x.value === size)!;
    const w = size === "custom" ? custom.w : s.width;
    const h = size === "custom" ? custom.h : s.height;
    if (!(w >= 200 && w <= 4000 && h >= 200 && h <= 4000)) return notifyError(new Error("사용자 지정 크기는 가로·세로 200~4000px로 입력하세요."), "크기 확인");
    const label = size === "custom" ? `사용자 지정 ${w}×${h}` : s.label;
    const p = composeThumbnail({ templateKey: tpl, width: w, height: h, label, post: c.copy, title: c.title, brand, image: sourceImage, templates });
    try {
      await updateContent(profile, c.id, { pages: [...latest.current.pages, p] });
      setSel(latest.current.pages.length);
      notifySuccess(`썸네일(${w}×${h})을 추가했습니다.`, sourceImage ? "원본의 대표 이미지를 넣었습니다." : "원본 이미지가 없어 이미지 자리를 비워 두었습니다.");
    } catch (e) {
      notifyError(e, "썸네일 추가 실패");
    }
  };

  return (
    <div className="space-y-3">
      <Card>
        <CardHeader>
          <CardTitle>3. 썸네일</CardTitle>
          <CardDescription>게시판·SNS 공유용 썸네일을 비율별로 만들 수 있습니다. 원본의 대표 이미지와 썸네일 문구가 자동으로 들어가며 편집기에서 고칠 수 있습니다.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {canEdit && (
            <div className="flex flex-wrap items-end gap-2">
              <Field label="크기" htmlFor="th-size">
                <NativeSelect id="th-size" className="w-56" value={size} onChange={(e) => setSize(e.target.value)} options={THUMB_SIZES.map((s) => ({ value: s.value, label: s.label }))} />
              </Field>
              {size === "custom" && (
                <>
                  <Field label="가로(px)" htmlFor="th-w">
                    <Input id="th-w" type="number" className="w-24" value={custom.w} onChange={(e) => setCustom({ ...custom, w: Number(e.target.value) })} />
                  </Field>
                  <Field label="세로(px)" htmlFor="th-h">
                    <Input id="th-h" type="number" className="w-24" value={custom.h} onChange={(e) => setCustom({ ...custom, h: Number(e.target.value) })} />
                  </Field>
                </>
              )}
              <Field label="템플릿" htmlFor="th-tpl">
                <TemplateSelect id="th-tpl" kind="thumbnail" value={tpl} onChange={setTpl} />
              </Field>
              <Button onClick={add} data-testid="add-thumb">
                <Plus /> 썸네일 추가
              </Button>
            </div>
          )}
          {thumbs.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1" data-testid="thumb-list">
              {thumbs.map((p, i) => (
                <div key={p.id} className={`shrink-0 rounded-md border bg-white p-1 ${i === index ? "ring-2 ring-primary" : ""}`}>
                  <button type="button" onClick={() => setSel(i)} className="block" data-testid={`thumb-${i}`}>
                    <DesignCanvas doc={p.doc} scale={120 / p.doc.width} />
                  </button>
                  <div className="mt-0.5 flex items-center justify-between gap-1">
                    <span className="max-w-[90px] truncate text-[10px]">{p.label ?? `${p.doc.width}×${p.doc.height}`}</span>
                    {canEdit && (
                      <button type="button" aria-label="썸네일 삭제" className="text-muted-foreground hover:text-destructive" onClick={() => setDel(p.id)}>
                        <Trash2 className="size-3" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      {page ? (
        <DesignEditor
          key={page.id}
          initial={page.doc}
          readOnly={!canEdit}
          onSave={async (doc) => {
            const cur = latest.current;
            await updateContent(profile, cur.id, { pages: cur.pages.map((p) => (p.id === page.id ? { ...p, doc } : p)) });
          }}
          brandLogo={brand?.logo ?? null}
          resizable="none"
          templateKind="thumbnail"
          templateName={`${c.title} 썸네일`}
          note={<span>{page.label} · {page.doc.width}×{page.doc.height}px</span>}
          side={(api) =>
            canEdit ? (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">썸네일 이미지</CardTitle>
                </CardHeader>
                <CardContent>
                  <ImagePanel
                    compact
                    content={c}
                    target={page.id}
                    size={imageSizeFor(page.doc.width, page.doc.height)}
                    defaultPrompt={c.copy ? `${c.copy.title}. ${c.copy.intro}`.slice(0, 400) : ""}
                    selectedPath={slotImage(api.doc)?.path ?? null}
                    onUse={(img) => api.commit(fillSlots(api.doc, { image: { path: img.path, url: img.url } }))}
                    canEdit={canEdit}
                    hasCharacters={false}
                  />
                </CardContent>
              </Card>
            ) : null
          }
        />
      ) : (
        <EmptyState title="썸네일이 없습니다." description="크기와 템플릿을 고르고 [썸네일 추가]를 누르세요. 썸네일 없이 게시자료를 만들 수도 있습니다." />
      )}
      <ConfirmDialog
        open={Boolean(del)}
        onOpenChange={(o) => !o && setDel(null)}
        title="이 썸네일을 삭제할까요?"
        description="편집한 내용이 삭제되며 되돌릴 수 없습니다. 생성한 이미지 파일은 이미지 후보에 남습니다."
        confirmLabel="삭제"
        destructive
        onConfirm={async () => {
          try {
            await updateContent(profile, c.id, { pages: latest.current.pages.filter((p) => p.id !== del) });
            setSel(0);
            notifySuccess("썸네일을 삭제했습니다.");
          } catch (e) {
            notifyError(e, "삭제 실패");
          }
        }}
      />
    </div>
  );
}

/* ---------------- 미리보기·패키지 ---------------- */

interface Prepared {
  images: { name: string; blob: Blob; preview: string; alt: string }[];
  thumbs: { name: string; blob: Blob; preview: string }[];
}

async function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

function StepPackage({ c, brand, source, sourceLoading, st }: { c: PublishingContent; brand: BrandProfile | null; source: LoadedSource | null; sourceLoading: boolean; st: ReturnType<typeof useContentStudio> }) {
  const { profile } = useSession();
  const [prepared, setPrepared] = React.useState<Prepared | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [progress, setProgress] = React.useState("");
  const [url, setUrl] = React.useState(c.published?.url ?? "");
  const [pubOpen, setPubOpen] = React.useState(false);
  const post = c.copy;
  const base = safeBaseName(c.title, "post");
  const homepage = c.basics.homepageUrl || brand?.homepageUrl || "";
  const aiNotice = Boolean(source?.aiUsed || c.copyMeta?.generatedBy === "ai" || c.images.some((i) => i.kind === "generate"));

  const prepare = async () => {
    if (!source) return;
    setBusy("prepare");
    try {
      const images: Prepared["images"] = [];
      for (const [i, p] of source.plan.entries()) {
        setProgress(`원본 이미지 ${i + 1}/${source.plan.length}`);
        const canvas = await source.render(p);
        const blob = await canvasToBlob(canvas, "image/jpeg", 0.9);
        images.push({ name: `images/${String(i + 1).padStart(2, "0")}.jpg`, blob, preview: await blobToDataUrl(blob), alt: post?.altTexts[i] || p.label });
      }
      const thumbs: Prepared["thumbs"] = [];
      for (const [i, t] of c.pages.entries()) {
        setProgress(`썸네일 ${i + 1}/${c.pages.length}`);
        const blob = await canvasToBlob(await renderDoc(t.doc), "image/jpeg", 0.9);
        thumbs.push({ name: `images/thumbnail_${t.doc.width}x${t.doc.height}${i ? `_${i + 1}` : ""}.jpg`, blob, preview: await blobToDataUrl(blob) });
      }
      setPrepared({ images, thumbs });
    } catch (e) {
      notifyError(e, "패키지 준비 실패");
    } finally {
      setBusy(null);
      setProgress("");
    }
  };

  const html = (forZip: boolean) =>
    post && prepared
      ? buildPostHtml(post, {
          images: prepared.images.map((im) => ({ src: forZip ? im.name : im.preview, alt: im.alt })),
          thumbnail: prepared.thumbs[0] ? (forZip ? prepared.thumbs[0].name : undefined) : undefined,
          company: brand?.companyName,
          homepageUrl: homepage,
          aiNotice,
        })
      : "";

  const downloadZip = async () => {
    if (!post || !prepared) return;
    setBusy("zip");
    try {
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      zip.file("post.html", html(true));
      zip.file("post.txt", postPlainText(post));
      zip.file(
        "seo.txt",
        [`[SEO 제목]\n${post.seoTitle}`, `[SEO 설명]\n${post.seoDescription}`, `[해시태그]\n${post.hashtags.map((t) => (t.startsWith("#") ? t : `#${t}`)).join(" ")}`, `[썸네일 문구]\n${post.thumbnailText}`, `[이미지 대체 텍스트]\n${prepared.images.map((im) => `${im.name}: ${im.alt}`).join("\n")}`].join("\n\n"),
      );
      zip.file(
        "laws_and_preventions.txt",
        [
          "[관련 법령 — AI 제안, 미검증]",
          "※ 아래 법령명·조문은 AI가 제안한 것으로 틀릴 수 있습니다. 국가법령정보센터(law.go.kr) 원문으로 확인한 후 게시하세요.",
          ...post.laws.filter((l) => l.name.trim()).map((l) => `- ${l.name} ${l.article}${l.note ? ` — ${l.note}` : ""}`),
          "",
          "[재해 예방대책]",
          ...post.preventions.map((x) => `- ${x}`),
          "",
          "[핵심 안전수칙]",
          ...post.rules.map((x) => `- ${x}`),
        ].join("\n"),
      );
      for (const im of [...prepared.images, ...prepared.thumbs]) zip.file(im.name, im.blob);
      zip.file(
        "README.txt",
        `SAFETY CONTENT STUDIO 홈페이지 게시자료 패키지\n\n- post.html: 게시용 HTML(이미지는 images/ 상대 경로)\n- post.txt: 게시판에 붙여 넣기용 텍스트\n- seo.txt: SEO 제목·설명·해시태그·대체 텍스트\n- laws_and_preventions.txt: 관련 법령(미검증)·예방대책·안전수칙\n- images/: 본문 이미지와 썸네일\n\n이 패키지는 자동으로 게시되지 않습니다. 담당자가 내용을 검토한 후 홈페이지에 직접 게시하세요.\n원본: ${source?.title ?? ""}\n생성: ${new Date().toLocaleString("ko-KR")}\n`,
      );
      saveBlob(await zip.generateAsync({ type: "blob" }), `${base}_homepage.zip`);
      notifySuccess("게시자료 ZIP을 저장했습니다.", `이미지 ${prepared.images.length}장 · 썸네일 ${prepared.thumbs.length}장`);
    } catch (e) {
      notifyError(e, "ZIP 저장 실패");
    } finally {
      setBusy(null);
    }
  };

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notifySuccess(`${what}을(를) 복사했습니다.`);
    } catch (e) {
      notifyError(e, "복사 실패(브라우저 권한 확인)");
    }
  };

  if (!post) return <EmptyState title="게시글이 없습니다." description="게시글 단계에서 AI로 생성하거나 직접 작성한 뒤 저장하세요." />;
  const lawsUnverified = post.laws.some((l) => l.name.trim());

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <Card>
        <CardHeader>
          <CardTitle>미리보기</CardTitle>
          <CardDescription>홈페이지에 게시될 모습입니다(스크립트 없이 표시). 이미지는 원본 디자인을 그대로 렌더링합니다.</CardDescription>
        </CardHeader>
        <CardContent>
          {prepared ? (
            <iframe title="게시글 미리보기" sandbox="" srcDoc={html(false)} className="h-[70vh] w-full rounded border bg-white" data-testid="post-preview" />
          ) : (
            <div className="flex flex-col items-center gap-3 py-16 text-center text-sm text-muted-foreground">
              <p>원본 이미지와 썸네일을 렌더링해 패키지를 준비합니다. (AI 호출 없음)</p>
              <Button onClick={prepare} disabled={!source || Boolean(busy) || sourceLoading} data-testid="prepare-package">
                {busy === "prepare" ? <Loader2 className="animate-spin" /> : <Package />} 패키지 준비
              </Button>
              {progress && <span>{progress}</span>}
              {!source && !sourceLoading && <span className="text-destructive">원본 콘텐츠를 불러오지 못했습니다. 원본 선택 단계를 확인하세요.</span>}
            </div>
          )}
        </CardContent>
      </Card>
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">검토 및 내보내기</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {lawsUnverified && (
              <p className="flex items-start gap-1.5 rounded-md bg-warning/10 p-2 text-xs">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" /> 관련 법령 {post.laws.filter((l) => l.name.trim()).length}건은 AI 제안(미검증)입니다. 원문을 확인하세요.
              </p>
            )}
            {!c.copyMeta?.verified && <p className="text-xs text-muted-foreground">게시글 단계의 &quot;사실관계·법령 원문 확인&quot;이 아직 체크되지 않았습니다.</p>}
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={st.reviewed} disabled={!st.canEdit} onChange={(e) => st.setReviewed(e.target.checked)} data-testid="review-check" />
              게시글·이미지·법령 표현을 검토했으며 게시해도 됩니다.
            </label>
            <Button className="w-full" onClick={downloadZip} disabled={!prepared || !st.reviewed || Boolean(busy)} data-testid="download-zip">
              {busy === "zip" ? <Loader2 className="animate-spin" /> : <Download />} 게시자료 ZIP 다운로드
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" size="sm" onClick={() => copy(html(true), "HTML")} disabled={!prepared || !st.reviewed} data-testid="copy-html">
                <ClipboardCopy /> HTML 복사
              </Button>
              <Button variant="outline" size="sm" onClick={() => copy(postPlainText(post), "게시글 텍스트")} disabled={!st.reviewed} data-testid="copy-text">
                <ClipboardCopy /> 텍스트 복사
              </Button>
            </div>
            {prepared && (
              <Button variant="ghost" size="sm" className="w-full" onClick={prepare} disabled={Boolean(busy)}>
                원본 변경 반영해 다시 준비
              </Button>
            )}
            <p className="text-xs text-muted-foreground">ZIP: post.html · post.txt · seo.txt · laws_and_preventions.txt · images/(본문 {prepared?.images.length ?? "-"}장, 썸네일 {prepared?.thumbs.length ?? c.pages.length}장)</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">게시 기록</CardTitle>
            <CardDescription className="text-xs">이 시스템은 홈페이지에 자동으로 게시하지 않습니다. 직접 게시한 뒤 주소를 기록하세요.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {c.published && (
              <p className="flex items-center gap-1 text-xs" data-testid="published-info">
                <Check className="size-3.5 text-success" /> {formatDate(c.published.at)} · {c.published.by} 게시 기록
                <a href={safeUrl(c.published.url) || undefined} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-0.5 text-primary underline">
                  열기 <ExternalLink className="size-3" />
                </a>
              </p>
            )}
            <Input aria-label="게시 주소" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://게시된 글 주소" disabled={!st.canEdit} data-testid="published-url" />
            <Button
              size="sm"
              variant="outline"
              className="w-full"
              disabled={!st.canEdit || !st.reviewed}
              onClick={() => (safeUrl(url) ? setPubOpen(true) : notifyError(new Error("http(s)로 시작하는 게시 주소를 입력하세요."), "주소 확인"))}
              data-testid="record-published"
            >
              게시 완료 기록
            </Button>
          </CardContent>
        </Card>
      </div>
      <ConfirmDialog
        open={pubOpen}
        onOpenChange={setPubOpen}
        title="게시 완료로 기록할까요?"
        description={`홈페이지에 직접 게시한 주소(${safeUrl(url)})를 이 게시자료와 콘텐츠 제작 이력에 기록합니다. 외부 사이트에는 아무것도 전송하지 않습니다.`}
        confirmLabel="기록"
        onConfirm={async () => {
          try {
            await recordPublished(profile, c, safeUrl(url));
            notifySuccess("게시 완료를 기록했습니다.");
          } catch (e) {
            notifyError(e, "기록 실패");
          }
        }}
      />
    </div>
  );
}
