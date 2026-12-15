"use client";

import * as React from "react";
import Link from "next/link";
import { Plus, Search, Siren } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useAccidentCases } from "@/lib/data/knowledge";
import { ACCIDENT_TYPES, INDUSTRIES, labelOf } from "@/lib/domain/constants";
import { SOURCE_ORGS, VERIFICATION_STATUSES, type AccidentCase } from "@/lib/domain/safety";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { VerificationBadge } from "@/components/knowledge/shared";

function missingCount(c: AccidentCase) {
  return Object.values(c.fieldStates ?? {}).filter((s) => s === "missing").length;
}

export function CaseList() {
  const { profile, can } = useSession();
  const { data, loading } = useAccidentCases(profile.orgId);
  const [q, setQ] = React.useState("");
  const [industry, setIndustry] = React.useState("");
  const [type, setType] = React.useState("");
  const [status, setStatus] = React.useState("");
  const items = data.filter(
    (c) =>
      (!q || `${c.title} ${c.overview} ${c.workType} ${c.location}`.includes(q)) &&
      (!industry || c.industry === industry) &&
      (!type || c.accidentType === type) &&
      (!status || c.source?.status === status),
  );
  return (
    <div className="space-y-6">
      <PageHeader
        title="산업재해 사례 데이터베이스"
        description="사고경위서를 올리면 AI가 등록 양식을 채우고, 자료에 없는 항목은 '미확인'으로 남깁니다. 출처·검증 상태를 함께 관리합니다."
        actions={
          can("knowledge.edit") ? (
            <Button asChild data-testid="new-case">
              <Link href="/accidents/new">
                <Plus /> 재해사례 등록
              </Link>
            </Button>
          ) : null
        }
      />
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="사고명·개요 검색" value={q} onChange={(e) => setQ(e.target.value)} aria-label="재해사례 검색" />
        </div>
        <NativeSelect className="w-40" value={industry} onChange={(e) => setIndustry(e.target.value)} options={INDUSTRIES} placeholder="전체 업종" aria-label="업종 필터" />
        <NativeSelect className="w-44" value={type} onChange={(e) => setType(e.target.value)} options={ACCIDENT_TYPES} placeholder="전체 재해 유형" aria-label="재해 유형 필터" />
        <NativeSelect className="w-36" value={status} onChange={(e) => setStatus(e.target.value)} options={VERIFICATION_STATUSES} placeholder="전체 검증 상태" aria-label="검증 상태 필터" />
      </div>
      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : !items.length ? (
        <EmptyState icon={Siren} title={data.length ? "조건에 맞는 사례가 없습니다." : "등록된 재해사례가 없습니다."} description="사고경위서·재발방지계획서를 올려 AI로 등록 양식을 채우거나 직접 입력하세요." />
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm" data-testid="case-list">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-3">사고명</th>
                  <th className="p-3">발생일</th>
                  <th className="p-3">업종·재해 유형</th>
                  <th className="p-3">출처</th>
                  <th className="p-3">상태</th>
                  <th className="p-3">수정일</th>
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id} className="border-t hover:bg-accent/40" data-testid="case-row">
                    <td className="p-3">
                      <Link href={`/accidents/${c.id}`} className="font-medium hover:underline">
                        {c.title}
                      </Link>
                      {c.workType && <p className="text-xs text-muted-foreground">{c.workType}</p>}
                    </td>
                    <td className="p-3 text-xs">{c.occurredAt || <span className="text-warning">미확인</span>}</td>
                    <td className="p-3 text-xs">
                      {labelOf(INDUSTRIES, c.industry) || "-"} · {labelOf(ACCIDENT_TYPES, c.accidentType) || "-"}
                    </td>
                    <td className="p-3 text-xs">{SOURCE_ORGS.find((o) => o.value === c.source?.org)?.label ?? c.source?.orgName ?? "-"}</td>
                    <td className="space-x-1 p-3">
                      <VerificationBadge source={c.source} />
                      {missingCount(c) > 0 && <Badge variant="warning">미확인 {missingCount(c)}항목</Badge>}
                      {!c.anonymized && <Badge variant="outline">익명화 미확인</Badge>}
                    </td>
                    <td className="p-3 text-xs text-muted-foreground">{formatDate(c.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
