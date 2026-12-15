"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, BadgeCheck, CopyCheck, Lightbulb, Loader2, Rocket, Save, Sparkles } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { apiFetch } from "@/lib/api-client";
import { updatePlan, useDocument, usePlans } from "@/lib/data/knowledge";
import { useProjects } from "@/lib/data/hooks";
import { createTopic, useTopics } from "@/lib/data/topics";
import { notifyError, notifySuccess } from "@/lib/notify";
import { ACCIDENT_TYPES, CONTENT_TYPES, INDUSTRIES, labelOf } from "@/lib/domain/constants";
import {
  DUPLICATE_DECISIONS,
  findSimilar,
  PLAN_FIELD_LABELS,
  type ContentPlan,
  type ContentPlanBody,
  type CorpusItem,
  type DuplicateDecision,
} from "@/lib/domain/safety";
import type { TopicFields } from "@/lib/domain/content";
import { useCostConfirm } from "@/components/ai/cost-confirm";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { listToText, textToList } from "@/components/content/use-content-studio";
import { BasisLinks, PLAN_STATUS } from "./planner-home";

const LIST_FIELDS: (keyof ContentPlanBody)[] = ["accidentTypes", "contentTypes", "characters", "storyline", "coreRules", "slogans", "distribution"];
const TEXT_FIELDS: (keyof ContentPlanBody)[] = ["title", "purpose", "background", "audience", "keyMessage", "volume"];

export function PlanDetail() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error } = useDocument<ContentPlan>("contentPlans", id);
  if (loading) return <Skeleton className="h-96 w-full" />;
  if (error || !data || data.deleted)
    return <EmptyState icon={Lightbulb} title="기획을 찾을 수 없습니다." description="삭제되었거나 접근 권한이 없습니다." action={<Button asChild variant="outline"><Link href="/planner">기획실로</Link></Button>} />;
  return <Detail key={data.id} p={data} />;
}

/** 기획서 → 원소스 주제 */
export function topicFromPlan(p: ContentPlan, plan: ContentPlanBody): TopicFields {
  const dec = p.duplicateDecision;
  return {
    title: plan.title.slice(0, 120),
    topic: (p.recommendation?.topic || plan.title).slice(0, 300),
    industry: p.industry,
    accidentType: p.accidentType,
    workType: "",
    summary: [plan.purpose && `[제작 목적] ${plan.purpose}`, plan.background && `[제작 배경] ${plan.background}`, plan.storyline.length && `[스토리 구성] ${plan.storyline.join(" → ")}`].filter(Boolean).join("\n").slice(0, 5000),
    hazards: [],
    causes: [],
    preventions: [],
    rules: plan.coreRules.slice(0, 30),
    keyMessage: plan.keyMessage.slice(0, 300),
    laws: plan.lawCandidates.map((l) => `${l.lawName} ${l.article}`.trim() + (l.verified ? "" : " (미검증·원문 확인 필요)")).slice(0, 30),
    notes: [
      "AI 콘텐츠 기획실에서 만든 원소스",
      `주요 독자: ${plan.audience}`,
      `권장 유형: ${plan.contentTypes.join(", ")} / 분량: ${plan.volume}`,
      plan.characters.length && `등장인물: ${plan.characters.join(", ")}`,
      plan.slogans.length && `추천 슬로건: ${plan.slogans.join(" / ")}`,
      dec && `중복 검토: ${DUPLICATE_DECISIONS.find((d) => d.value === dec.value)?.label}${dec.targetTitle ? ` — ${dec.targetTitle}` : ""}${dec.note ? ` (${dec.note})` : ""}`,
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 3000),
  };
}

