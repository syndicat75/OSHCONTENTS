"use client";

import * as React from "react";
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, Plus, Trash2 } from "lucide-react";
import {
  LIKELIHOOD_LABELS,
  riskGrade,
  riskScore,
  SEVERITY_LABELS,
  SLIDE_LAYOUTS,
  timeCoverage,
  type EduActivity,
  type EduCase,
  type EduCompare,
  type EduHazard,
  type EduLaw,
  type EducationMaterial,
  type EduSlide,
  type Mcq,
  type OxItem,
} from "@/lib/domain/education";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { linesToText, textToLines } from "./shared";

function ListEditor<T>({ items, onChange, empty, render, disabled, addLabel, testid, max = 40 }: { items: T[]; onChange: (v: T[]) => void; empty: () => T; render: (item: T, set: (v: T) => void, i: number) => React.ReactNode; disabled?: boolean; addLabel: string; testid: string; max?: number }) {
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div className="space-y-3" data-testid={testid}>
      {items.map((it, i) => (
        <div key={i} className="rounded-lg border p-3">
          <div className="mb-2 flex items-center gap-1">
            <Badge variant="outline">{i + 1}</Badge>
            <span className="flex-1" />
            {!disabled && (
              <>
                <Button size="icon" variant="ghost" className="size-7" aria-label="위로" onClick={() => move(i, -1)} disabled={i === 0}>
                  <ArrowUp className="size-3.5" />
                </Button>
                <Button size="icon" variant="ghost" className="size-7" aria-label="아래로" onClick={() => move(i, 1)} disabled={i === items.length - 1}>
                  <ArrowDown className="size-3.5" />
                </Button>
                <Button size="icon" variant="ghost" className="size-7" aria-label="삭제" onClick={() => onChange(items.filter((_, j) => j !== i))}>
                  <Trash2 className="size-3.5" />
                </Button>
              </>
            )}
          </div>
          {render(it, (v) => onChange(items.map((x, j) => (j === i ? v : x))), i)}
        </div>
      ))}
      {!disabled && items.length < max && (
        <Button size="sm" variant="outline" onClick={() => onChange([...items, empty()])}>
          <Plus /> {addLabel}
        </Button>
      )}
    </div>
  );
}

const L = ({ children }: { children: React.ReactNode }) => <span className="mb-0.5 block text-xs font-medium text-muted-foreground">{children}</span>;

export function TimeCoverage({ m, duration }: { m: EducationMaterial; duration: number }) {
  const c = timeCoverage(m, duration);
  return (
    <div className={cn("flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm", c.ok ? "border-success/40 bg-success/5" : "border-warning/50 bg-warning/10")} data-testid="time-coverage">
      {c.ok ? <CheckCircle2 className="size-4 text-success" /> : <AlertTriangle className="size-4 text-warning" />}
      구성 시간 {c.total}분 / 교육시간 {duration}분 (슬라이드 {c.slides}분 + 실습·토론 {c.activities}분)
      {!c.ok && <span className="text-xs">— 교육시간의 ±15% 범위를 벗어났습니다. 슬라이드 시간이나 내용을 조정하세요.</span>}
    </div>
  );
}

