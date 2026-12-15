"use client";

import * as React from "react";
import { Factory, Loader2, Plus, Search, ShieldCheck, Trash2 } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { cleanSource, createKnowledge, HazardSchema, RuleSchema, settleSource, trashKnowledge, updateKnowledge, useHazards, useSafetyRules } from "@/lib/data/knowledge";
import { notifyError, notifySuccess } from "@/lib/notify";
import { ACCIDENT_TYPES, INDUSTRIES, labelOf } from "@/lib/domain/constants";
import { EMPTY_SOURCE, OBLIGATIONS, riskLevel, SEASONS, todayIso, type IndustryHazard, type Obligation, type SafetyRule, type SourceMeta } from "@/lib/domain/safety";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ListField, SourceFields, useRecordPiiGate, VerificationBadge, VerifyActions } from "./shared";

/* =====================================================================
 * 안전수칙 데이터베이스 · 업종별 유해·위험요인 (4단계)
 * AI 기획·검토 시 참고 자료로 사용된다. 출처·검증 상태를 함께 관리
 * ===================================================================== */

function useEditorState<T>(empty: T) {
  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<(T & { id: string; ownerId: string; source: SourceMeta }) | null>(null);
  return {
    open,
    editing,
    create: () => {
      setEditing(null);
      setOpen(true);
    },
    edit: (x: T & { id: string; ownerId: string; source: SourceMeta }) => {
      setEditing(x);
      setOpen(true);
    },
    close: () => setOpen(false),
    setOpen,
    empty,
  };
}

/* ---------------- 안전수칙 ---------------- */

type RuleInput = { title: string; industry: string; workType: string; accidentTypes: string[]; rules: string[]; obligation: Obligation; laws: string[]; notes: string };
const EMPTY_RULE: RuleInput = { title: "", industry: "", workType: "", accidentTypes: [], rules: [], obligation: "recommended", laws: [], notes: "" };