function Detail({ p }: { p: ContentPlan }) {
  const { profile, can } = useSession();
  const router = useRouter();
  const { confirmCost, costDialog } = useCostConfirm();
  const projects = useProjects(profile.orgId);
  const topics = useTopics(profile.orgId);
  const plans = usePlans(profile.orgId);
  const [proposal, setProposal] = React.useState<{ plan: ContentPlanBody; model: string } | null>(null);
  const [plan, setPlan] = React.useState<ContentPlanBody | null>(p.plan);
  const [dirty, setDirty] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [decision, setDecision] = React.useState<DuplicateDecision | "">(p.duplicateDecision?.value ?? "");
  const [target, setTarget] = React.useState(p.duplicateDecision?.targetId ?? "");
  const [note, setNote] = React.useState(p.duplicateDecision?.note ?? "");
  const canEdit = can("project.create") && (p.ownerId === profile.uid || can("project.updateAny"));
  const rec = p.recommendation;

  const generate = async () => {
    const est = await confirmCost("AI 제작 계획서 작성", { kind: "text", inputChars: 6000, maxOutputTokens: 5000 }, "선택한 주제와 근거 DB 자료로 14개 항목의 계획서를 작성합니다. 결과는 제안으로 표시됩니다.");
    if (!est) return;
    setBusy("generate");
    try {
      const r = await apiFetch<{ plan: ContentPlanBody; model: string }>("/api/planner/plan", {
        method: "POST",
        json: {
          title: rec?.title || p.userTopic,
          topic: rec?.topic ?? "",
          reason: rec?.reason ?? "",
          industry: p.industry,
          accidentType: p.accidentType,
          contentType: rec?.contentType ?? "",
          basedOn: (rec?.basedOn ?? []).map((b) => ({ kind: b.kind, id: b.id })),
          confirm: true,
          force: true,
        },
      });
      setProposal(r);
    } catch (e) {
      notifyError(e, "계획서 작성 실패");
    } finally {
      setBusy(null);
    }
  };

  const applyProposal = async () => {
    if (!proposal) return;
    setBusy("apply");
    try {
      await updatePlan(profile, p.id, { plan: proposal.plan, planMeta: { model: proposal.model, at: new Date().toISOString(), verified: false }, status: p.status === "started" ? "started" : "planned", duplicates: [], duplicateCheckedAt: "", duplicateDecision: null });
      setPlan(proposal.plan);
      setProposal(null);
      setDirty(false);
      setDecision("");
      notifySuccess("계획서를 저장했습니다.", "내용을 검토·수정한 뒤 중복 검사를 실행하세요.");
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy(null);
    }
  };

  const savePlan = async () => {
    if (!plan) return;
    setBusy("save");
    try {
      await updatePlan(profile, p.id, { plan, planMeta: p.planMeta ? { ...p.planMeta, verified: true } : null });
      setDirty(false);
      notifySuccess("계획서를 저장했습니다.");
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy(null);
    }
  };

  const corpus: CorpusItem[] = [
    ...projects.data.filter((x) => !x.deleted).map((x) => ({ kind: "project" as const, id: x.id, title: x.title || x.name, topic: x.topic, body: x.description, hazards: x.tags ?? [], accidentType: x.accidentType, industry: x.industry })),
    ...topics.data
      .filter((t) => t.id !== p.topicId)
      .map((t) => ({ kind: "topic" as const, id: t.id, title: t.title, topic: t.topic, body: `${t.summary} ${t.keyMessage}`, hazards: t.hazards, accidentType: t.accidentType, industry: t.industry })),
    ...plans.data
      .filter((x) => x.id !== p.id && x.plan)
      .map((x) => ({ kind: "plan" as const, id: x.id, title: x.plan!.title, topic: x.recommendation?.topic ?? "", body: `${x.plan!.purpose} ${x.plan!.keyMessage}`, hazards: [], accidentType: x.accidentType, industry: x.industry })),
  ];

  const checkDuplicates = async () => {
    if (!plan) return;
    setBusy("dup");
    try {
      const accidentTypes = [p.accidentType, ...ACCIDENT_TYPES.filter((a) => plan.accidentTypes.some((t) => t.includes(a.label.split("(")[0]))).map((a) => a.value)].filter(Boolean);
      const dups = findSimilar(
        { title: plan.title, topic: rec?.topic ?? "", body: `${plan.purpose} ${plan.background} ${plan.keyMessage} ${plan.storyline.join(" ")}`, hazards: plan.coreRules, accidentTypes, industry: p.industry },
        corpus,
      );
      await updatePlan(profile, p.id, { duplicates: dups, duplicateCheckedAt: new Date().toISOString(), duplicateDecision: dups.length ? p.duplicateDecision : null });
      notifySuccess(dups.length ? `유사한 콘텐츠 ${dups.length}건을 찾았습니다.` : "유사한 기존 콘텐츠가 없습니다.", dups.length ? "유사한 이유를 확인하고 진행 방법을 선택하세요." : undefined);
    } catch (e) {
      notifyError(e, "중복 검사 실패");
    } finally {
      setBusy(null);
    }
  };

  const saveDecision = async () => {
    if (!decision) return;
    const t = p.duplicates.find((d) => d.id === target);
    try {
      await updatePlan(profile, p.id, { duplicateDecision: { value: decision, targetId: t?.id ?? "", targetTitle: t?.title ?? "", note: note.trim().slice(0, 500) } });
      notifySuccess("진행 방법을 저장했습니다.");
    } catch (e) {
      notifyError(e, "저장 실패");
    }
  };

  const dupDone = Boolean(p.duplicateCheckedAt);
  const needsDecision = p.duplicates?.length > 0;
  const decided = p.duplicateDecision?.value;
  const blockReason = !plan
    ? "계획서를 먼저 작성·저장하세요."
    : dirty
      ? "수정한 계획서를 먼저 저장하세요."
      : !dupDone
        ? "중복 검사를 먼저 실행하세요."
        : needsDecision && !decided
          ? "유사 콘텐츠에 대한 진행 방법을 선택하세요."
          : decided === "newTopic"
            ? "'새로운 주제로 변경'을 선택했습니다. 기획실에서 다른 주제를 고르세요."
            : null;

  const start = async () => {
    if (!plan || blockReason) return;
    setBusy("start");
    try {
      const tid = await createTopic(profile, topicFromPlan(p, plan), { planRef: { id: p.id, title: plan.title } });
      await updatePlan(profile, p.id, { status: "started", topicId: tid });
      notifySuccess("원소스 주제를 만들었습니다.", "이제 웹툰·포스터·카드뉴스·게시자료를 만들 수 있습니다.");
      router.push(`/osmu/${tid}`);
    } catch (e) {
      notifyError(e, "제작 시작 실패");
      setBusy(null);
    }
  };

  const setF = <K extends keyof ContentPlanBody>(k: K, v: ContentPlanBody[K]) => {
    setPlan((x) => (x ? { ...x, [k]: v } : x));
    setDirty(true);
  };

  return (
    <div className="space-y-6">
      {costDialog}
      <PageHeader
        title={plan?.title || rec?.title || p.userTopic || "기획"}
        description={rec?.topic}
        actions={
          <>
            <Button variant="ghost" asChild>
              <Link href="/planner">
                <ArrowLeft /> 기획실
              </Link>
            </Button>
            <Badge variant={PLAN_STATUS[p.status]?.tone ?? "secondary"}>{PLAN_STATUS[p.status]?.label}</Badge>
            {p.topicId && (
              <Button variant="outline" asChild>
                <Link href={`/osmu/${p.topicId}`}>원소스 보기</Link>
              </Button>
            )}
          </>
        }
      />
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">기획 주제</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          {rec && <p className="text-muted-foreground">{rec.reason}</p>}
          <p className="text-xs">
            {[labelOf(INDUSTRIES, p.industry), labelOf(ACCIDENT_TYPES, p.accidentType), rec?.contentType && labelOf(CONTENT_TYPES, rec.contentType)].filter(Boolean).join(" · ")}
          </p>
          {rec && <BasisLinks basedOn={rec.basedOn} />}
          {canEdit && can("ai.generate") && (
            <div className="pt-2">
              <Button onClick={generate} disabled={Boolean(busy)} data-testid="gen-plan">
                {busy === "generate" ? <Loader2 className="animate-spin" /> : <Sparkles />} {plan ? "AI 계획서 다시 작성" : "AI 제작 계획서 작성"}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {proposal && (
        <Card className="border-primary/50" data-testid="plan-proposal">
          <CardHeader>
            <CardTitle className="text-base">AI 계획서 제안</CardTitle>
            <CardDescription className="flex items-center gap-1">
              <AlertTriangle className="size-4 text-warning" /> AI가 작성한 초안입니다. 법령 후보는 법령 DB와 대조한 결과를 표시하며, 미검증 항목은 원문 확인이 필요합니다.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <PlanView plan={proposal.plan} />
            <div className="flex gap-2">
              <Button onClick={applyProposal} disabled={busy === "apply"} data-testid="apply-plan">
                계획서로 저장
              </Button>
              <Button variant="ghost" onClick={() => setProposal(null)}>
                버리기
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {plan && (
        <Card data-testid="plan-form">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle className="text-base">제작 계획서</CardTitle>
              <CardDescription>{p.planMeta ? `AI 초안(${p.planMeta.model}) · ${p.planMeta.verified ? "사용자 검토·수정함" : "검토 전"}` : ""}</CardDescription>
            </div>
            {canEdit && (
              <Button onClick={savePlan} disabled={!dirty || busy === "save"} data-testid="save-plan">
                <Save /> {dirty ? "저장" : "저장됨"}
              </Button>
            )}
          </CardHeader>
          <CardContent>
            <fieldset disabled={!canEdit} className="grid gap-3 md:grid-cols-2">
              {TEXT_FIELDS.map((k) => (
                <Field key={k} label={PLAN_FIELD_LABELS[k]} htmlFor={`plan-${k}`} className={k === "background" || k === "purpose" ? "md:col-span-2" : undefined}>
                  {k === "title" || k === "volume" || k === "audience" ? (
                    <Input id={`plan-${k}`} value={plan[k] as string} onChange={(e) => setF(k, e.target.value as never)} />
                  ) : (
                    <Textarea id={`plan-${k}`} rows={2} value={plan[k] as string} onChange={(e) => setF(k, e.target.value as never)} />
                  )}
                </Field>
              ))}
              {LIST_FIELDS.map((k) => (
                <Field key={k} label={`${PLAN_FIELD_LABELS[k]}(한 줄에 하나)`} htmlFor={`plan-${k}`}>
                  <Textarea id={`plan-${k}`} rows={3} value={listToText(plan[k] as string[])} onChange={(e) => setF(k, textToList(e.target.value) as never)} />
                </Field>
              ))}
              <div className="md:col-span-2">
                <p className="mb-1 text-sm font-medium">{PLAN_FIELD_LABELS.lawCandidates}</p>
                <LawCandidates plan={plan} />
              </div>
            </fieldset>
          </CardContent>
        </Card>
      )}

      {plan && (
        <Card data-testid="dup-card">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <CopyCheck className="size-4" /> 콘텐츠 중복 검사
              </CardTitle>
              <CardDescription>기존 콘텐츠·원소스·기획의 제목·주제·내용·위험요인·재해유형을 비교합니다(AI 비용 없음).</CardDescription>
            </div>
            {canEdit && (
              <Button variant="outline" onClick={checkDuplicates} disabled={busy === "dup" || dirty} data-testid="check-dup">
                {busy === "dup" && <Loader2 className="animate-spin" />} 중복 검사
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-3">
            {!dupDone && <p className="text-sm text-muted-foreground">아직 검사하지 않았습니다.</p>}
            {dupDone && !needsDecision && (
              <p className="flex items-center gap-1 text-sm text-success" data-testid="dup-none">
                <BadgeCheck className="size-4" /> 유사한 기존 콘텐츠가 없습니다.
              </p>
            )}
            {needsDecision && (
              <>
                <ul className="space-y-2" data-testid="dup-list">
                  {p.duplicates.map((d) => (
                    <li key={`${d.kind}:${d.id}`} className="rounded-md border p-2 text-sm" data-testid="dup-item">
                      <span className="font-medium">{d.title}</span> <Badge variant="outline">{d.kind === "project" ? "콘텐츠" : d.kind === "topic" ? "원소스" : "기획"}</Badge>{" "}
                      <Badge variant="warning">유사도 {Math.round(d.score * 100)}%</Badge>
                      <p className="mt-1 text-xs text-muted-foreground">유사한 이유: {d.reasons.join(", ")}</p>
                    </li>
                  ))}
                </ul>
                <fieldset disabled={!canEdit} className="space-y-2" data-testid="dup-decision">
                  <legend className="text-sm font-medium">진행 방법</legend>
                  {DUPLICATE_DECISIONS.map((d) => (
                    <label key={d.value} className="flex items-center gap-2 text-sm">
                      <input type="radio" name="dup-decision" value={d.value} checked={decision === d.value} onChange={() => setDecision(d.value)} />
                      {d.label}
                    </label>
                  ))}
                  {(decision === "revision" || decision === "sequel" || decision === "differentAngle") && (
                    <select className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="대상 기존 콘텐츠">
                      <option value="">대상 기존 콘텐츠 선택</option>
                      {p.duplicates.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title}
                        </option>
                      ))}
                    </select>
                  )}
                  <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="메모(예: 이번에는 관리감독자 관점으로)" aria-label="진행 방법 메모" />
                  <Button size="sm" variant="outline" onClick={saveDecision} disabled={!decision} data-testid="save-decision">
                    진행 방법 저장
                  </Button>
                </fieldset>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {plan && canEdit && p.status !== "started" && (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-3 p-4">
            <p className="mr-auto text-sm text-muted-foreground">{blockReason ?? "계획서로 원소스 주제를 만들고 웹툰·포스터·카드뉴스·게시자료 제작을 시작합니다."}</p>
            <Button onClick={start} disabled={Boolean(blockReason) || busy === "start"} data-testid="start-production">
              {busy === "start" ? <Loader2 className="animate-spin" /> : <Rocket />} 제작 시작
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function LawCandidates({ plan }: { plan: ContentPlanBody }) {
  if (!plan.lawCandidates.length) return <p className="text-xs text-muted-foreground">없음</p>;
  return (
    <ul className="space-y-1 text-sm" data-testid="law-candidates">
      {plan.lawCandidates.map((l, i) => (
        <li key={i} className="flex flex-wrap items-center gap-2">
          {l.matchedRefId ? (
            <Link href={`/laws/${l.matchedRefId}`} className="font-medium hover:underline">
              {l.lawName} {l.article}
            </Link>
          ) : (
            <span className="font-medium">
              {l.lawName} {l.article}
            </span>
          )}
          {l.verified ? (
            <Badge variant="success">
              <BadgeCheck className="size-3" /> 법령 DB 검증
            </Badge>
          ) : (
            <Badge variant="warning" data-testid="law-unverified">
              미검증 · 원문 확인 필요
            </Badge>
          )}
          <span className="text-xs text-muted-foreground">{l.reason}</span>
        </li>
      ))}
    </ul>
  );
}

function PlanView({ plan }: { plan: ContentPlanBody }) {
  return (
    <dl className="grid gap-2 text-sm md:grid-cols-2">
      {(Object.keys(PLAN_FIELD_LABELS) as (keyof ContentPlanBody)[]).map((k) => (
        <div key={k} className={k === "lawCandidates" || k === "storyline" || k === "background" ? "md:col-span-2" : undefined}>
          <dt className="text-xs text-muted-foreground">{PLAN_FIELD_LABELS[k]}</dt>
          <dd>{k === "lawCandidates" ? <LawCandidates plan={plan} /> : Array.isArray(plan[k]) ? (plan[k] as string[]).join(" / ") : (plan[k] as string)}</dd>
        </div>
      ))}
    </dl>
  );
}