export function MaterialEditor({ value, onChange, disabled, duration }: { value: EducationMaterial; onChange: (v: EducationMaterial) => void; disabled?: boolean; duration: number }) {
  const set = <K extends keyof EducationMaterial>(k: K, v: EducationMaterial[K]) => onChange({ ...value, [k]: v });
  const unverifiedLaws = value.laws.filter((l) => !l.verified).length;
  const hypothetical = value.cases.filter((c) => !c.fromDb).length;
  return (
    <div className="space-y-3">
      <TimeCoverage m={value} duration={duration} />
      <Tabs defaultValue="slides">
        <TabsList className="flex-wrap">
          <TabsTrigger value="slides" data-testid="mat-tab-slides">슬라이드·강사 설명 ({value.slides.length})</TabsTrigger>
          <TabsTrigger value="hazards" data-testid="mat-tab-hazards">위험요인·작업방법</TabsTrigger>
          <TabsTrigger value="facts" data-testid="mat-tab-facts">
            사례·법령 {unverifiedLaws + hypothetical > 0 && <Badge variant="warning" className="ml-1">확인 {unverifiedLaws + hypothetical}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="quiz" data-testid="mat-tab-quiz">평가·실습</TabsTrigger>
          <TabsTrigger value="plan" data-testid="mat-tab-plan">교안·요약·배포용</TabsTrigger>
        </TabsList>

        <TabsContent value="slides">
          <ListEditor<EduSlide>
            testid="slides-editor"
            items={value.slides}
            disabled={disabled}
            addLabel="슬라이드 추가"
            max={40}
            onChange={(v) => set("slides", v)}
            empty={() => ({ layout: "bullets", title: "", bullets: [], notes: "", minutes: 2, table: { headers: [], rows: [] }, imagePrompt: "" })}
            render={(s, upd, i) => (
              <div className="grid gap-2 md:grid-cols-[1fr_180px_90px]">
                <label>
                  <L>제목</L>
                  <Input value={s.title} disabled={disabled} onChange={(e) => upd({ ...s, title: e.target.value })} data-testid={`slide-title-${i}`} />
                </label>
                <label>
                  <L>구성</L>
                  <NativeSelect value={s.layout} disabled={disabled} onChange={(e) => upd({ ...s, layout: e.target.value as EduSlide["layout"] })} options={SLIDE_LAYOUTS} />
                </label>
                <label>
                  <L>시간(분)</L>
                  <Input type="number" min={0} max={120} value={s.minutes} disabled={disabled} onChange={(e) => upd({ ...s, minutes: Math.max(0, Math.min(120, Number(e.target.value) || 0)) })} />
                </label>
                <label className="md:col-span-1">
                  <L>슬라이드 본문(한 줄에 하나)</L>
                  <Textarea rows={4} value={linesToText(s.bullets)} disabled={disabled} onChange={(e) => upd({ ...s, bullets: textToLines(e.target.value, 10) })} />
                </label>
                <label className="md:col-span-2">
                  <L>강사 설명(슬라이드 노트 — 화면에 표시되지 않음)</L>
                  <Textarea rows={4} value={s.notes} disabled={disabled} onChange={(e) => upd({ ...s, notes: e.target.value })} data-testid={`slide-notes-${i}`} />
                </label>
                {s.layout === "table" && (
                  <label className="md:col-span-3">
                    <L>표(첫 줄 머리글, 칸은 | 로 구분)</L>
                    <Textarea
                      rows={4}
                      value={[s.table.headers, ...s.table.rows.map((r) => r.cells)].map((r) => r.join(" | ")).join("\n")}
                      disabled={disabled}
                      onChange={(e) => {
                        const rows = e.target.value.split("\n").filter((x) => x.trim()).map((r) => r.split("|").map((c) => c.trim()).slice(0, 8));
                        upd({ ...s, table: { headers: rows[0] ?? [], rows: rows.slice(1, 13).map((cells) => ({ cells })) } });
                      }}
                    />
                  </label>
                )}
                <label className="md:col-span-3">
                  <L>이미지 설명(AI 이미지 생성용, 올바른 보호구 착용 상태를 구체적으로)</L>
                  <Input value={s.imagePrompt} disabled={disabled} onChange={(e) => upd({ ...s, imagePrompt: e.target.value })} />
                </label>
              </div>
            )}
          />
        </TabsContent>

        <TabsContent value="hazards" className="space-y-4">
          <h3 className="text-sm font-semibold">유해·위험요인과 위험성 감소대책(가능성 1~5 × 중대성 1~4)</h3>
          <ListEditor<EduHazard>
            testid="hazards-editor"
            items={value.hazards}
            disabled={disabled}
            addLabel="위험요인 추가"
            max={15}
            onChange={(v) => set("hazards", v)}
            empty={() => ({ hazard: "", cause: "", likelihood: 3, severity: 2, controls: [] })}
            render={(h, upd) => {
              const sc = riskScore(h.likelihood, h.severity);
              const g = riskGrade(sc);
              return (
                <div className="grid gap-2 md:grid-cols-2">
                  <label>
                    <L>유해·위험요인</L>
                    <Input value={h.hazard} disabled={disabled} onChange={(e) => upd({ ...h, hazard: e.target.value })} className="border-red-300" />
                  </label>
                  <label>
                    <L>원인</L>
                    <Input value={h.cause} disabled={disabled} onChange={(e) => upd({ ...h, cause: e.target.value })} />
                  </label>
                  <div className="flex items-end gap-2">
                    <label className="flex-1">
                      <L>가능성(빈도)</L>
                      <NativeSelect value={String(h.likelihood)} disabled={disabled} onChange={(e) => upd({ ...h, likelihood: Number(e.target.value) })} options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: LIKELIHOOD_LABELS[n] }))} />
                    </label>
                    <label className="flex-1">
                      <L>중대성(강도)</L>
                      <NativeSelect value={String(h.severity)} disabled={disabled} onChange={(e) => upd({ ...h, severity: Number(e.target.value) })} options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: SEVERITY_LABELS[n] }))} />
                    </label>
                    <span className="mb-2 rounded px-2 py-1 text-xs font-semibold text-white" style={{ background: g.color }} data-testid="risk-score">
                      {sc} · {g.label}
                    </span>
                  </div>
                  <label>
                    <L>위험성 감소대책(한 줄에 하나)</L>
                    <Textarea rows={3} value={linesToText(h.controls)} disabled={disabled} onChange={(e) => upd({ ...h, controls: textToLines(e.target.value, 8) })} className="border-green-300" />
                  </label>
                </div>
              );
            }}
          />
          <h3 className="text-sm font-semibold">불안전한 작업방법 ↔ 올바른 작업방법</h3>
          <ListEditor<EduCompare>
            testid="compare-editor"
            items={value.comparisons}
            disabled={disabled}
            addLabel="비교 추가"
            max={10}
            onChange={(v) => set("comparisons", v)}
            empty={() => ({ situation: "", wrong: "", right: "" })}
            render={(x, upd) => (
              <div className="grid gap-2 md:grid-cols-3">
                <label>
                  <L>작업 상황</L>
                  <Input value={x.situation} disabled={disabled} onChange={(e) => upd({ ...x, situation: e.target.value })} />
                </label>
                <label>
                  <L>✕ 불안전한 작업방법</L>
                  <Textarea rows={2} value={x.wrong} disabled={disabled} onChange={(e) => upd({ ...x, wrong: e.target.value })} className="border-red-300" />
                </label>
                <label>
                  <L>○ 올바른 작업방법</L>
                  <Textarea rows={2} value={x.right} disabled={disabled} onChange={(e) => upd({ ...x, right: e.target.value })} className="border-green-300" />
                </label>
              </div>
            )}
          />
        </TabsContent>

        <TabsContent value="facts" className="space-y-4">
          <h3 className="text-sm font-semibold">재해사례</h3>
          <p className="text-xs text-muted-foreground">재해사례 DB에서 선택한 사례만 &lsquo;DB 사례&rsquo;로 표시됩니다. 그 밖의 사례는 &lsquo;가상 예시&rsquo;로 표시되며, 교육 시 실제 사고가 아님을 알려야 합니다.</p>
          <ListEditor<EduCase>
            testid="cases-editor"
            items={value.cases}
            disabled={disabled}
            addLabel="가상 예시 추가"
            max={6}
            onChange={(v) => set("cases", v)}
            empty={() => ({ title: "[가상 예시] ", summary: "", causes: [], lesson: "", caseId: "", fromDb: false, verified: false, sourceName: "" })}
            render={(x, upd) => (
              <div className="grid gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {x.fromDb ? <Badge variant={x.verified ? "success" : "warning"}>DB 사례 · {x.sourceName || "출처 미기재"} · {x.verified ? "검증됨" : "미검증"}</Badge> : <Badge variant="warning">가상 예시(실제 사고 아님)</Badge>}
                </div>
                <Input aria-label="사례 제목" value={x.title} disabled={disabled} onChange={(e) => upd({ ...x, title: e.target.value })} />
                <Textarea aria-label="사례 개요" rows={3} value={x.summary} disabled={disabled} onChange={(e) => upd({ ...x, summary: e.target.value })} />
                <label>
                  <L>원인(한 줄에 하나)</L>
                  <Textarea rows={2} value={linesToText(x.causes)} disabled={disabled} onChange={(e) => upd({ ...x, causes: textToLines(e.target.value, 8) })} />
                </label>
                <Input aria-label="교훈" value={x.lesson} disabled={disabled} onChange={(e) => upd({ ...x, lesson: e.target.value })} placeholder="교훈" />
              </div>
            )}
          />
          <h3 className="text-sm font-semibold">관련 법령(법적 의무 / 권고 구분)</h3>
          <p className="text-xs text-muted-foreground">법령 DB에서 검증된 조문과 정확히 일치할 때만 &lsquo;검증&rsquo;으로 표시됩니다. 법령명·조문을 고치면 검증 표시가 해제되며, 원문 확인 후 법령 DB에 등록·검증하세요.</p>
          <ListEditor<EduLaw>
            testid="laws-editor"
            items={value.laws}
            disabled={disabled}
            addLabel="법령 추가"
            max={15}
            onChange={(v) => set("laws", v)}
            empty={() => ({ lawName: "", article: "", summary: "", obligation: "recommended", appliesTo: "", effectiveAt: "", matchedRefId: null, verified: false })}
            render={(l, upd) => {
              const edit = (p: Partial<EduLaw>) => upd({ ...l, ...p, ...("lawName" in p || "article" in p ? { verified: false, matchedRefId: null } : {}) });
              return (
                <div className="grid gap-2 md:grid-cols-[2fr_1fr_140px]">
                  <Input aria-label="법령명" value={l.lawName} disabled={disabled} onChange={(e) => edit({ lawName: e.target.value })} placeholder="법령명" />
                  <Input aria-label="조문" value={l.article} disabled={disabled} onChange={(e) => edit({ article: e.target.value })} placeholder="조문(모르면 비움)" />
                  <NativeSelect aria-label="구분" value={l.obligation} disabled={disabled} onChange={(e) => edit({ obligation: e.target.value as EduLaw["obligation"] })} options={[{ value: "mandatory", label: "법적 의무" }, { value: "recommended", label: "권고" }]} />
                  <Textarea aria-label="요지" rows={2} value={l.summary} disabled={disabled} onChange={(e) => edit({ summary: e.target.value })} className="md:col-span-3" />
                  <Input aria-label="적용대상" value={l.appliesTo} disabled={disabled} onChange={(e) => edit({ appliesTo: e.target.value })} placeholder="적용대상" />
                  <Input aria-label="시행일" value={l.effectiveAt} disabled={disabled} onChange={(e) => edit({ effectiveAt: e.target.value })} placeholder="시행일(확인 후 입력)" />
                  <span className="self-center">{l.verified ? <Badge variant="success">✔ 법령 DB 검증</Badge> : <Badge variant="warning">⚠ 미검증</Badge>}</span>
                </div>
              );
            }}
          />
        </TabsContent>

        <TabsContent value="quiz" className="space-y-4">
          <h3 className="text-sm font-semibold">객관식 평가문제</h3>
          <McqEditor items={value.mcq} onChange={(v) => set("mcq", v)} disabled={disabled} />
          <h3 className="text-sm font-semibold">OX 퀴즈</h3>
          <OxEditor items={value.ox} onChange={(v) => set("ox", v)} disabled={disabled} />
          <h3 className="text-sm font-semibold">실습·토론</h3>
          <ListEditor<EduActivity>
            testid="activities-editor"
            items={value.activities}
            disabled={disabled}
            addLabel="활동 추가"
            max={6}
            onChange={(v) => set("activities", v)}
            empty={() => ({ kind: "discussion", title: "", minutes: 5, guide: "", questions: [] })}
            render={(a, upd) => (
              <div className="grid gap-2 md:grid-cols-[140px_1fr_90px]">
                <NativeSelect aria-label="활동 종류" value={a.kind} disabled={disabled} onChange={(e) => upd({ ...a, kind: e.target.value as EduActivity["kind"] })} options={[{ value: "discussion", label: "토론" }, { value: "practice", label: "실습" }]} />
                <Input aria-label="활동 제목" value={a.title} disabled={disabled} onChange={(e) => upd({ ...a, title: e.target.value })} />
                <Input aria-label="활동 시간(분)" type="number" min={0} max={120} value={a.minutes} disabled={disabled} onChange={(e) => upd({ ...a, minutes: Math.max(0, Math.min(120, Number(e.target.value) || 0)) })} />
                <Textarea aria-label="진행 방법" rows={3} value={a.guide} disabled={disabled} onChange={(e) => upd({ ...a, guide: e.target.value })} className="md:col-span-2" />
                <Textarea aria-label="질문" rows={3} value={linesToText(a.questions)} disabled={disabled} onChange={(e) => upd({ ...a, questions: textToLines(e.target.value, 8) })} />
              </div>
            )}
          />
        </TabsContent>

        <TabsContent value="plan" className="grid gap-3 md:grid-cols-2">
          <label>
            <L>학습 목표(한 줄에 하나)</L>
            <Textarea rows={4} value={linesToText(value.lessonPlan.objectives)} disabled={disabled} onChange={(e) => set("lessonPlan", { ...value.lessonPlan, objectives: textToLines(e.target.value, 10) })} />
          </label>
          <label>
            <L>준비물</L>
            <Textarea rows={4} value={linesToText(value.lessonPlan.preparation)} disabled={disabled} onChange={(e) => set("lessonPlan", { ...value.lessonPlan, preparation: textToLines(e.target.value, 15) })} />
          </label>
          <label className="md:col-span-2">
            <L>시간 계획(한 줄에 &quot;분 | 활동 | 방법&quot;)</L>
            <Textarea
              rows={5}
              value={value.lessonPlan.timeline.map((t) => `${t.minutes} | ${t.activity} | ${t.method}`).join("\n")}
              disabled={disabled}
              onChange={(e) =>
                set("lessonPlan", {
                  ...value.lessonPlan,
                  timeline: e.target.value
                    .split("\n")
                    .filter((x) => x.trim())
                    .slice(0, 30)
                    .map((r) => {
                      const [m, a, w] = r.split("|").map((x) => x.trim());
                      return { minutes: Math.max(0, Number(m) || 0), activity: a ?? "", method: w ?? "" };
                    }),
                })
              }
            />
          </label>
          <label className="md:col-span-2">
            <L>강사 진행 요령</L>
            <Textarea rows={3} value={value.instructorGuide} disabled={disabled} onChange={(e) => set("instructorGuide", e.target.value)} />
          </label>
          <label>
            <L>교육 핵심 요약</L>
            <Textarea rows={4} value={linesToText(value.summary)} disabled={disabled} onChange={(e) => set("summary", textToLines(e.target.value, 12))} />
          </label>
          <div className="space-y-2">
            <L>근로자 배포용 요약</L>
            <Input aria-label="배포용 제목" value={value.handout.title} disabled={disabled} onChange={(e) => set("handout", { ...value.handout, title: e.target.value })} />
            <Textarea aria-label="배포용 도입" rows={2} value={value.handout.intro} disabled={disabled} onChange={(e) => set("handout", { ...value.handout, intro: e.target.value })} />
            <Textarea aria-label="배포용 핵심" rows={3} value={linesToText(value.handout.points)} disabled={disabled} onChange={(e) => set("handout", { ...value.handout, points: textToLines(e.target.value) })} />
            <div className="grid grid-cols-2 gap-2">
              <Textarea aria-label="해야 할 것" rows={3} value={linesToText(value.handout.dos)} disabled={disabled} onChange={(e) => set("handout", { ...value.handout, dos: textToLines(e.target.value, 10) })} placeholder="○ 해야 할 것" />
              <Textarea aria-label="하지 말 것" rows={3} value={linesToText(value.handout.donts)} disabled={disabled} onChange={(e) => set("handout", { ...value.handout, donts: textToLines(e.target.value, 10) })} placeholder="✕ 하지 말 것" />
            </div>
            <Input aria-label="비상시 조치" value={value.handout.emergency} disabled={disabled} onChange={(e) => set("handout", { ...value.handout, emergency: e.target.value })} />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

