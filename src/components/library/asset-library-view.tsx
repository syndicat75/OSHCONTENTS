"use client";

import * as React from "react";
import { ImageUp, Images, Loader2, Mountain, Pencil, Plus, Search, Star, Trash2 } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { AssetInputSchema, createAsset, deleteAsset, splitList, updateAsset, useLibrary, type AssetInput, type LibraryCollection } from "@/lib/data/library";
import { deleteStoredFile, uploadFile } from "@/lib/data/storage";
import { notifyError, notifySuccess } from "@/lib/notify";
import { labelOf } from "@/lib/domain/constants";
import { BACKGROUND_CATEGORIES, IMAGE_ASSET_CATEGORIES, LICENSES, type LibraryAsset } from "@/lib/domain/webtoon";
import { validateUpload } from "@/lib/validation/upload";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const CONFIG = {
  backgrounds: {
    title: "배경 라이브러리",
    description: "사업장 배경과 실제 현장 참조 사진을 등록합니다. 배경을 컷에 지정하면 사진과 설명이 이미지 생성 참조로 함께 전달됩니다.",
    categories: BACKGROUND_CATEGORIES,
    icon: Mountain,
    descHint: "이미지 생성 시 사용되는 배경 설명(예: 레미콘 배치플랜트 출하장, 믹서트럭 3대, 경사로)",
  },
  imageAssets: {
    title: "이미지 라이브러리",
    description: "현장 사진·일러스트·안전표지 등을 태그로 분류하고 출처와 이용권한을 함께 관리합니다.",
    categories: IMAGE_ASSET_CATEGORIES,
    icon: Images,
    descHint: "이미지 설명(대체텍스트로도 활용)",
  },
} as const;

