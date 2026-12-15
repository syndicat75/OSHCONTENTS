"use client";

import * as React from "react";
import Link from "next/link";
import { ClipboardCheck, Loader2, ShieldAlert } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { apiFetch } from "@/lib/api-client";
import { setReviewDecision, useProjectReviews } from "@/lib/data/knowledge";
import { findContentForProject, loadContentOnce, loadEpisodeWithPanels } from "@/lib/data/content";
import { firebase } from "@/lib/firebase/client";
import { notifyError, notifySuccess } from "@/lib/notify";
import { formatDate } from "@/lib/utils";
import { REVIEW_DECISIONS, REVIEW_DISCLAIMER, REVIEW_ITEMS, REVIEW_VERDICTS, type ReviewDecision, type ReviewRecord, type ReviewVerdict } from "@/lib/domain/safety";
import type { Project } from "@/lib/domain/types";
import type { EditorDoc, WebtoonPanel } from "@/lib/domain/webtoon";
import { useCostConfirm } from "@/components/ai/cost-confirm";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const REVIEWABLE_TYPES = ["webtoon", "poster", "cardnews", "publishing", "education", "tbm", "quiz", "ebook"];
const MAX_IMAGES = 4;
const MAX_SIDE = 1024;

export function VerdictBadge({ verdict }: { verdict: ReviewVerdict }) {
  const v = REVIEW_VERDICTS.find((x) => x.value === verdict);
  return (
    <Badge variant={(v?.tone ?? "secondary") as "success" | "secondary" | "warning" | "destructive"} data-testid={`verdict-${verdict}`}>
      {v?.label ?? verdict}
    </Badge>
  );
}

export function ReviewDisclaimer({ text }: { text?: string }) {
  return (
    <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs" data-testid="review-disclaimer">
      <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" />
      {text || REVIEW_DISCLAIMER}
    </p>
  );
}

/** 검토용 이미지: 편집 문서를 브라우저에서 그려 JPEG(긴 변 ≤1024px)로 만든다 */
async function captureImages(orgId: string, project: Project): Promise<string[]> {
  const { renderDoc } = await import("@/components/design/render");
  let docs: EditorDoc[] = [];
  let panels: WebtoonPanel[] | undefined;
  if (project.contentType === "webtoon") {
    const { db } = firebase();
    const { collection, getDocs, query, where } = await import("firebase/firestore");
    const q = await getDocs(query(collection(db, "webtoonEpisodes"), where("orgId", "==", orgId), where("projectId", "==", project.id)));
    const epDoc = q.docs.find((d) => !d.data().deleted);
    if (!epDoc) return [];
    const loaded = await loadEpisodeWithPanels(orgId, epDoc.id);
    if (!loaded?.ep.editor) return [];
    docs = [loaded.ep.editor];
    panels = loaded.panels;
  } else {
    const cid = await findContentForProject(orgId, project.id);
    const c = cid ? await loadContentOnce(cid) : null;
    docs = (c?.pages ?? []).map((p) => p.doc).filter(Boolean) as EditorDoc[];
  }
  const out: string[] = [];
  for (const d of docs.slice(0, MAX_IMAGES)) {
    const canvas = await renderDoc(d, { panels, pixelRatio: Math.min(1, MAX_SIDE / Math.max(d.width, d.height)) });
    out.push(canvas.toDataURL("image/jpeg", 0.8));
  }
  return out;
}