const CIRCLED = "①②③④⑤";

export function McqEditor({ items, onChange, disabled }: { items: Mcq[]; onChange: (v: Mcq[]) => void; disabled?: boolean }) {
  return (
    <ListEditor<Mcq>
      testid="mcq-editor"
      items={items}
      disabled={disabled}
      addLabel="객관식 추가"
      max={30}
      onChange={onChange}
      empty={() => ({ question: "", choices: ["", "", "", ""], answer: 0, explanation: "" })}
      render={(q, upd, i) => (
        <div className="grid gap-2">
          <Input aria-label={`문제 ${i + 1}`} value={q.question} disabled={disabled} onChange={(e) => upd({ ...q, question: e.target.value })} placeholder="문제" data-testid={`mcq-q-${i}`} />
          <div className="grid gap-1 sm:grid-cols-2">
            {q.choices.map((ch, k) => (
              <label key={k} className="flex items-center gap-2">
                <input type="radio" name={`mcq-${i}`} checked={q.answer === k} disabled={disabled} onChange={() => upd({ ...q, answer: k })} aria-label={`${k + 1}번을 정답으로`} />
                <span className="text-sm">{CIRCLED[k]}</span>
                <Input value={ch} disabled={disabled} onChange={(e) => upd({ ...q, choices: q.choices.map((c, j) => (j === k ? e.target.value : c)) })} className={cn(q.answer === k && "border-success")} />
              </label>
            ))}
          </div>
          <Input aria-label="해설" value={q.explanation} disabled={disabled} onChange={(e) => upd({ ...q, explanation: e.target.value })} placeholder="해설" />
        </div>
      )}
    />
  );
}

export function OxEditor({ items, onChange, disabled }: { items: OxItem[]; onChange: (v: OxItem[]) => void; disabled?: boolean }) {
  return (
    <ListEditor<OxItem>
      testid="ox-editor"
      items={items}
      disabled={disabled}
      addLabel="OX 추가"
      max={30}
      onChange={onChange}
      empty={() => ({ statement: "", answer: true, explanation: "" })}
      render={(q, upd, i) => (
        <div className="grid gap-2 sm:grid-cols-[1fr_100px]">
          <Input aria-label={`OX 문제 ${i + 1}`} value={q.statement} disabled={disabled} onChange={(e) => upd({ ...q, statement: e.target.value })} />
          <NativeSelect aria-label="정답" value={q.answer ? "O" : "X"} disabled={disabled} onChange={(e) => upd({ ...q, answer: e.target.value === "O" })} options={[{ value: "O", label: "정답 O" }, { value: "X", label: "정답 X" }]} />
          <Input aria-label="해설" value={q.explanation} disabled={disabled} onChange={(e) => upd({ ...q, explanation: e.target.value })} placeholder="해설" className="sm:col-span-2" />
        </div>
      )}
    />
  );
}
