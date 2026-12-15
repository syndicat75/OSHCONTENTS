"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Scale, Siren, Sparkles } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useAccidentCases, useLegalRefs, usePlans } from "@/lib/data/knowledge";
import { ACCIDENT_TYPES, labelOf } from "@/lib/domain/constants";
import { formatDate } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { VerificationBadge } from "@/components/knowledge/shared";

function Shell({ icon: Icon, title, desc, href, more, loading, empty, testId, children }: { icon: LucideIcon; title: string; desc: string; href: string; more: string; loading: boolean; empty: string | null; testId: string; children: React.ReactNode }) {
  return (
    <Card data-testid={testId}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4" /> {title}
        </CardTitle>
        <CardDescription>{desc}</CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? <Skeleton className="h-20 w-full" /> : empty ? <p className="py-4 text-center text-sm text-muted-foreground">{empty}</p> : <ul className="flex flex-col divide-y text-sm">{children}</ul>}
        <Button asChild variant="link" className="mt-1 h-auto px-0">
          <Link href={href}>{more}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

/** 대시보드 4단계 카드: 최근 재해사례 · 최근 확인된 법령 개정 · AI 추천 주제 */
export function SafetyCards() {
  const { profile } = useSession();
  const cases = useAccidentCases(profile.orgId);
  const laws = useLegalRefs(profile.orgId);
  const plans = usePlans(profile.orgId);

  const recentCases = cases.data.slice(0, 4);
  // 최근 개정(원문 변경 이력)이 기록되었거나 최근 검증된 법령
  const lawEvents = laws.data
    .map((l) => {
      const rev = l.revisions?.[l.revisions.length - 1];
      return { l, at: rev?.at || l.source?.lastVerifiedAt || "", kind: rev ? "개정 반영" : l.source?.lastVerifiedAt ? "검증" : "" };
    })
    .filter((x) => x.kind)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 4);
  const recs = plans.data.filter((p) => p.recommendation).slice(0, 4);

  return (
    <>
      <Shell icon={Sparkles} title="AI 추천 콘텐츠 주제" desc="기획실에서 선택한 최근 추천 주제" href="/planner" more="기획실에서 새 추천 받기" loading={plans.loading} empty={recs.length ? null : "아직 선택한 추천 주제가 없습니다. 기획실에서 재해사례·법령·계절 위험요인 기반 추천을 받아 보세요."} testId="dash-plans">
        {recs.map((p) => (
          <li key={p.id} className="py-2">
            <Link href={`/planner/${p.id}`} className="font-medium hover:underline">
              {p.plan?.title || p.recommendation!.title}
            </Link>
            <div className="line-clamp-1 text-xs text-muted-foreground">{p.recommendation!.reason}</div>
          </li>
        ))}
      </Shell>
      <Shell icon={Siren} title="최근 등록된 산업재해 사례" desc={`등록 ${cases.data.length}건`} href="/accidents" more="재해사례 DB" loading={cases.loading} empty={recentCases.length ? null : "등록된 재해사례가 없습니다."} testId="dash-cases">
        {recentCases.map((c) => (
          <li key={c.id} className="flex items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <Link href={`/accidents/${c.id}`} className="block truncate font-medium hover:underline">
                {c.title || "(제목 미확인)"}
              </Link>
              <div className="text-xs text-muted-foreground">
                {[c.occurredAt || "발생일 미확인", c.accidentType ? labelOf(ACCIDENT_TYPES, c.accidentType) : "재해유형 미확인"].join(" · ")}
              </div>
            </div>
            <VerificationBadge source={c.source} />
          </li>
        ))}
      </Shell>
      <Shell icon={Scale} title="최근 확인된 법령 개정사항" desc="원문 변경을 반영했거나 공식 출처로 검증한 법령" href="/laws" more="법령 DB" loading={laws.loading} empty={lawEvents.length ? null : "확인된 개정·검증 기록이 없습니다. 법령 DB에서 국가법령정보센터 최신 원문 확인을 실행하세요."} testId="dash-laws">
        {lawEvents.map(({ l, at, kind }) => (
          <li key={l.id} className="flex items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <Link href={`/laws/${l.id}`} className="block truncate font-medium hover:underline">
                {l.lawName} {l.article}
              </Link>
              <div className="text-xs text-muted-foreground">
                {kind} · {formatDate(at)}
                {l.source?.effectiveAt && ` · 시행 ${l.source.effectiveAt}`}
              </div>
            </div>
            <VerificationBadge source={l.source} />
          </li>
        ))}
      </Shell>
    </>
  );
}
