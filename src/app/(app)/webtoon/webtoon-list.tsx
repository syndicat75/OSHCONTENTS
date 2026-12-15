"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { BookImage, Loader2, Plus, Search } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useBrands } from "@/lib/data/hooks";
import { createWebtoon, DEFAULT_BASICS, useEpisodes } from "@/lib/data/webtoon";
import { notifyError, notifySuccess } from "@/lib/notify";
import { WEBTOON_STEPS, WEBTOON_STYLES, type WebtoonBasics } from "@/lib/domain/webtoon";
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
import { BasicsForm, validateBasics } from "@/components/webtoon/basics-form";

export function WebtoonList() {
  const { profile, can } = useSession();
  const params = useSearchParams();
  const { data, loading, error } = useEpisodes(profile.orgId);
  const [q, setQ] = React.useState("");
  const newParam = params.get("new");
  const [open, setOpen] = React.useState(Boolean(newParam));
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (newParam) setOpen(true);
  }, [newParam]);

  const list = data.filter((e) => !q || [e.basics.title, e.basics.topic, e.basics.series].join(" ").toLowerCase().includes(q.toLowerCase()));

  return (
    <div>
      <PageHeader
        title="AI 웹툰 제작소"
        description="기본정보 → 자료 → 캐릭터 → 스토리 → 콘티 → 이미지 → 편집 → 출력 순서로 안전보건 웹툰을 제작합니다. 모든 AI 결과는 제안이며, 사용 전 사실관계와 법령을 검토해야 합니다."
        actions={
          can("project.create") && (
            <Button onClick={() => setOpen(true)} data-testid="new-webtoon">
              <Plus /> 새 웹툰
            </Button>
          )
        }
      />
      <div className="mb-4 flex max-w-sm items-center gap-2">
        <Search className="size-4 text-muted-foreground" />
        <Input placeholder="제목·주제·시리즈 검색" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error ? (
        <EmptyState icon={BookImage} title="웹툰 목록을 불러오지 못했습니다." description={String((error as Error).message)} />
      ) : loading ? (
        <Skeleton className="h-48" />
      ) : list.length === 0 ? (
        <EmptyState icon={BookImage} title={data.length ? "검색 결과가 없습니다." : "제작 중인 웹툰이 없습니다."} description="[새 웹툰]으로 첫 안전보건 웹툰을 만들어 보세요." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="webtoon-list">
          {list.map((e) => {
            const stepIdx = WEBTOON_STEPS.findIndex((s) => s.key === e.step);
            return (
              <Link key={e.id} href={`/webtoon/${e.id}`} className="group">
                <Card className="h-full transition-shadow group-hover:shadow-md">
                  <CardContent className="pt-5">
                    <div className="flex items-center gap-2">
                      <BookImage className="size-4 text-primary" />
                      <h3 className="truncate font-semibold">{e.basics.title || "제목 없음"}</h3>
                    </div>
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{e.basics.topic}</p>
                    <div className="mt-3 flex flex-wrap gap-1">
                      <Badge>
                        STEP {stepIdx + 1}. {WEBTOON_STEPS[stepIdx]?.label}
                      </Badge>
                      <Badge variant="secondary">{labelOf(WEBTOON_STYLES, e.basics.style)}</Badge>
                      <Badge variant="outline">{e.basics.panelCount}컷</Badge>
                    </div>
                    <p className="mt-3 text-xs text-muted-foreground">
                      {e.ownerName} · 수정 {formatDate(e.updatedAt, true)}
                    </p>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
      {open && <NewWebtoonDialog onClose={() => setOpen(false)} />}
    </div>
  );
}

function NewWebtoonDialog({ onClose }: { onClose: () => void }) {
  const { profile } = useSession();
  const router = useRouter();
  const { data: brands } = useBrands(profile.orgId);
  const [basics, setBasics] = React.useState<WebtoonBasics>(DEFAULT_BASICS);
  const [touchedBrand, setTouchedBrand] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const defaultBrand = brands.find((b) => b.isDefault)?.id ?? null;
  const value = touchedBrand ? basics : { ...basics, brandId: basics.brandId ?? defaultBrand };

  const submit = async () => {
    const e = validateBasics(value);
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      const id = await createWebtoon(profile, value);
      notifySuccess("웹툰 프로젝트를 만들었습니다.", "콘텐츠 제작 이력에도 함께 등록되었습니다.");
      router.push(`/webtoon/${id}`);
    } catch (err) {
      notifyError(err, "생성 실패");
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>새 웹툰 — STEP 1 기본정보</DialogTitle>
          <DialogDescription>나중에 언제든 수정할 수 있습니다.</DialogDescription>
        </DialogHeader>
        <BasicsForm
          value={value}
          onChange={(v) => {
            if (v.brandId !== value.brandId) setTouchedBrand(true);
            setBasics(v);
          }}
          brands={brands}
          errors={errors}
          disabled={saving}
        />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            취소
          </Button>
          <Button onClick={submit} disabled={saving} data-testid="create-webtoon">
            {saving && <Loader2 className="animate-spin" />} 만들기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
