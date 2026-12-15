"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { BookOpen, ClipboardList, GalleryHorizontalEnd, Globe, GraduationCap, Image as ImageIcon, ListChecks, Loader2, Plus, Search } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useBrands } from "@/lib/data/hooks";
import {
  createContent,
  DEFAULT_CARDNEWS_BASICS,
  DEFAULT_EBOOK_BASICS,
  DEFAULT_EDUCATION_BASICS,
  DEFAULT_POSTER_BASICS,
  DEFAULT_PUBLISHING_BASICS,
  DEFAULT_QUIZ_BASICS,
  DEFAULT_TBM_BASICS,
  useContents,
} from "@/lib/data/content";
import { EBOOK_STEPS, EDU_TYPES, EDUCATION_STEPS, QUIZ_STEPS, TBM_STEPS, type EbookBasics, type EducationBasics, type QuizBasics, type TbmBasics } from "@/lib/domain/education";
import { EbookBasicsForm, EducationBasicsForm, QuizBasicsForm, TbmBasicsForm, validateEbook, validateEducation, validateQuiz, validateTbm } from "@/components/education/edu-forms";
import { useEpisodes } from "@/lib/data/webtoon";
import { topicSourceRef, useTopics } from "@/lib/data/topics";
import { notifyError, notifySuccess } from "@/lib/notify";
import {
  CARD_SIZES,
  CARDNEWS_STEPS,
  CONTENT_KIND_PATH,
  DESIGN_STYLES,
  POSTER_STEPS,
  POSTER_TYPES,
  PUBLISHING_STEPS,
  type CardnewsBasics,
  type ContentKind,
  type PosterBasics,
  type PublishingBasics,
  type SourceTopic,
} from "@/lib/domain/content";
import { labelOf } from "@/lib/domain/constants";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CardnewsBasicsForm, PosterBasicsForm, PublishingBasicsForm, TopicSelect, validateCommon, validatePoster } from "./content-forms";

const META: Record<ContentKind, { title: string; description: string; icon: typeof ImageIcon; newLabel: string; steps: readonly { key: string; label: string }[] }> = {
  poster: {
    title: "AI 포스터 제작소",
    description: "기본정보 → AI 문구 제안 → 이미지 → 편집 → 출력(A4·A3·사용자 지정). AI 결과는 제안이며 사용 전 검토가 필요합니다.",
    icon: ImageIcon,
    newLabel: "새 포스터",
    steps: POSTER_STEPS,
  },
  cardnews: {
    title: "AI 카드뉴스 제작소",
    description: "하나의 주제를 여러 장의 카드뉴스로 만듭니다. 페이지마다 문구·이미지를 다시 생성하고 개별 편집할 수 있습니다.",
    icon: GalleryHorizontalEnd,
    newLabel: "새 카드뉴스",
    steps: CARDNEWS_STEPS,
  },
  publishing: {
    title: "홈페이지 게시자료 제작소",
    description: "완성된 웹툰·포스터·카드뉴스로 게시글·썸네일·HTML·ZIP 패키지를 만듭니다. 외부 홈페이지에 자동 게시하지 않습니다.",
    icon: Globe,
    newLabel: "새 게시자료",
    steps: PUBLISHING_STEPS,
  },
  education: {
    title: "안전보건교육자료 제작소",
    description: "교육 설정 → AI 교안·슬라이드·강사 설명·평가문제 → 슬라이드 편집 → 최종 검토 → PPTX·DOCX·PDF. 법정 교육시간·내용 충족 여부는 AI가 확정하지 않으며 담당자가 확인합니다.",
    icon: GraduationCap,
    newLabel: "새 교육자료",
    steps: EDUCATION_STEPS,
  },
  tbm: {
    title: "TBM 자료 제작소",
    description: "작업 정보로 3·5·10분 TBM 내용과 진행 대본을 만들고, 참여자 확인란이 있는 A4 1쪽 양식(PDF·PNG·DOCX)으로 출력합니다.",
    icon: ClipboardList,
    newLabel: "새 TBM 자료",
    steps: TBM_STEPS,
  },
  quiz: {
    title: "안전보건 퀴즈 제작소",
    description: "객관식·OX 문제를 만들고 편집해 문제지·정답지(DOCX·PDF)로 출력합니다. 교육자료의 문제를 AI 없이 가져올 수도 있습니다.",
    icon: ListChecks,
    newLabel: "새 퀴즈",
    steps: QUIZ_STEPS,
  },
  ebook: {
    title: "전자책 제작소",
    description: "웹툰·포스터·카드뉴스·재해사례·교육자료를 모아 표지·머리말·목차·챕터·판권 페이지가 있는 전자책(PDF·EPUB) 파일을 만듭니다. 외부 서점 등록은 하지 않습니다.",
    icon: BookOpen,
    newLabel: "새 전자책",
    steps: EBOOK_STEPS,
  },
};

