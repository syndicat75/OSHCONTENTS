"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, Plus, Search, Shuffle } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { createTopic, EMPTY_TOPIC, useTopics } from "@/lib/data/topics";
import { notifyError, notifySuccess } from "@/lib/notify";
import { OSMU_OUTPUTS, type TopicFields } from "@/lib/domain/content";
import { labelOf, ACCIDENT_TYPES, INDUSTRIES } from "@/lib/domain/constants";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { TopicFieldsForm, usePiiGate, validateTopic } from "./topic-form";

export function TopicList() {
  const { profile, can } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const { data, loading } = useTopics(profile.orgId);
  const [q, setQ] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState<TopicFields>(EMPTY_TOPIC);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const pii = usePiiGate();
  const canCreate = can("project.create");

  const wantNew = params.get("new") === "1";
  React.useEffect(() => {
    // ?new=1 링크로 들어오면 등록 창 열기(화면이 유지되는 동안 재방문 시에도 동작)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (wantNew && canCreate) setOpen(true);
  }, [wantNew, canCreate]);

  const items = data.filter((t) => !q || `${t.title} ${t.topic} ${t.workType}`.includes(q));

  const submit = async () => {
    const e = validateTopic(v);
    setErrors(e);
    if (Object.keys(e).length) return;
    const checked = await pii.check(v);
    if (!checked) return;
    setSaving(true);
    try {
      const id = await createTopic(profile, checked);
      notifySuccess("원소스 주제를 등록했습니다.", "이 주제로 웹툰·포스터·카드뉴스·게시자료를 만들 수 있습니다.");
      setOpen(false);
      setV(EMPTY_TOPIC);
      router.push(`/osmu/${id}`);
    } catch (err) {
      notifyError(err, "등록 실패");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="원소스 멀티유즈"
        description="주제·재해사례 하나를 등록하고 웹툰·포스터·카드뉴스·홈페이지 게시자료로 활용합니다. 원본을 고치면 연결된 결과물에 '변경 확인 필요'가 표시되며, 결과물은 자동으로 바뀌지 않습니다."
        actions={
          canCreate ? (
            <Button onClick={() => setOpen(true)} data-testid="new-topic">
              <Plus /> 원소스 등록
            </Button>
          ) : null
        }
      />
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">원소스 하나로 만들 수 있는 결과물</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {OSMU_OUTPUTS.map((o) => (
            <Badge key={o.key} variant={o.stage <= 3 ? "secondary" : "outline"}>
              {o.label}
              {o.stage > 3 ? ` · ${o.stage}단계 예정` : ""}
            </Badge>
          ))}
        </CardContent>
      </Card>
      <div className="relative max-w-sm">
        <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
        <Input aria-label="원소스 검색" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="제목·주제 검색" />
      </div>
      {loading ? (
        <Skeleton className="h-40 w-full" />
      ) : items.length === 0 ? (
        <EmptyState icon={Shuffle} title="등록된 원소스가 없습니다." description="[원소스 등록]으로 주제나 재해사례를 등록하세요. 4단계에서 산업재해 사례 DB와 연결됩니다." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="topic-list">
          {items.map((t) => (
            <Link key={t.id} href={`/osmu/${t.id}`} className="block">
              <Card className="h-full transition hover:border-primary/60">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center justify-between gap-2 text-base">
                    <span className="truncate">{t.title}</span>
                    <Badge variant="outline">v{t.version}</Badge>
                  </CardTitle>
                  <CardDescription className="line-clamp-2">{t.topic}</CardDescription>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  {[t.industry && labelOf(INDUSTRIES, t.industry), t.accidentType && labelOf(ACCIDENT_TYPES, t.accidentType), t.ownerName, formatDate(t.updatedAt)].filter(Boolean).join(" · ")}
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>원소스 등록</DialogTitle>
            <DialogDescription>사내자료·사고경위서는 개인정보를 지운 뒤 요약해 넣으세요. 저장 전에 개인정보 패턴을 자동 점검합니다.</DialogDescription>
          </DialogHeader>
          <TopicFieldsForm value={v} onChange={setV} errors={errors} disabled={saving} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              취소
            </Button>
            <Button onClick={submit} disabled={saving} data-testid="create-topic">
              {saving && <Loader2 className="animate-spin" />} 등록
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {pii.dialog}
    </div>
  );
}