export function AiReviewPanel({ project }: { project: Project }) {
  const { profile, can } = useSession();
  const { confirmCost, costDialog } = useCostConfirm();
  const reviews = useProjectReviews(profile.orgId, project.id);
  const [withImages, setWithImages] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const supported = REVIEWABLE_TYPES.includes(project.contentType);
  const latest = reviews.data[0];

  const run = async () => {
    setBusy(true);
    try {
      let images: string[] = [];
      if (withImages) {
        try {
          images = await captureImages(profile.orgId, project);
        } catch (e) {
          notifyError(e, "검토용 이미지를 만들지 못했습니다. 글자 내용만 검토합니다.");
        }
      }
      const est = await confirmCost(
        "AI 콘텐츠 검토",
        { kind: "text", inputChars: 8000, maxOutputTokens: 6000, images: images.length },
        `17개 항목을 검토합니다${images.length ? `(디자인 이미지 ${images.length}장 포함)` : "(이미지 없이 글자 내용만)"}. 결과는 참고용이며 콘텐츠를 자동 수정하지 않습니다.`,
      );
      if (!est) return;
      const r = await apiFetch<{ id: string; overall: ReviewVerdict }>("/api/reviews", { method: "POST", json: { projectId: project.id, images, confirm: true, force: true } });
      notifySuccess(`검토 완료: ${REVIEW_VERDICTS.find((v) => v.value === r.overall)?.label}`, "항목별 결과를 확인하고 처리 상태를 기록하세요.");
    } catch (e) {
      notifyError(e, "AI 검토 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card data-testid="ai-review">
      {costDialog}
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ClipboardCheck className="size-4" /> AI 콘텐츠 검토
        </CardTitle>
        <CardDescription>법령·사실관계·보호구·개인정보·저작권 등 17개 항목을 점검합니다.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <ReviewDisclaimer />
        {!supported ? (
          <p className="text-muted-foreground">이 콘텐츠 유형은 아직 AI 검토를 지원하지 않습니다(웹툰·포스터·카드뉴스·게시자료 지원).</p>
        ) : (
          can("review.run") && (
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={withImages} onChange={(e) => setWithImages(e.target.checked)} data-testid="review-with-images" />
                디자인 이미지도 함께 검토(최대 {MAX_IMAGES}장, 비용 증가)
              </label>
              <Button onClick={run} disabled={busy} className="w-full" data-testid="run-review">
                {busy ? <Loader2 className="animate-spin" /> : <ClipboardCheck />} AI 검토 실행
              </Button>
            </div>
          )
        )}
        {latest && (
          <div className="flex items-center justify-between gap-2 rounded-md border p-2" data-testid="latest-review">
            <span>
              최근 검토 <VerdictBadge verdict={latest.overall} />
              <span className="ml-1 text-xs text-muted-foreground">{formatDate(latest.createdAt, true)}</span>
            </span>
            <Button size="sm" variant="outline" asChild>
              <Link href={`/reviews/${latest.id}`} data-testid="open-review">
                결과 보기
              </Link>
            </Button>
          </div>
        )}
        {reviews.data.length > 1 && (
          <Link href={`/reviews?project=${project.id}`} className="text-xs text-primary hover:underline">
            이전 검토 {reviews.data.length - 1}건
          </Link>
        )}
      </CardContent>
    </Card>
  );
}

/** 검토 결과 상세: 17개 항목 + 처리 상태(사용자가 직접 수정하고 기록) */
export function ReviewResult({ record }: { record: ReviewRecord }) {
  const { profile, can } = useSession();
  const canDecide = can("review.run");
  const items = [...record.items].sort((a, b) => {
    const r = (v: ReviewVerdict) => REVIEW_VERDICTS.find((x) => x.value === v)?.rank ?? 0;
    return r(b.verdict) - r(a.verdict);
  });
  const counts = REVIEW_VERDICTS.map((v) => ({ ...v, n: record.items.filter((i) => i.verdict === v.value).length })).filter((v) => v.n);

  const decide = async (key: string, value: ReviewDecision) => {
    try {
      await setReviewDecision(profile, record, key, value, record.decisions?.[key as keyof ReviewRecord["decisions"]]?.note ?? "");
    } catch (e) {
      notifyError(e, "처리 상태 저장 실패");
    }
  };

  return (
    <div className="space-y-4">
      <ReviewDisclaimer text={record.disclaimer} />
      <Card>
        <CardContent className="space-y-2 p-4 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            종합 판정 <VerdictBadge verdict={record.overall} />
            {counts.map((c) => (
              <span key={c.value} className="text-xs text-muted-foreground">
                {c.label} {c.n}
              </span>
            ))}
          </p>
          <p data-testid="review-summary">{record.summary}</p>
          <p className="text-xs text-muted-foreground">
            {record.createdByName} · {formatDate(record.createdAt, true)} · {record.model} · 이미지 {record.imagesReviewed}장 · ${record.costUsd.toFixed(4)}
          </p>
        </CardContent>
      </Card>
      <ul className="space-y-2" data-testid="review-items">
        {items.map((it) => {
          const meta = REVIEW_ITEMS.find((x) => x.key === it.key);
          const dec = record.decisions?.[it.key];
          return (
            <li key={it.key} className="rounded-md border p-3 text-sm" data-testid="review-item">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{meta?.label ?? it.key}</span>
                <VerdictBadge verdict={it.verdict} />
                {it.verdict !== "ok" && (
                  <select
                    className="ml-auto h-8 rounded-md border border-input bg-card px-2 text-xs"
                    value={dec?.value ?? "open"}
                    disabled={!canDecide}
                    onChange={(e) => decide(it.key, e.target.value as ReviewDecision)}
                    aria-label={`${meta?.label} 처리 상태`}
                    data-testid="review-decision"
                  >
                    {REVIEW_DECISIONS.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {it.findings.length > 0 && (
                <ul className="mt-1 list-disc pl-5">
                  {it.findings.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              )}
              {it.checks.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground" data-testid="rule-checks">
                  {it.checks.map((c, i) => (
                    <li key={i}>[자동 점검] {c}</li>
                  ))}
                </ul>
              )}
              {it.suggestion && <p className="mt-1 text-xs">수정 제안: {it.suggestion}</p>}
              {dec && dec.value !== "open" && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {dec.by} · {formatDate(dec.at, true)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
