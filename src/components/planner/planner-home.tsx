"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Lightbulb, Loader2, Plus, Sparkles } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { apiFetch } from "@/lib/api-client";
import { createPlan, useDocument, usePlans } from "@/lib/data/knowledge";
import { notifyError, notifySuccess } from "@/lib/notify";
import { ACCIDENT_TYPES, CONTENT_TYPES, INDUSTRIES, labelOf } from "@/lib/domain/constants";
import { PLAN_CRITERIA, type AccidentCase, type CollectedItem, type PlanRecommendation } from "@/lib/domain/safety";
import { formatDate } from "@/lib/utils";
import { useCostConfirm } from "@/components/ai/cost-confirm";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState } from "@/components/ui/empty-state";

export const PLAN_STATUS: Record<string, { label: string; tone: "secondary" | "default" | "success" }> = {
  draft: { label: "주제 선정", tone: "secondary" },
  planned: { label: "계획 완료", tone: "default" },
  started: { label: "제작 시작", tone: "success" },
};

const BASIS_HREF: Record<string, string> = { accidentCase: "/accidents/", legalReference: "/laws/", collectedItem: "/intel?item=" };

export function BasisLinks({ basedOn }: { basedOn: PlanRecommendation["basedOn"] }) {
  if (!basedOn.length) return <span className="text-xs text-muted-foreground">근거 DB 자료 없음(일반 주제)</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {basedOn.map((b) => (
        <Link key={`${b.kind}:${b.id}`} href={b.kind === "collectedItem" ? "/intel" : `${BASIS_HREF[b.kind]}${b.id}`} className="text-xs text-primary hover:underline" data-testid="basis-link">
          [{b.kind === "accidentCase" ? "재해사례" : b.kind === "legalReference" ? "법령" : "수집자료"}] {b.title}
        </Link>
      ))}
    </span>
  );
}

