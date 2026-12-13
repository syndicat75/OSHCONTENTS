"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { History, Plus, Scale, Search } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useDocument, useLegalRefs } from "@/lib/data/knowledge";
import { INDUSTRIES, labelOf } from "@/lib/domain/constants";
import { LAW_TYPES, OBLIGATIONS, VERIFICATION_STATUSES, type CollectedItem } from "@/lib/domain/safety";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { VerificationBadge } from "@/components/knowledge/shared";
import { LawApiSearch } from "./law-api-search";
import { LawFormDialog } from "./law-form";

export function LawList() {
  const { profile, can } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const { data, loading } = useLegalRefs(profile.orgId);
  const itemId = params.get("item");
  const item = useDocument<CollectedItem>("collectedItems", itemId);
  const [q, setQ] = React.useState("");
  const [obligation, setObligation] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [industry, setIndustry] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const canEdit = can("knowledge.edit");

  const wantNew = params.get("new") === "1";
  React.useEffect(() => {
    // ?new=1(정보수집센터에서 '법령으로 등록') 링크로 들어오면 등록 창 열기
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (wantNew && canEdit && (!itemId || !item.loading)) setOpen(true);
  }, [wantNew, canEdit, itemId, item.loading]);

  const items = data
    .filter(
      (l) =>
        (!q || `${l.lawName} ${l.article} ${l.articleTitle} ${l.text} ${(l.keywords ?? []).join(" ")}`.includes(q)) &&
        (!obligation || l.obligation === obligation) &&
        (!status || l.source?.status === status) &&
        (!industry || (l.industries ?? []).includes(industry)),
    )
    .sort((a, b) => `${a.lawName}${a.article}`.localeCompare(`${b.lawName}${b.article}`, "ko", { numeric: true }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="안전보건 법령 데이터베이스"
        description="법령 원문·시행일·개정 이력·검증 상태를 관리합니다. AI가 콘텐츠에 법령을 언급하면 이 목록과 대조해 검증 여부를 표시합니다."
        actions={
          canEdit ? (
            <Button onClick={() => setOpen(true)} data-testid="new-law">
              <Plus /> 법령 직접 등록
            </Button>
          ) : null
        }
      />
      <LawApiSearch canImport={canEdit} />
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="법령명·조문·내용·키워드 검색" value={q} onChange={(e) => setQ(e.target.value)} aria-label="법령 검색" />
        </div>
        <NativeSelect className="w-36" value={obligation} onChange={(e) => setObligation(e.target.value)} options={OBLIGATIONS} placeholder="의무·권고 전체" aria-label="의무·권고 필터" />
        <NativeSelect className="w-36" value={status} onChange={(e) => setStatus(e.target.value)} options={VERIFICATION_STATUSES} placeholder="검증 상태 전체" aria-label="검증 상태 필터" />
        <NativeSelect className="w-36" value={industry} onChange={(e) => setIndustry(e.target.value)} options={INDUSTRIES} placeholder="전체 업종" aria-label="업종 필터" />
      </div>
      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : !items.length ? (
        <EmptyState icon={Scale} title={data.length ? "조건에 맞는 법령이 없습니다." : "등록된 법령이 없습니다."} description="국가법령정보센터에서 가져오거나 원문을 직접 등록하세요." />
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm" data-testid="law-list">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-3">법령·조문</th>
                  <th className="p-3">구분</th>
                  <th className="p-3">시행일</th>
                  <th className="p-3">업종</th>
                  <th className="p-3">상태</th>
                </tr>
              </thead>
              <tbody>
                {items.map((l) => (
                  <tr key={l.id} className="border-t hover:bg-accent/40" data-testid="law-row">
                    <td className="p-3">
                      <Link href={`/laws/${l.id}`} className="font-medium hover:underline">
                        {l.lawName} {l.article}
                      </Link>
                      {l.articleTitle && <span className="text-muted-foreground"> ({l.articleTitle})</span>}
                      <p className="line-clamp-1 text-xs text-muted-foreground">{l.summary || l.text.slice(0, 120)}</p>
                    </td>
                    <td className="p-3 text-xs">
                      {labelOf(LAW_TYPES, l.lawType)}
                      <br />
                      <Badge variant={l.obligation === "mandatory" ? "default" : "secondary"}>{labelOf(OBLIGATIONS, l.obligation)}</Badge>
                    </td>
                    <td className="p-3 text-xs">{l.source?.effectiveAt || "-"}</td>
                    <td className="p-3 text-xs">{(l.industries ?? []).map((i) => labelOf(INDUSTRIES, i)).join(", ") || "-"}</td>
                    <td className="space-x-1 p-3">
                      <VerificationBadge source={l.source} />
                      {l.api && <Badge variant="outline">공식 API</Badge>}
                      {(l.revisions?.length ?? 0) > 0 && (
                        <Badge variant="secondary">
                          <History className="size-3" /> 개정 {l.revisions.length}
                        </Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
      {open && <LawFormDialog open={open} onOpenChange={setOpen} fromItem={item.data} onSaved={(id) => router.push(`/laws/${id}`)} />}
    </div>
  );
}