export function ContentList({ kind }: { kind: ContentKind }) {
  const { profile, can } = useSession();
  const params = useSearchParams();
  const { data, loading, error } = useContents(profile.orgId, kind);
  const [q, setQ] = React.useState("");
  const newParam = params.get("new");
  const [open, setOpen] = React.useState(Boolean(newParam));
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (newParam) setOpen(true);
  }, [newParam]);
  const meta = META[kind];
  const Icon = meta.icon;
  const list = data.filter((c) => !q || [c.title, "topic" in c.basics ? c.basics.topic : ""].join(" ").toLowerCase().includes(q.toLowerCase()));

  return (
    <div>
      <PageHeader
        title={meta.title}
        description={meta.description}
        actions={
          can("project.create") && (
            <Button onClick={() => setOpen(true)} data-testid="new-content">
              <Plus /> {meta.newLabel}
            </Button>
          )
        }
      />
      <div className="mb-4 flex max-w-sm items-center gap-2">
        <Search className="size-4 text-muted-foreground" />
        <Input placeholder="제목·주제 검색" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error ? (
        <EmptyState icon={Icon} title="목록을 불러오지 못했습니다." description={String((error as Error).message)} />
      ) : loading ? (
        <Skeleton className="h-48" />
      ) : list.length === 0 ? (
        <EmptyState icon={Icon} title={data.length ? "검색 결과가 없습니다." : "아직 만든 콘텐츠가 없습니다."} description={`[${meta.newLabel}]으로 시작하세요.`} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="content-list">
          {list.map((c) => {
            const stepIdx = Math.max(0, meta.steps.findIndex((s) => s.key === c.step));
            return (
              <Link key={c.id} href={`${CONTENT_KIND_PATH[kind]}/${c.id}`} className="group">
                <Card className="h-full transition-shadow group-hover:shadow-md">
                  <CardContent className="pt-5">
                    <div className="flex items-center gap-2">
                      <Icon className="size-4 text-primary" />
                      <h3 className="truncate font-semibold">{c.title || "제목 없음"}</h3>
                    </div>
                    {"topic" in c.basics && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{c.basics.topic}</p>}
                    <div className="mt-3 flex flex-wrap gap-1">
                      <Badge>
                        {stepIdx + 1}. {meta.steps[stepIdx]?.label}
                      </Badge>
                      {c.kind === "poster" && <Badge variant="secondary">{labelOf(POSTER_TYPES, c.basics.posterType)}</Badge>}
                      {c.kind === "poster" && <Badge variant="outline">{c.basics.paper === "custom" ? `${c.basics.customMm.w}×${c.basics.customMm.h}mm` : c.basics.paper}</Badge>}
                      {c.kind === "cardnews" && <Badge variant="secondary">{c.basics.pageCount}장</Badge>}
                      {c.kind === "cardnews" && <Badge variant="outline">{labelOf(CARD_SIZES, c.basics.size).split(" (")[0]}</Badge>}
                      {(c.kind === "poster" || c.kind === "cardnews") && <Badge variant="outline">{labelOf(DESIGN_STYLES, c.basics.design)}</Badge>}
                      {c.kind === "education" && <Badge variant="secondary">{c.basics.eduType === "custom" ? c.basics.customType : labelOf(EDU_TYPES, c.basics.eduType)}</Badge>}
                      {(c.kind === "education" || c.kind === "tbm") && <Badge variant="outline">{c.basics.durationMin}분</Badge>}
                      {c.kind === "education" && c.reviewChecked && <Badge variant="success">최종 검토 완료</Badge>}
                      {c.kind === "quiz" && <Badge variant="secondary">객관식 {c.copy?.mcq.length ?? c.basics.mcqCount} · OX {c.copy?.ox.length ?? c.basics.oxCount}</Badge>}
                      {c.kind === "ebook" && <Badge variant="secondary">{c.basics.mode === "image" ? "이미지 중심" : "텍스트 중심"} · {c.basics.trim}</Badge>}
                      {c.published && <Badge variant="success">게시 기록</Badge>}
                    </div>
                    <p className="mt-3 text-xs text-muted-foreground">
                      {c.ownerName} · 수정 {formatDate(c.updatedAt, true)}
                    </p>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
      {open && <NewContentDialog kind={kind} onClose={() => setOpen(false)} />}
    </div>
  );
}

function NewContentDialog({ kind, onClose }: { kind: ContentKind; onClose: () => void }) {
  const { profile } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const { data: brands } = useBrands(profile.orgId);
  const { data: topics } = useTopics(profile.orgId);
  const sources = usePublishingSources(profile.orgId);
  const template = params.get("template");
  const sourceParam = params.get("source");
  const paperParam = params.get("paper");
  const [poster, setPoster] = React.useState<PosterBasics>({
    ...DEFAULT_POSTER_BASICS,
    ...(template && kind === "poster" ? { templateKey: template } : {}),
    ...(paperParam === "A3" || paperParam === "A4" ? { paper: paperParam } : {}),
  });
  const [card, setCard] = React.useState<CardnewsBasics>({ ...DEFAULT_CARDNEWS_BASICS, ...(template && kind === "cardnews" ? { templateKey: template } : {}) });
  const [pub, setPub] = React.useState<PublishingBasics>(() => {
    const [k, id] = (sourceParam ?? "").split(":");
    return { ...DEFAULT_PUBLISHING_BASICS, ...(k && id ? { sourceKind: k as PublishingBasics["sourceKind"], sourceId: id } : {}) };
  });
  const [edu, setEdu] = React.useState<EducationBasics>({ ...DEFAULT_EDUCATION_BASICS, ...(template && kind === "education" ? { templateKey: template } : {}) });
  const [tbm, setTbm] = React.useState<TbmBasics>({ ...DEFAULT_TBM_BASICS });
  const [quiz, setQuiz] = React.useState<QuizBasics>({ ...DEFAULT_QUIZ_BASICS, educationId: params.get("education") });
  const [ebook, setEbook] = React.useState<EbookBasics>({ ...DEFAULT_EBOOK_BASICS });
  const [topic, setTopic] = React.useState<SourceTopic | null>(null);
  const topicParam = params.get("topic");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [brandTouched, setBrandTouched] = React.useState(false);
  const defaultBrand = brands.find((b) => b.isDefault) ?? null;

  const pickTopic = React.useCallback(
    (t: SourceTopic | null) => {
      setTopic(t);
      if (!t) return;
      const patch = { title: t.title, topic: t.topic, industry: t.industry, accidentType: t.accidentType, message: t.keyMessage };
      if (kind === "poster") setPoster((b) => ({ ...b, ...patch }));
      if (kind === "cardnews") setCard((b) => ({ ...b, ...patch }));
      if (kind === "education") setEdu((b) => ({ ...b, title: t.title, topic: t.topic, industry: t.industry, accidentType: t.accidentType, purpose: t.keyMessage, lawsNote: t.laws.join(", ") }));
      if (kind === "quiz") setQuiz((b) => ({ ...b, title: `${t.title} 퀴즈`, topic: t.topic, industry: t.industry, accidentType: t.accidentType }));
      if (kind === "tbm") setTbm((b) => ({ ...b, title: `${t.title} TBM`, workName: t.workType || t.topic, workContent: t.summary || t.topic, industry: t.industry, accidentType: t.accidentType, hazardsHint: t.hazards.join(", ") }));
      if (kind === "ebook") setEbook((b) => ({ ...b, title: t.title, subtitle: t.topic }));
    },
    [kind],
  );
  // ?topic=ID 로 들어오면 원소스 자동 연결
  const [topicApplied, setTopicApplied] = React.useState(false);
  if (!topicApplied && topicParam && topics.length) {
    setTopicApplied(true);
    const t = topics.find((x) => x.id === topicParam);
    if (t) pickTopic(t);
  }

  const withBrand = <T extends { brandId: string | null }>(v: T): T => (brandTouched ? v : { ...v, brandId: v.brandId ?? defaultBrand?.id ?? null });


  const submit = async () => {
    let e: Record<string, string>;
    if (kind === "poster") e = validatePoster(poster);
    else if (kind === "cardnews") e = validateCommon(card);
    else if (kind === "education") e = validateEducation(edu);
    else if (kind === "tbm") e = validateTbm(tbm);
    else if (kind === "quiz") e = validateQuiz(quiz);
    else if (kind === "ebook") e = validateEbook(ebook);
    else {
      e = validateCommon(pub);
      if (!pub.sourceId) e.source = "게시할 원본 콘텐츠를 선택하세요.";
    }
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      const sourceRef = topic ? topicSourceRef(topic) : null;
      const id =
        kind === "poster"
          ? await createContent(profile, "poster", withBrand(poster), { sourceRef })
          : kind === "cardnews"
            ? await createContent(profile, "cardnews", withBrand(card), { sourceRef })
            : kind === "education"
              ? await createContent(profile, "education", withBrand(edu), { sourceRef })
              : kind === "tbm"
                ? await createContent(profile, "tbm", withBrand(tbm), { sourceRef })
                : kind === "quiz"
                  ? await createContent(profile, "quiz", withBrand(quiz), { sourceRef })
                  : kind === "ebook"
                    ? await createContent(profile, "ebook", withBrand(ebook), { sourceRef })
                    : await createContent(profile, "publishing", withBrand(pub), { sourceRef });
      notifySuccess(`${META[kind].newLabel.replace("새 ", "")}을(를) 만들었습니다.`, "콘텐츠 제작 이력에도 함께 등록되었습니다.");
      router.push(`${CONTENT_KIND_PATH[kind]}/${id}`);
    } catch (err) {
      notifyError(err, "생성 실패");
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{META[kind].newLabel} — 기본정보</DialogTitle>
          <DialogDescription>나중에 언제든 수정할 수 있습니다.</DialogDescription>
        </DialogHeader>
        <TopicSelect value={topic?.id ?? null} onSelect={pickTopic} disabled={saving} />
        {kind === "poster" && (
          <PosterBasicsForm
            value={withBrand(poster)}
            onChange={(v) => {
              if (v.brandId !== withBrand(poster).brandId) setBrandTouched(true);
              setPoster(v);
            }}
            brands={brands}
            errors={errors}
            disabled={saving}
          />
        )}
        {kind === "cardnews" && (
          <CardnewsBasicsForm
            value={withBrand(card)}
            onChange={(v) => {
              if (v.brandId !== withBrand(card).brandId) setBrandTouched(true);
              setCard(v);
            }}
            brands={brands}
            errors={errors}
            disabled={saving}
          />
        )}
        {kind === "publishing" && (
          <PublishingBasicsForm
            value={withBrand(pub)}
            onChange={(v) => {
              if (v.brandId !== withBrand(pub).brandId) setBrandTouched(true);
              setPub(v);
            }}
            brands={brands}
            errors={errors}
            disabled={saving}
            sources={sources}
          />
        )}
        {kind === "education" && <EducationBasicsForm value={withBrand(edu)} onChange={(v) => { if (v.brandId !== withBrand(edu).brandId) setBrandTouched(true); setEdu(v); }} brands={brands} errors={errors} disabled={saving} />}
        {kind === "tbm" && <TbmBasicsForm value={withBrand(tbm)} onChange={(v) => { if (v.brandId !== withBrand(tbm).brandId) setBrandTouched(true); setTbm(v); }} brands={brands} errors={errors} disabled={saving} />}
        {kind === "quiz" && <QuizBasicsForm value={withBrand(quiz)} onChange={(v) => { if (v.brandId !== withBrand(quiz).brandId) setBrandTouched(true); setQuiz(v); }} brands={brands} errors={errors} disabled={saving} />}
        {kind === "ebook" && <EbookBasicsForm value={withBrand(ebook)} onChange={(v) => { if (v.brandId !== withBrand(ebook).brandId) setBrandTouched(true); setEbook(v); }} brands={brands} errors={errors} disabled={saving} />}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            취소
          </Button>
          <Button onClick={submit} disabled={saving} data-testid="create-content">
            {saving && <Loader2 className="animate-spin" />} 만들기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 홈페이지 게시자료의 원본 후보: 편집까지 마친 웹툰·포스터·카드뉴스 */
export function usePublishingSources(orgId: string | undefined) {
  const { data: episodes } = useEpisodes(orgId);
  const { data: posters } = useContents(orgId, "poster");
  const { data: cards } = useContents(orgId, "cardnews");
  return [
    ...episodes.filter((e) => e.editor).map((e) => ({ kind: "webtoon" as const, id: e.id, label: `웹툰 · ${e.basics.title}` })),
    ...posters.filter((p) => p.pages.length).map((p) => ({ kind: "poster" as const, id: p.id, label: `포스터 · ${p.title}` })),
    ...cards.filter((c) => c.pages.length).map((c) => ({ kind: "cardnews" as const, id: c.id, label: `카드뉴스 · ${c.title}` })),
  ];
}