export function PlannerHome() {
  const { profile, can } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const caseDoc = useDocument<AccidentCase>("accidentCases", params.get("case"));
  const itemDoc = useDocument<CollectedItem>("collectedItems", params.get("item"));
  const plans = usePlans(profile.orgId);
  const { confirmCost, costDialog } = useCostConfirm();
  const [criteria, setCriteria] = React.useState<string[]>(["recentAccidents", "seasonal", "readyMix", "quarry"]);
  const [industry, setIndustry] = React.useState("");
  const [userTopic, setUserTopic] = React.useState(() => (params.get("topic") ?? "").slice(0, 500));
  const [count, setCount] = React.useState(5);
  const [recs, setRecs] = React.useState<PlanRecommendation[] | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const canAi = can("ai.generate");

  const basis: PlanRecommendation["basedOn"] = [
    ...(caseDoc.data ? [{ kind: "accidentCase" as const, id: caseDoc.data.id, title: caseDoc.data.title }] : []),
    ...(itemDoc.data ? [{ kind: "collectedItem" as const, id: itemDoc.data.id, title: itemDoc.data.title }] : []),
  ];
  const basisTitle = caseDoc.data?.title ?? itemDoc.data?.title ?? "";

  const recommend = async () => {
    const est = await confirmCost("AI 주제 추천", { kind: "text", inputChars: 8000, maxOutputTokens: 4000 }, "사내 DB(재해사례·법령·수집 자료 제목)와 계절 이슈를 바탕으로 주제를 추천합니다.");
    if (!est) return;
    setBusy("recommend");
    try {
      const r = await apiFetch<{ recommendations: PlanRecommendation[]; removedBasis: number }>("/api/planner/recommend", {
        method: "POST",
        json: { criteria: userTopic && !criteria.includes("custom") ? [...criteria, "custom"] : criteria, userTopic, industry, count, confirm: true, force: true },
      });
      setRecs(r.recommendations);
      notifySuccess(`주제 ${r.recommendations.length}개를 추천받았습니다.`, r.removedBasis ? `DB에 없는 근거 ${r.removedBasis}건은 제외했습니다.` : undefined);
    } catch (e) {
      notifyError(e, "주제 추천 실패");
    } finally {
      setBusy(null);
    }
  };

  const choose = async (rec: PlanRecommendation, i: number) => {
    setBusy(`choose-${i}`);
    try {
      const id = await createPlan(profile, { status: "draft", criteria: rec.criteria, userTopic, industry: rec.industry, accidentType: rec.accidentType, recommendation: rec });
      router.push(`/planner/${id}`);
    } catch (e) {
      notifyError(e, "기획 생성 실패");
      setBusy(null);
    }
  };

  const direct = async () => {
    const title = userTopic.trim() || basisTitle;
    if (!title) return notifyError(new Error("주제를 입력하세요."), "기획 시작 실패");
    await choose(
      {
        title,
        topic: userTopic.trim() || title,
        reason: basis.length ? "선택한 DB 자료로 직접 기획" : "사용자가 직접 입력한 주제",
        criteria: ["custom"],
        contentType: "",
        industry: industry || caseDoc.data?.industry || "",
        accidentType: caseDoc.data?.accidentType ?? "",
        basedOn: basis,
      },
      -1,
    );
  };

  return (
    <div className="space-y-6">
      {costDialog}
      <PageHeader title="AI 콘텐츠 기획실" description="사내 재해사례·법령·수집 자료와 계절 이슈를 바탕으로 AI가 주제를 추천하고 제작 계획서를 작성합니다. 기존 콘텐츠와의 중복도 확인합니다." />
      <div className="grid gap-6 xl:grid-cols-[420px_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">추천 기준</CardTitle>
            <CardDescription>AI는 DB에 등록된 자료만 근거로 사용하고, 없는 사실은 만들지 않도록 지시합니다.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <fieldset className="grid grid-cols-2 gap-1" data-testid="criteria">
              {PLAN_CRITERIA.filter((c) => c.value !== "custom").map((c) => (
                <label key={c.value} className="flex items-center gap-1.5 text-sm">
                  <input type="checkbox" checked={criteria.includes(c.value)} onChange={(e) => setCriteria((x) => (e.target.checked ? [...x, c.value] : x.filter((v) => v !== c.value)))} />
                  {c.label}
                </label>
              ))}
            </fieldset>
            <Field label="대상 업종" htmlFor="pl-ind">
              <NativeSelect id="pl-ind" value={industry} onChange={(e) => setIndustry(e.target.value)} options={INDUSTRIES} placeholder="전체" />
            </Field>
            <Field label="직접 입력한 주제(선택)" htmlFor="pl-topic" hint={basisTitle ? `근거 자료: ${basisTitle}` : undefined}>
              <Input id="pl-topic" value={userTopic} onChange={(e) => setUserTopic(e.target.value)} placeholder="예: 석산 발파 후 낙석 점검" />
            </Field>
            <Field label="추천 개수" htmlFor="pl-count">
              <NativeSelect id="pl-count" value={String(count)} onChange={(e) => setCount(Number(e.target.value))} options={[3, 4, 5, 6, 8].map((n) => ({ value: String(n), label: `${n}개` }))} />
            </Field>
            <div className="flex flex-wrap gap-2">
              {canAi && (
                <Button onClick={recommend} disabled={busy === "recommend" || (!criteria.length && !userTopic)} data-testid="recommend">
                  {busy === "recommend" ? <Loader2 className="animate-spin" /> : <Sparkles />} AI 주제 추천
                </Button>
              )}
              {can("project.create") && (
                <Button variant="outline" onClick={direct} disabled={Boolean(busy) || (!userTopic.trim() && !basisTitle)} data-testid="direct-plan">
                  <Plus /> 이 주제로 바로 기획
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
        <div className="space-y-3">
          {!recs ? (
            <EmptyState icon={Lightbulb} title="추천 기준을 고르고 [AI 주제 추천]을 누르세요." description="추천 결과는 선택하기 전까지 저장되지 않습니다." />
          ) : (
            <div className="space-y-3" data-testid="recommendations">
              {recs.map((r, i) => (
                <Card key={i} data-testid="recommendation">
                  <CardContent className="space-y-2 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="mr-auto font-medium">{r.title}</p>
                      {r.contentType && <Badge>{labelOf(CONTENT_TYPES, r.contentType)}</Badge>}
                      {r.industry && <Badge variant="outline">{labelOf(INDUSTRIES, r.industry)}</Badge>}
                      {r.accidentType && <Badge variant="outline">{labelOf(ACCIDENT_TYPES, r.accidentType)}</Badge>}
                    </div>
                    <p className="text-sm">{r.topic}</p>
                    <p className="text-sm text-muted-foreground">{r.reason}</p>
                    <div className="flex flex-wrap gap-1">
                      {r.criteria.map((c) => (
                        <Badge key={c} variant="secondary">
                          {labelOf(PLAN_CRITERIA, c)}
                        </Badge>
                      ))}
                    </div>
                    <BasisLinks basedOn={r.basedOn} />
                    {can("project.create") && (
                      <Button size="sm" onClick={() => choose(r, i)} disabled={Boolean(busy)} data-testid="choose-recommendation">
                        {busy === `choose-${i}` && <Loader2 className="animate-spin" />} 이 주제로 기획
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">기획 목록</CardTitle>
        </CardHeader>
        <CardContent>
          {!plans.data.length ? (
            <p className="text-sm text-muted-foreground">아직 기획이 없습니다.</p>
          ) : (
            <ul className="divide-y" data-testid="plan-list">
              {plans.data.map((p) => (
                <li key={p.id} className="flex items-center gap-2 py-2 text-sm">
                  <Link href={`/planner/${p.id}`} className="mr-auto font-medium hover:underline">
                    {p.plan?.title || p.recommendation?.title || p.userTopic || "제목 없음"}
                  </Link>
                  {(p.duplicates?.length ?? 0) > 0 && <Badge variant="warning">유사 {p.duplicates.length}</Badge>}
                  <Badge variant={PLAN_STATUS[p.status]?.tone ?? "secondary"}>{PLAN_STATUS[p.status]?.label ?? p.status}</Badge>
                  <span className="text-xs text-muted-foreground">{formatDate(p.updatedAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