export function AssetLibraryView({ collection }: { collection: LibraryCollection }) {
  const cfg = CONFIG[collection];
  const { profile, can } = useSession();
  const { data, loading, error } = useLibrary(collection, profile.orgId);
  const [q, setQ] = React.useState("");
  const [cat, setCat] = React.useState("");
  const [favOnly, setFavOnly] = React.useState(false);
  const [editing, setEditing] = React.useState<LibraryAsset | "new" | null>(null);
  const [deleting, setDeleting] = React.useState<LibraryAsset | null>(null);
  const canCreate = can("asset.manage");
  const canEdit = (a: LibraryAsset) => canCreate && (a.ownerId === profile.uid || can("project.updateAny"));

  const list = data.filter(
    (a) =>
      (!cat || a.category === cat) &&
      (!favOnly || a.favorite) &&
      (!q || [a.name, a.description, a.source, ...(a.tags ?? [])].join(" ").toLowerCase().includes(q.toLowerCase())),
  );

  return (
    <div>
      <PageHeader
        title={cfg.title}
        description={cfg.description}
        actions={
          canCreate && (
            <Button onClick={() => setEditing("new")} data-testid="new-asset">
              <Plus /> 등록
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex w-full max-w-xs items-center gap-2">
          <Search className="size-4 text-muted-foreground" />
          <Input placeholder="이름·태그·출처 검색" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <NativeSelect aria-label="분류" className="w-40" value={cat} onChange={(e) => setCat(e.target.value)} options={cfg.categories} placeholder="전체 분류" />
        <Button variant={favOnly ? "default" : "outline"} size="sm" onClick={() => setFavOnly((v) => !v)}>
          <Star /> 즐겨찾기
        </Button>
      </div>
      {error ? (
        <EmptyState icon={cfg.icon} title="목록을 불러오지 못했습니다." description={String((error as Error).message)} />
      ) : loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-56" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <EmptyState icon={cfg.icon} title={data.length ? "조건에 맞는 항목이 없습니다." : "등록된 항목이 없습니다."} description="사내 촬영 사진이나 자체 제작 이미지를 등록하세요. 출처와 이용권한을 반드시 기록하세요." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-testid="asset-list">
          {list.map((a) => (
            <Card key={a.id} className="overflow-hidden">
              <div className="relative flex aspect-video items-center justify-center bg-muted">
                {a.file?.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.file.url} alt={a.description || a.name} className="h-full w-full object-cover" />
                ) : (
                  <cfg.icon className="size-8 text-muted-foreground" />
                )}
                {canEdit(a) && (
                  <button
                    type="button"
                    className="absolute right-2 top-2 rounded-full bg-background/80 p-1.5"
                    aria-label="즐겨찾기"
                    onClick={() => updateAsset(profile, collection, a.id, { favorite: !a.favorite }).catch((e) => notifyError(e))}
                  >
                    <Star className={cn("size-4", a.favorite && "fill-warning text-warning")} />
                  </button>
                )}
              </div>
              <CardContent className="pt-3">
                <h3 className="truncate font-semibold">{a.name}</h3>
                <p className="text-xs text-muted-foreground">
                  {labelOf(cfg.categories, a.category)} · {labelOf(LICENSES, a.license)} · 사용 {a.usageCount ?? 0}회
                </p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {(a.tags ?? []).slice(0, 4).map((t) => (
                    <Badge key={t} variant="secondary">
                      #{t}
                    </Badge>
                  ))}
                </div>
                <div className="mt-3 flex gap-1">
                  <Button size="sm" variant="outline" onClick={() => setEditing(a)}>
                    <Pencil /> {canEdit(a) ? "편집" : "보기"}
                  </Button>
                  {canEdit(a) && (
                    <Button size="sm" variant="ghost" aria-label="삭제" onClick={() => setDeleting(a)}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {editing && (
        <AssetDialog
          key={editing === "new" ? "new" : editing.id}
          collection={collection}
          asset={editing === "new" ? null : editing}
          readOnly={editing !== "new" && !canEdit(editing)}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="삭제할까요?"
        description={`'${deleting?.name}'과(와) 업로드한 파일을 삭제합니다. 되돌릴 수 없습니다.`}
        destructive
        confirmLabel="삭제"
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await deleteAsset(collection, deleting.id);
            if (deleting.file?.path) await deleteStoredFile(deleting.file.path).catch(() => {});
            notifySuccess("삭제했습니다.");
          } catch (e) {
            notifyError(e, "삭제 실패");
          }
          setDeleting(null);
        }}
      />
    </div>
  );
}

function AssetDialog({ collection, asset, readOnly, onClose }: { collection: LibraryCollection; asset: LibraryAsset | null; readOnly: boolean; onClose: () => void }) {
  const cfg = CONFIG[collection];
  const { profile } = useSession();
  const [form, setForm] = React.useState<AssetInput>({
    name: asset?.name ?? "",
    category: asset?.category ?? cfg.categories[0].value,
    description: asset?.description ?? "",
    tags: asset?.tags ?? [],
    source: asset?.source ?? "",
    license: asset?.license ?? "internal",
  });
  const [tags, setTags] = React.useState((asset?.tags ?? []).join(", "));
  const [file, setFile] = React.useState<File | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const set = <K extends keyof AssetInput>(k: K, v: AssetInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const preview = React.useMemo(() => (file ? URL.createObjectURL(file) : asset?.file?.url ?? null), [file, asset]);

  const save = async () => {
    const parsed = AssetInputSchema.safeParse({ ...form, tags: splitList(tags) });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    if (file) {
      const check = validateUpload(file, "image");
      if (!check.ok) {
        setErrors({ file: check.error ?? "" });
        return;
      }
    }
    setSaving(true);
    try {
      const stored = file ? await uploadFile(`orgs/${profile.orgId}/assets/${collection}`, file, "image") : undefined;
      if (asset) {
        await updateAsset(profile, collection, asset.id, { ...parsed.data, ...(stored ? { file: stored } : {}) });
        if (stored && asset.file?.path) await deleteStoredFile(asset.file.path).catch(() => {});
      } else {
        await createAsset(profile, collection, parsed.data, stored ?? null);
      }
      notifySuccess("저장했습니다.");
      onClose();
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{asset ? (readOnly ? "상세 보기" : "편집") : `${cfg.title} 등록`}</DialogTitle>
          <DialogDescription>이미지 파일: PNG·JPG·WEBP·SVG, 10MB 이하. 이용권한이 확인되지 않은 이미지는 외부 게시용 콘텐츠에 사용하지 마세요.</DialogDescription>
        </DialogHeader>
        <fieldset disabled={readOnly || saving} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="flex aspect-video cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-dashed bg-muted">
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview} alt="미리보기" className="h-full w-full object-contain" />
              ) : (
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <ImageUp className="size-4" /> 이미지 선택
                </span>
              )}
              <input id="asset-file" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            {errors.file && <p className="mt-1 text-xs text-destructive">{errors.file}</p>}
          </div>
          <Field label="이름" htmlFor="asset-name" required error={errors.name}>
            <Input id="asset-name" value={form.name} onChange={(e) => set("name", e.target.value)} />
          </Field>
          <Field label="분류" htmlFor="asset-cat">
            <NativeSelect id="asset-cat" value={form.category} onChange={(e) => set("category", e.target.value)} options={cfg.categories} />
          </Field>
          <Field label="설명" htmlFor="asset-desc" className="sm:col-span-2" hint={cfg.descHint}>
            <Textarea id="asset-desc" rows={2} value={form.description} onChange={(e) => set("description", e.target.value)} />
          </Field>
          <Field label="태그(쉼표 구분)" htmlFor="asset-tags">
            <Input id="asset-tags" value={tags} onChange={(e) => setTags(e.target.value)} />
          </Field>
          <Field label="이용권한" htmlFor="asset-lic">
            <NativeSelect id="asset-lic" value={form.license} onChange={(e) => set("license", e.target.value)} options={LICENSES} />
          </Field>
          <Field label="출처" htmlFor="asset-src" className="sm:col-span-2" hint="촬영자·촬영일·원본 URL 등">
            <Input id="asset-src" value={form.source} onChange={(e) => set("source", e.target.value)} />
          </Field>
        </fieldset>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            닫기
          </Button>
          {!readOnly && (
            <Button onClick={save} disabled={saving} data-testid="save-asset">
              {saving && <Loader2 className="animate-spin" />} 저장
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
