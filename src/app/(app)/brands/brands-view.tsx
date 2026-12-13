"use client";

import * as React from "react";
import { ImageUp, Loader2, Palette, Plus, Star, Trash2, Pencil } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useBrands } from "@/lib/data/hooks";
import { BrandInputSchema, EMPTY_BRAND, createBrand, deleteBrand, setDefaultBrand, updateBrand, type BrandInput } from "@/lib/data/brands";
import { deleteStoredFile, uploadFile } from "@/lib/data/storage";
import type { BrandProfile } from "@/lib/domain/types";
import { notifyError, notifySuccess } from "@/lib/notify";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function BrandsView() {
  const { profile, can } = useSession();
  const { data, loading, error } = useBrands(profile.orgId);
  const manage = can("brand.manage");
  const [editing, setEditing] = React.useState<BrandProfile | "new" | null>(null);
  const [deleting, setDeleting] = React.useState<BrandProfile | null>(null);

  return (
    <div>
      <PageHeader
        title="브랜드 관리"
        description="회사 로고·색상·폰트·문구를 등록하고 프로젝트마다 선택합니다. 로고는 업로드한 원본 이미지를 그대로 사용하며 AI로 다시 그리거나 변형하지 않습니다."
        actions={
          manage && (
            <Button onClick={() => setEditing("new")} data-testid="new-brand">
              <Plus /> 브랜드 등록
            </Button>
          )
        }
      />
      {!manage && <p className="mb-4 text-sm text-muted-foreground">브랜드 등록·수정은 콘텐츠 관리자 이상 권한이 필요합니다.</p>}

      {error ? (
        <EmptyState icon={Palette} title="브랜드를 불러오지 못했습니다." description={String((error as Error).message)} />
      ) : loading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-48" />
          ))}
        </div>
      ) : data.length === 0 ? (
        <EmptyState icon={Palette} title="등록된 브랜드가 없습니다." description="회사 로고와 브랜드 색상을 등록하면 웹툰·포스터·교육자료에 자동 적용할 수 있습니다." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="brand-list">
          {data.map((b) => (
            <Card key={b.id} className="overflow-hidden">
              <div className="flex h-28 items-center justify-center" style={{ background: `linear-gradient(135deg, ${b.primaryColor}, ${b.secondaryColor})` }}>
                {b.logo?.url ? (
                  // 원본 로고 이미지 그대로 표시
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={b.logo.url} alt={`${b.companyName} 로고`} className="max-h-20 max-w-[70%] rounded bg-white/95 object-contain p-2" />
                ) : (
                  <span className="rounded bg-white/90 px-3 py-1 text-sm font-semibold text-slate-700">로고 미등록</span>
                )}
              </div>
              <CardContent className="pt-4">
                <div className="flex items-center gap-2">
                  <h3 className="truncate font-semibold">{b.companyName}</h3>
                  {b.isDefault && (
                    <Badge variant="warning">
                      <Star className="size-3" /> 기본
                    </Badge>
                  )}
                </div>
                <p className="mt-1 line-clamp-1 text-sm text-muted-foreground">{b.slogan || "슬로건 없음"}</p>
                <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="size-4 rounded border" style={{ background: b.primaryColor }} /> {b.primaryColor}
                  <span className="ml-2 size-4 rounded border" style={{ background: b.secondaryColor }} /> {b.secondaryColor}
                  <span className="ml-auto">{b.defaultFont}</span>
                </div>
                {manage && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => setEditing(b)}>
                      <Pencil /> 수정
                    </Button>
                    {!b.isDefault && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          try {
                            await setDefaultBrand(profile, b.id, data);
                            notifySuccess(`'${b.companyName}'을(를) 기본 브랜드로 지정했습니다.`);
                          } catch (e) {
                            notifyError(e);
                          }
                        }}
                      >
                        <Star /> 기본 지정
                      </Button>
                    )}
                    {can("project.deletePermanent") && (
                      <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDeleting(b)}>
                        <Trash2 /> 삭제
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {editing && <BrandDialog brand={editing === "new" ? null : editing} all={data} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="브랜드를 삭제할까요?"
        description={`'${deleting?.companyName}' 브랜드와 업로드된 로고 파일이 삭제됩니다. 이 브랜드를 사용하는 프로젝트는 브랜드 미지정 상태가 됩니다.`}
        confirmLabel="삭제"
        destructive
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await deleteBrand(deleting.id);
            if (deleting.logo?.path) await deleteStoredFile(deleting.logo.path).catch(() => undefined);
            notifySuccess("브랜드를 삭제했습니다.");
          } catch (e) {
            notifyError(e);
          }
        }}
      />
    </div>
  );
}