export function SafetyRulesPage() {
  const { profile, can } = useSession();
  const { data, loading } = useSafetyRules(profile.orgId);
  const [q, setQ] = React.useState("");
  const [industry, setIndustry] = React.useState("");
  const ed = useEditorState<RuleInput>(EMPTY_RULE);
  const items = data.filter((r) => (!q || `${r.title} ${r.workType} ${r.rules.join(" ")}`.includes(q)) && (!industry || r.industry === industry));
  return (
    <div className="space-y-6">
      <PageHeader
        title="안전수칙 데이터베이스"
        description="작업별 핵심 안전수칙을 법적 의무와 권고로 구분해 관리합니다. AI 기획·검토 시 참고 자료로 사용됩니다."
        actions={
          can("knowledge.edit") ? (
            <Button onClick={ed.create} data-testid="new-rule">
              <Plus /> 안전수칙 등록
            </Button>
          ) : null
        }
      />
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="수칙·작업 검색" value={q} onChange={(e) => setQ(e.target.value)} aria-label="안전수칙 검색" />
        </div>
        <NativeSelect className="w-40" value={industry} onChange={(e) => setIndustry(e.target.value)} options={INDUSTRIES} placeholder="전체 업종" aria-label="업종 필터" />
      </div>
      {loading ? (
        <Skeleton className="h-48 w-full" />
      ) : !items.length ? (
        <EmptyState icon={ShieldCheck} title={data.length ? "조건에 맞는 수칙이 없습니다." : "등록된 안전수칙이 없습니다."} description="사내 안전수칙·KOSHA GUIDE 등 출처가 있는 수칙을 등록하세요." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2" data-testid="rule-list">
          {items.map((r) => (
            <Card key={r.id} className="cursor-pointer hover:border-primary/50" onClick={() => ed.edit({ ...pickRule(r), id: r.id, ownerId: r.ownerId, source: r.source })} data-testid="rule-card">
              <CardContent className="space-y-2 p-4">
                <div className="flex flex-wrap items-center gap-1">
                  <p className="mr-auto font-medium">{r.title}</p>
                  <Badge variant={r.obligation === "mandatory" ? "default" : "secondary"}>{labelOf(OBLIGATIONS, r.obligation)}</Badge>
                  <VerificationBadge source={r.source} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {[labelOf(INDUSTRIES, r.industry), r.workType, r.accidentTypes.map((a) => labelOf(ACCIDENT_TYPES, a)).join("·")].filter(Boolean).join(" · ")}
                </p>
                <ul className="list-disc pl-5 text-sm">
                  {r.rules.slice(0, 5).map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {ed.open && <RuleDialog key={ed.editing?.id ?? "new"} ed={ed} />}
    </div>
  );
}

function pickRule(r: SafetyRule): RuleInput {
  return { title: r.title, industry: r.industry, workType: r.workType, accidentTypes: r.accidentTypes ?? [], rules: r.rules ?? [], obligation: r.obligation, laws: r.laws ?? [], notes: r.notes ?? "" };
}

function RuleDialog({ ed }: { ed: ReturnType<typeof useEditorState<RuleInput>> }) {
  const { profile, can } = useSession();
  const ex = ed.editing;
  const [v, setV] = React.useState<RuleInput>(ex ? pickRule(ex as unknown as SafetyRule) : EMPTY_RULE);
  const [source, setSource] = React.useState<SourceMeta>(ex?.source ?? { ...EMPTY_SOURCE, collectedAt: todayIso() });
  const [busy, setBusy] = React.useState(false);
  const [trash, setTrash] = React.useState(false);
  const pii = useRecordPiiGate<RuleInput>(["title", "workType", "rules", "notes"], "안전수칙");
  const canEdit = can("knowledge.edit") && (!ex || ex.ownerId === profile.uid || can("project.updateAny"));
  const set = <K extends keyof RuleInput>(k: K, x: RuleInput[K]) => setV((s) => ({ ...s, [k]: x }));
  const save = async () => {
    try {
      const parsed = RuleSchema.parse(v) as RuleInput;
      const checked = await pii.check(parsed);
      if (!checked) return;
      setBusy(true);
      const changed = !ex || JSON.stringify(pickRule(ex as unknown as SafetyRule)) !== JSON.stringify(checked);
      const src = cleanSource(settleSource(source, { canVerify: can("knowledge.verify"), contentChanged: Boolean(ex) && changed && source.status === ex!.source.status, profile }));
      if (ex) await updateKnowledge(profile, "safetyRules", ex.id, { ...checked, source: src });
      else await createKnowledge(profile, "safetyRules", { ...checked, source: src });
      notifySuccess("안전수칙을 저장했습니다.");
      ed.close();
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={ed.open} onOpenChange={ed.setOpen}>
      {pii.dialog}
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" data-testid="rule-form">
        <DialogHeader>
          <DialogTitle>{ex ? "안전수칙" : "안전수칙 등록"}</DialogTitle>
          <DialogDescription>법적 의무사항과 권고사항을 구분하고, 근거 법령·출처를 함께 기록하세요.</DialogDescription>
        </DialogHeader>
        <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-2">
          <Field label="제목" htmlFor="rule-title" required className="sm:col-span-2">
            <Input id="rule-title" value={v.title} onChange={(e) => set("title", e.target.value)} placeholder="예: 믹서트럭 상부 점검 작업" />
          </Field>
          <Field label="업종" htmlFor="rule-industry">
            <NativeSelect id="rule-industry" value={v.industry} onChange={(e) => set("industry", e.target.value)} options={INDUSTRIES} placeholder="공통" />
          </Field>
          <Field label="작업 유형" htmlFor="rule-work">
            <Input id="rule-work" value={v.workType} onChange={(e) => set("workType", e.target.value)} />
          </Field>
          <Field label="의무·권고" htmlFor="rule-ob">
            <NativeSelect id="rule-ob" value={v.obligation} onChange={(e) => set("obligation", e.target.value as Obligation)} options={OBLIGATIONS} />
          </Field>
          <Field label="관련 재해 유형" htmlFor="rule-acc">
            <NativeSelect id="rule-acc" value={v.accidentTypes[0] ?? ""} onChange={(e) => set("accidentTypes", e.target.value ? [e.target.value] : [])} options={ACCIDENT_TYPES} placeholder="선택" />
          </Field>
          <div className="sm:col-span-2">
            <ListField id="rule-rules" label="안전수칙" value={v.rules} onChange={(x) => set("rules", x)} rows={5} />
          </div>
          <ListField id="rule-laws" label="근거 법령" value={v.laws} onChange={(x) => set("laws", x)} hint="법령 DB와 대조해 검증 여부를 표시합니다." />
          <Field label="메모" htmlFor="rule-notes">
            <Textarea id="rule-notes" rows={3} value={v.notes} onChange={(e) => set("notes", e.target.value)} />
          </Field>
          <div className="sm:col-span-2">
            <SourceFields value={source} onChange={setSource} canVerify={can("knowledge.verify")} prefix="rule-src" />
          </div>
        </fieldset>
        {ex && <VerifyActions col="safetyRules" id={ex.id} source={ex.source} />}
        <DialogFooter>
          {ex && canEdit && (
            <Button variant="ghost" className="mr-auto text-destructive" onClick={() => setTrash(true)}>
              <Trash2 /> 삭제
            </Button>
          )}
          <Button variant="outline" onClick={ed.close}>
            닫기
          </Button>
          {canEdit && (
            <Button onClick={save} disabled={busy} data-testid="save-rule">
              {busy && <Loader2 className="animate-spin" />} 저장
            </Button>
          )}
        </DialogFooter>
        <ConfirmDialog
          open={trash}
          onOpenChange={setTrash}
          title="안전수칙을 삭제할까요?"
          destructive
          confirmLabel="삭제"
          onConfirm={async () => {
            try {
              await trashKnowledge(profile, "safetyRules", ex!.id);
              notifySuccess("삭제했습니다.");
              ed.close();
            } catch (e) {
              notifyError(e, "삭제 실패");
            }
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- 업종별 유해·위험요인 ---------------- */

type HazardInput = { industry: string; process: string; hazard: string; accidentType: string; likelihood: number; severity: number; controls: string[]; seasons: string[]; laws: string[]; notes: string };
const EMPTY_HAZARD: HazardInput = { industry: "readyMixConcrete", process: "", hazard: "", accidentType: "", likelihood: 0, severity: 0, controls: [], seasons: [], laws: [], notes: "" };

function pickHazard(h: IndustryHazard): HazardInput {
  return { industry: h.industry, process: h.process, hazard: h.hazard, accidentType: h.accidentType, likelihood: h.likelihood, severity: h.severity, controls: h.controls ?? [], seasons: h.seasons ?? [], laws: h.laws ?? [], notes: h.notes ?? "" };
}

export function HazardsPage() {
  const { profile, can } = useSession();
  const { data, loading } = useHazards(profile.orgId);
  const [industry, setIndustry] = React.useState("");
  const [q, setQ] = React.useState("");
  const ed = useEditorState<HazardInput>(EMPTY_HAZARD);
  const items = data
    .filter((h) => (!industry || h.industry === industry) && (!q || `${h.process} ${h.hazard} ${h.controls.join(" ")}`.includes(q)))
    .sort((a, b) => riskLevel(b.likelihood, b.severity).score - riskLevel(a.likelihood, a.severity).score);
  return (
    <div className="space-y-6">
      <PageHeader
        title="업종별 유해·위험요인"
        description="레미콘·석산 등 업종·공정별 유해·위험요인과 감소대책을 관리합니다. 가능성×중대성은 위험성평가 참고값입니다."
        actions={
          can("knowledge.edit") ? (
            <Button onClick={ed.create} data-testid="new-hazard">
              <Plus /> 위험요인 등록
            </Button>
          ) : null
        }
      />
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="공정·위험요인 검색" value={q} onChange={(e) => setQ(e.target.value)} aria-label="위험요인 검색" />
        </div>
        <NativeSelect className="w-40" value={industry} onChange={(e) => setIndustry(e.target.value)} options={INDUSTRIES} placeholder="전체 업종" aria-label="업종 필터" />
      </div>
      {loading ? (
        <Skeleton className="h-48 w-full" />
      ) : !items.length ? (
        <EmptyState icon={Factory} title={data.length ? "조건에 맞는 위험요인이 없습니다." : "등록된 위험요인이 없습니다."} description="위험성평가 결과나 공식 자료를 근거로 업종별 위험요인을 등록하세요." />
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm" data-testid="hazard-list">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-3">업종·공정</th>
                  <th className="p-3">유해·위험요인</th>
                  <th className="p-3">위험성</th>
                  <th className="p-3">감소대책</th>
                  <th className="p-3">검증</th>
                </tr>
              </thead>
              <tbody>
                {items.map((h) => {
                  const r = riskLevel(h.likelihood, h.severity);
                  return (
                    <tr key={h.id} className="cursor-pointer border-t hover:bg-accent/40" onClick={() => ed.edit({ ...pickHazard(h), id: h.id, ownerId: h.ownerId, source: h.source })} data-testid="hazard-row">
                      <td className="p-3 text-xs">
                        {labelOf(INDUSTRIES, h.industry)}
                        <br />
                        {h.process}
                      </td>
                      <td className="p-3">
                        {h.hazard}
                        <p className="text-xs text-muted-foreground">
                          {labelOf(ACCIDENT_TYPES, h.accidentType)} {h.seasons.length > 0 && `· ${h.seasons.map((s) => labelOf(SEASONS, s)).join("·")}`}
                        </p>
                      </td>
                      <td className="p-3">
                        <Badge variant={r.tone}>
                          {r.label}
                          {r.score ? ` ${r.score}` : ""}
                        </Badge>
                      </td>
                      <td className="p-3 text-xs">{h.controls.slice(0, 3).join(" / ")}</td>
                      <td className="p-3">
                        <VerificationBadge source={h.source} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
      {ed.open && <HazardDialog key={ed.editing?.id ?? "new"} ed={ed} />}
    </div>
  );
}

function HazardDialog({ ed }: { ed: ReturnType<typeof useEditorState<HazardInput>> }) {
  const { profile, can } = useSession();
  const ex = ed.editing;
  const [v, setV] = React.useState<HazardInput>(ex ? pickHazard(ex as unknown as IndustryHazard) : EMPTY_HAZARD);
  const [source, setSource] = React.useState<SourceMeta>(ex?.source ?? { ...EMPTY_SOURCE, collectedAt: todayIso() });
  const [busy, setBusy] = React.useState(false);
  const [trash, setTrash] = React.useState(false);
  const canEdit = can("knowledge.edit") && (!ex || ex.ownerId === profile.uid || can("project.updateAny"));
  const set = <K extends keyof HazardInput>(k: K, x: HazardInput[K]) => setV((s) => ({ ...s, [k]: x }));
  const r = riskLevel(v.likelihood, v.severity);
  const save = async () => {
    setBusy(true);
    try {
      const parsed = HazardSchema.parse(v) as HazardInput;
      const changed = !ex || JSON.stringify(pickHazard(ex as unknown as IndustryHazard)) !== JSON.stringify(parsed);
      const src = cleanSource(settleSource(source, { canVerify: can("knowledge.verify"), contentChanged: Boolean(ex) && changed && source.status === ex!.source.status, profile }));
      if (ex) await updateKnowledge(profile, "industryHazards", ex.id, { ...parsed, source: src });
      else await createKnowledge(profile, "industryHazards", { ...parsed, source: src });
      notifySuccess("위험요인을 저장했습니다.");
      ed.close();
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy(false);
    }
  };
  const num = (k: "likelihood" | "severity", max: number) => (
    <select id={`hz-${k}`} className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm" value={v[k]} onChange={(e) => set(k, Number(e.target.value))}>
      <option value={0}>미평가</option>
      {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
        <option key={n} value={n}>
          {n}
        </option>
      ))}
    </select>
  );
  return (
    <Dialog open={ed.open} onOpenChange={ed.setOpen}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" data-testid="hazard-form">
        <DialogHeader>
          <DialogTitle>{ex ? "유해·위험요인" : "유해·위험요인 등록"}</DialogTitle>
          <DialogDescription>위험성 수치는 사업장 위험성평가 기준에 맞게 조정하세요.</DialogDescription>
        </DialogHeader>
        <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-2">
          <Field label="업종" htmlFor="hz-industry">
            <NativeSelect id="hz-industry" value={v.industry} onChange={(e) => set("industry", e.target.value)} options={INDUSTRIES} />
          </Field>
          <Field label="공정·작업" htmlFor="hz-process">
            <Input id="hz-process" value={v.process} onChange={(e) => set("process", e.target.value)} placeholder="예: 출하장 믹서트럭 후진" />
          </Field>
          <Field label="유해·위험요인" htmlFor="hz-hazard" required className="sm:col-span-2">
            <Input id="hz-hazard" value={v.hazard} onChange={(e) => set("hazard", e.target.value)} placeholder="예: 후진 차량 사각지대에 근로자 진입" />
          </Field>
          <Field label="재해 유형" htmlFor="hz-acc">
            <NativeSelect id="hz-acc" value={v.accidentType} onChange={(e) => set("accidentType", e.target.value)} options={ACCIDENT_TYPES} placeholder="선택" />
          </Field>
          <div className="grid grid-cols-3 items-end gap-2">
            <Field label="가능성(1~5)" htmlFor="hz-likelihood">
              {num("likelihood", 5)}
            </Field>
            <Field label="중대성(1~4)" htmlFor="hz-severity">
              {num("severity", 4)}
            </Field>
            <Badge variant={r.tone} className="mb-2 justify-center">
              {r.label} {r.score || ""}
            </Badge>
          </div>
          <div className="sm:col-span-2">
            <ListField id="hz-controls" label="위험성 감소대책" value={v.controls} onChange={(x) => set("controls", x)} rows={4} />
          </div>
          <fieldset>
            <legend className="mb-1 text-sm font-medium">주의 계절</legend>
            <div className="flex gap-3">
              {SEASONS.map((s) => (
                <label key={s.value} className="flex items-center gap-1 text-sm">
                  <input type="checkbox" checked={v.seasons.includes(s.value)} onChange={(e) => set("seasons", e.target.checked ? [...v.seasons, s.value] : v.seasons.filter((x) => x !== s.value))} />
                  {s.label}
                </label>
              ))}
            </div>
          </fieldset>
          <ListField id="hz-laws" label="관련 법령" value={v.laws} onChange={(x) => set("laws", x)} />
          <div className="sm:col-span-2">
            <SourceFields value={source} onChange={setSource} canVerify={can("knowledge.verify")} prefix="hz-src" />
          </div>
        </fieldset>
        {ex && <VerifyActions col="industryHazards" id={ex.id} source={ex.source} />}
        <DialogFooter>
          {ex && canEdit && (
            <Button variant="ghost" className="mr-auto text-destructive" onClick={() => setTrash(true)}>
              <Trash2 /> 삭제
            </Button>
          )}
          <Button variant="outline" onClick={ed.close}>
            닫기
          </Button>
          {canEdit && (
            <Button onClick={save} disabled={busy} data-testid="save-hazard">
              {busy && <Loader2 className="animate-spin" />} 저장
            </Button>
          )}
        </DialogFooter>
        <ConfirmDialog
          open={trash}
          onOpenChange={setTrash}
          title="위험요인을 삭제할까요?"
          destructive
          confirmLabel="삭제"
          onConfirm={async () => {
            try {
              await trashKnowledge(profile, "industryHazards", ex!.id);
              notifySuccess("삭제했습니다.");
              ed.close();
            } catch (e) {
              notifyError(e, "삭제 실패");
            }
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
