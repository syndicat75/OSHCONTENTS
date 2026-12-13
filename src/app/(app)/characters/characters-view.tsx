"use client";

import * as React from "react";
import { BadgeCheck, ImageUp, Loader2, Pencil, Plus, Search, Sparkles, Trash2, Users } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { CharacterInputSchema, EMPTY_CHARACTER, createCharacter, splitList, trashCharacter, updateCharacter, useCharacters, type CharacterInput } from "@/lib/data/library";
import { uploadFile } from "@/lib/data/storage";
import { apiFetch } from "@/lib/api-client";
import { notifyError, notifySuccess } from "@/lib/notify";
import { labelOf } from "@/lib/domain/constants";
import { CHARACTER_TYPES, CHARACTER_VIEWS, WEBTOON_STYLES, type Character, type CharacterView } from "@/lib/domain/webtoon";
import { useCostConfirm } from "@/components/ai/cost-confirm";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

function thumb(c: Character) {
  return c.images?.front ?? c.images?.full ?? c.images?.side ?? c.images?.expression ?? null;
}

export function CharactersView() {
  const { profile, can } = useSession();
  const { data, loading, error } = useCharacters(profile.orgId);
  const [q, setQ] = React.useState("");
  const [editing, setEditing] = React.useState<Character | "new" | null>(null);
  const [deleting, setDeleting] = React.useState<Character | null>(null);
  const canCreate = can("asset.manage");
  const isManager = can("project.updateAny");

  const list = data.filter((c) => !q || [c.name, c.role, c.personality, ...(c.tags ?? [])].join(" ").toLowerCase().includes(q.toLowerCase()));
  const canEdit = (c: Character) => isManager || (c.ownerId === profile.uid && !c.isOfficial && canCreate);
  const live = editing && editing !== "new" ? (data.find((c) => c.id === editing.id) ?? editing) : editing;

  return (
    <div>
      <PageHeader
        title="캐릭터 라이브러리"
        description="웹툰·포스터에 반복 등장하는 캐릭터의 설정과 참조 이미지를 관리합니다. 참조 이미지와 고정 외형 설명은 컷 이미지 생성 시 자동으로 함께 전달되어 일관성을 높입니다."
        actions={
          canCreate && (
            <Button onClick={() => setEditing("new")} data-testid="new-character">
              <Plus /> 캐릭터 등록
            </Button>
          )
        }
      />
      <div className="mb-4 flex max-w-sm items-center gap-2">
        <Search className="size-4 text-muted-foreground" />
        <Input placeholder="이름·역할·태그 검색" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error ? (
        <EmptyState icon={Users} title="캐릭터를 불러오지 못했습니다." description={String((error as Error).message)} />
      ) : loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-64" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <EmptyState icon={Users} title={data.length ? "검색 결과가 없습니다." : "등록된 캐릭터가 없습니다."} description="현장 근로자·관리감독자·안전관리자 등 반복 등장하는 캐릭터를 등록해 보세요." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-testid="character-list">
          {list.map((c) => {
            const t = thumb(c);
            return (
              <Card key={c.id} className="overflow-hidden">
                <div className="flex aspect-[4/3] items-center justify-center bg-muted">
                  {t ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={t.url} alt={`${c.name} 참조 이미지`} className="h-full w-full object-contain" />
                  ) : (
                    <Users className="size-10 text-muted-foreground" />
                  )}
                </div>
                <CardContent className="pt-4">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate font-semibold">{c.name}</h3>
                    {c.isOfficial && (
                      <Badge variant="success">
                        <BadgeCheck className="size-3" /> 공식
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {labelOf(CHARACTER_TYPES, c.type)}
                    {c.role && ` · ${c.role}`}
                  </p>
                  <p className="mt-2 line-clamp-2 text-sm">{c.personality || c.appearance || "설정 없음"}</p>
                  <div className="mt-3 flex gap-1">
                    <Button size="sm" variant="outline" onClick={() => setEditing(c)}>
                      <Pencil /> {canEdit(c) ? "편집" : "보기"}
                    </Button>
                    {isManager && (
                      <Button size="sm" variant="ghost" onClick={() => setDeleting(c)} aria-label="삭제">
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
      {live && (
        <CharacterDialog
          key={live === "new" ? "new" : live.id}
          character={live === "new" ? null : live}
          readOnly={live !== "new" && !canEdit(live)}
          isManager={isManager}
          onClose={() => setEditing(null)}
          onCreated={(id) => setEditing({ ...(EMPTY_CHARACTER as unknown as Character), id, images: {} })}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="캐릭터를 삭제할까요?"
        description={`'${deleting?.name}' 캐릭터를 목록에서 삭제합니다. 이미 제작된 웹툰 이미지는 유지됩니다.`}
        destructive
        confirmLabel="삭제"
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await trashCharacter(profile, deleting.id);
            notifySuccess("캐릭터를 삭제했습니다.");
          } catch (e) {
            notifyError(e, "삭제 실패");
          }
          setDeleting(null);
        }}
      />
    </div>
  );
}

function toInput(c: Character | null): CharacterInput {
  if (!c) return { ...EMPTY_CHARACTER };
  return {
    name: c.name ?? "",
    type: c.type ?? "worker",
    role: c.role ?? "",
    age: c.age ?? "",
    personality: c.personality ?? "",
    speech: c.speech ?? "",
    appearance: c.appearance ?? "",
    outfit: c.outfit ?? "",
    ppe: c.ppe ?? "",
    referencePrompt: c.referencePrompt ?? "",
    tags: c.tags ?? [],
    isOfficial: Boolean(c.isOfficial),
  };
}

function CharacterDialog({
  character,
  readOnly,
  isManager,
  onClose,
  onCreated,
}: {
  character: Character | null;
  readOnly: boolean;
  isManager: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { profile, can } = useSession();
  const [form, setForm] = React.useState<CharacterInput>(() => toInput(character));
  const [tags, setTags] = React.useState((character?.tags ?? []).join(", "));
  const [saving, setSaving] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const set = <K extends keyof CharacterInput>(k: K, v: CharacterInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    const parsed = CharacterInputSchema.safeParse({ ...form, tags: splitList(tags) });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setSaving(true);
    try {
      if (character?.id) {
        await updateCharacter(profile, character.id, parsed.data);
        notifySuccess("캐릭터를 저장했습니다.");
        onClose();
      } else {
        const id = await createCharacter(profile, parsed.data);
        notifySuccess("캐릭터를 등록했습니다.", "이제 참조 이미지를 업로드하거나 AI로 생성할 수 있습니다.");
        onCreated(id);
      }
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{character?.id ? (readOnly ? "캐릭터 보기" : "캐릭터 편집") : "캐릭터 등록"}</DialogTitle>
          <DialogDescription>
            {readOnly ? "이 캐릭터는 작성자 또는 관리자만 수정할 수 있습니다(공식 캐릭터는 관리자만)." : "외형·복장·보호구는 이미지 생성 프롬프트에 자동으로 포함됩니다."}
          </DialogDescription>
        </DialogHeader>
        <fieldset disabled={readOnly || saving} className="grid gap-3 sm:grid-cols-2">
          <Field label="이름" htmlFor="ch-name" required error={errors.name}>
            <Input id="ch-name" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="예: 김안전 반장" />
          </Field>
          <Field label="유형" htmlFor="ch-type">
            <NativeSelect id="ch-type" value={form.type} onChange={(e) => set("type", e.target.value)} options={CHARACTER_TYPES} />
          </Field>
          <Field label="역할·직책" htmlFor="ch-role">
            <Input id="ch-role" value={form.role} onChange={(e) => set("role", e.target.value)} placeholder="예: 출하 담당 반장" />
          </Field>
          <Field label="나이대" htmlFor="ch-age">
            <Input id="ch-age" value={form.age} onChange={(e) => set("age", e.target.value)} placeholder="예: 40대" />
          </Field>
          <Field label="성격" htmlFor="ch-pers">
            <Textarea id="ch-pers" rows={2} value={form.personality} onChange={(e) => set("personality", e.target.value)} />
          </Field>
          <Field label="말투" htmlFor="ch-speech">
            <Textarea id="ch-speech" rows={2} value={form.speech} onChange={(e) => set("speech", e.target.value)} placeholder="예: 짧고 단호한 반말, 경상도 억양" />
          </Field>
          <Field label="외형" htmlFor="ch-app">
            <Textarea id="ch-app" rows={2} value={form.appearance} onChange={(e) => set("appearance", e.target.value)} placeholder="예: 짧은 검은 머리, 각진 얼굴, 콧수염" />
          </Field>
          <Field label="복장" htmlFor="ch-outfit">
            <Textarea id="ch-outfit" rows={2} value={form.outfit} onChange={(e) => set("outfit", e.target.value)} placeholder="예: 남색 작업복, 반사띠 조끼" />
          </Field>
          <Field label="착용 보호구" htmlFor="ch-ppe">
            <Input id="ch-ppe" value={form.ppe} onChange={(e) => set("ppe", e.target.value)} />
          </Field>
          <Field label="태그(쉼표 구분)" htmlFor="ch-tags">
            <Input id="ch-tags" value={tags} onChange={(e) => setTags(e.target.value)} />
          </Field>
          <Field
            label="고정 외형 설명(이미지 생성용)"
            htmlFor="ch-ref"
            className="sm:col-span-2"
            hint="모든 컷에 그대로 주입됩니다. 영문으로 구체적으로 적으면 일관성이 좋아집니다. 비워 두면 '외형' 값을 사용합니다."
          >
            <Textarea id="ch-ref" rows={3} value={form.referencePrompt} onChange={(e) => set("referencePrompt", e.target.value)} placeholder="Korean man in his 40s, short black hair, square jaw, navy work uniform, white hard hat with company stripe" />
          </Field>
          {isManager && (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Switch checked={form.isOfficial} onCheckedChange={(v) => set("isOfficial", v)} /> 회사 공식 캐릭터로 지정(관리자만 수정 가능)
            </label>
          )}
        </fieldset>

        {character?.id && <ReferenceImages character={character} readOnly={readOnly || !can("ai.generate")} />}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            닫기
          </Button>
          {!readOnly && (
            <Button onClick={save} disabled={saving} data-testid="save-character">
              {saving && <Loader2 className="animate-spin" />} {character?.id ? "저장" : "등록"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReferenceImages({ character, readOnly }: { character: Character; readOnly: boolean }) {
  const { profile } = useSession();
  const { confirmCost, costDialog } = useCostConfirm();
  const [busy, setBusy] = React.useState<CharacterView | null>(null);
  const [style, setStyle] = React.useState<string>(WEBTOON_STYLES[0].value);
  const [quality, setQuality] = React.useState<"low" | "medium" | "high">("medium");

  const upload = async (view: CharacterView, file: File) => {
    setBusy(view);
    try {
      const stored = await uploadFile(`orgs/${profile.orgId}/assets/characters/${character.id}`, file, "image");
      await updateCharacter(profile, character.id, { [`images.${view}`]: stored });
      notifySuccess("참조 이미지를 등록했습니다.");
    } catch (e) {
      notifyError(e, "업로드 실패");
    } finally {
      setBusy(null);
    }
  };

  const generate = async (view: CharacterView) => {
    const size = view === "full" || view === "side" || view === "back" ? "1024x1536" : "1024x1024";
    const est = await confirmCost(`'${character.name}' ${labelOf(CHARACTER_VIEWS, view)} 이미지 생성`, { kind: "image", count: 1, quality, size });
    if (!est) return;
    setBusy(view);
    try {
      const r = await apiFetch<{ cached: boolean }>(`/api/characters/${character.id}/image`, {
        method: "POST",
        json: { view, style, quality, confirmedEstimateUsd: est.unitUsd },
      });
      notifySuccess(r.cached ? "최근 생성 결과를 다시 사용했습니다(추가 비용 없음)." : "참조 이미지를 생성했습니다.", "AI 생성 이미지는 사용 전 검토하세요.");
    } catch (e) {
      notifyError(e, "이미지 생성 실패");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-lg border p-3">
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div>
          <p className="text-sm font-medium">참조 이미지</p>
          <p className="text-xs text-muted-foreground">정면 이미지가 있으면 다른 시점 생성 시 참조로 사용해 같은 외형을 유지합니다.</p>
        </div>
        {!readOnly && (
          <div className="ml-auto flex gap-2">
            <NativeSelect aria-label="그림체" value={style} onChange={(e) => setStyle(e.target.value)} options={WEBTOON_STYLES} className="w-44" />
            <NativeSelect
              aria-label="품질"
              value={quality}
              onChange={(e) => setQuality(e.target.value as typeof quality)}
              options={[
                { value: "low", label: "품질: 낮음" },
                { value: "medium", label: "품질: 보통" },
                { value: "high", label: "품질: 높음" },
              ]}
              className="w-32"
            />
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {CHARACTER_VIEWS.map((v) => {
          const img = character.images?.[v.value];
          return (
            <div key={v.value} className="flex flex-col gap-1.5">
              <div className="flex aspect-square items-center justify-center overflow-hidden rounded-md border bg-muted">
                {busy === v.value ? (
                  <Loader2 className="size-5 animate-spin text-muted-foreground" />
                ) : img ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={img.url} alt={`${character.name} ${v.label}`} className="h-full w-full object-contain" />
                ) : (
                  <span className="text-xs text-muted-foreground">{v.label} 없음</span>
                )}
              </div>
              <span className="text-center text-xs font-medium">{v.label}</span>
              {!readOnly && (
                <div className="flex gap-1">
                  <label className="flex h-7 flex-1 cursor-pointer items-center justify-center rounded-md border text-xs hover:bg-accent" title="업로드">
                    <ImageUp className="size-3.5" />
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      data-testid={`char-upload-${v.value}`}
                      disabled={Boolean(busy)}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) void upload(v.value, f);
                      }}
                    />
                  </label>
                  <Button size="sm" variant="outline" className="h-7 flex-1" disabled={Boolean(busy)} onClick={() => generate(v.value)} title="AI 생성" data-testid={`char-gen-${v.value}`}>
                    <Sparkles className="size-3.5" />
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {costDialog}
    </div>
  );
}