function BrandDialog({ brand, all, onClose }: { brand: BrandProfile | null; all: BrandProfile[]; onClose: () => void }) {
  const { profile } = useSession();
  const [value, setValue] = React.useState<BrandInput>(() =>
    brand
      ? {
          companyName: brand.companyName,
          primaryColor: brand.primaryColor,
          secondaryColor: brand.secondaryColor,
          defaultFont: brand.defaultFont,
          slogan: brand.slogan,
          footerText: brand.footerText,
          copyright: brand.copyright,
          homepageUrl: brand.homepageUrl,
        }
      : EMPTY_BRAND,
  );
  const [makeDefault, setMakeDefault] = React.useState(brand ? brand.isDefault : all.length === 0);
  const [logoFile, setLogoFile] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const set = (k: keyof BrandInput, v: string) => setValue((s) => ({ ...s, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = BrandInputSchema.safeParse(value);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      let id = brand?.id;
      if (brand) {
        await updateBrand(profile, brand.id, parsed.data);
        if (makeDefault && !brand.isDefault) await setDefaultBrand(profile, brand.id, all);
      } else {
        id = await createBrand(profile, parsed.data, makeDefault);
      }
      if (logoFile && id) {
        const stored = await uploadFile(`orgs/${profile.orgId}/brands/${id}`, logoFile, "image");
        await updateBrand(profile, id, { logo: stored });
        if (brand?.logo?.path) await deleteStoredFile(brand.logo.path).catch(() => undefined);
      }
      notifySuccess(brand ? "브랜드를 수정했습니다." : "브랜드를 등록했습니다.");
      onClose();
    } catch (err) {
      notifyError(err, "브랜드 저장 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{brand ? "브랜드 수정" : "브랜드 등록"}</DialogTitle>
            <DialogDescription>로고는 PNG·JPG·WEBP·SVG, 최대 10MB. 원본 파일이 편집 레이어에 그대로 삽입됩니다.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="회사명" htmlFor="b-name" required error={errors.companyName}>
              <Input id="b-name" value={value.companyName} onChange={(e) => set("companyName", e.target.value)} maxLength={100} />
            </Field>
            <Field label="회사 로고" htmlFor="b-logo" hint={logoFile ? logoFile.name : brand?.logo ? `현재: ${brand.logo.name}` : "선택 안 함"}>
              <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 text-sm text-muted-foreground hover:bg-accent">
                <ImageUp className="size-4" /> 파일 선택
                <input
                  id="b-logo"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  className="sr-only"
                  onChange={(e) => setLogoFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </Field>
            <Field label="브랜드 기본 색상" htmlFor="b-primary" error={errors.primaryColor}>
              <div className="flex gap-2">
                <input type="color" aria-label="기본 색상 선택" value={value.primaryColor} onChange={(e) => set("primaryColor", e.target.value.toUpperCase())} className="h-9 w-12 cursor-pointer rounded border" />
                <Input id="b-primary" value={value.primaryColor} onChange={(e) => set("primaryColor", e.target.value)} maxLength={7} />
              </div>
            </Field>
            <Field label="브랜드 보조 색상" htmlFor="b-secondary" error={errors.secondaryColor}>
              <div className="flex gap-2">
                <input type="color" aria-label="보조 색상 선택" value={value.secondaryColor} onChange={(e) => set("secondaryColor", e.target.value.toUpperCase())} className="h-9 w-12 cursor-pointer rounded border" />
                <Input id="b-secondary" value={value.secondaryColor} onChange={(e) => set("secondaryColor", e.target.value)} maxLength={7} />
              </div>
            </Field>
            <Field label="기본 폰트" htmlFor="b-font">
              <Input id="b-font" value={value.defaultFont} onChange={(e) => set("defaultFont", e.target.value)} maxLength={60} />
            </Field>
            <Field label="회사 홈페이지" htmlFor="b-home" error={errors.homepageUrl}>
              <Input id="b-home" type="url" value={value.homepageUrl} onChange={(e) => set("homepageUrl", e.target.value)} placeholder="https://" />
            </Field>
            <Field label="기본 슬로건" htmlFor="b-slogan" className="sm:col-span-2">
              <Input id="b-slogan" value={value.slogan} onChange={(e) => set("slogan", e.target.value)} maxLength={200} />
            </Field>
            <Field label="기본 하단 문구" htmlFor="b-footer" className="sm:col-span-2">
              <Input id="b-footer" value={value.footerText} onChange={(e) => set("footerText", e.target.value)} maxLength={300} />
            </Field>
            <Field label="저작권 표시" htmlFor="b-copy" className="sm:col-span-2">
              <Input id="b-copy" value={value.copyright} onChange={(e) => set("copyright", e.target.value)} maxLength={200} placeholder="© 2026 회사명. All rights reserved." />
            </Field>
            <div className="flex items-center gap-2 sm:col-span-2">
              <Switch id="b-default" checked={makeDefault} onCheckedChange={setMakeDefault} disabled={brand?.isDefault} />
              <label htmlFor="b-default" className="text-sm">기본 브랜드로 지정 (새 프로젝트에 자동 선택)</label>
            </div>
            <p className="text-xs text-muted-foreground sm:col-span-2">회사 공식 캐릭터와 기본 템플릿 연결은 캐릭터 라이브러리(2단계)·디자인 템플릿(3단계) 구현 후 선택할 수 있습니다.</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              취소
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              저장
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
