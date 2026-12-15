"use client";

import * as React from "react";
import Link from "next/link";
import { BadgeCheck, Check, Loader2, Mountain, Users } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { updateEpisode } from "@/lib/data/webtoon";
import { notifyError, notifySuccess } from "@/lib/notify";
import { labelOf } from "@/lib/domain/constants";
import { BACKGROUND_CATEGORIES, CHARACTER_TYPES } from "@/lib/domain/webtoon";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { useStudio } from "./context";

/** STEP 3 캐릭터·배경 선택 (스토리 생성과 컷 이미지 참조에 사용) */
export function StepCharacters() {
  const { ep, characters, backgrounds, canEdit, goto } = useStudio();
  const { profile } = useSession();
  const [chars, setChars] = React.useState<string[]>(ep.characterIds ?? []);
  const [bgs, setBgs] = React.useState<string[]>(ep.backgroundIds ?? []);
  const [saving, setSaving] = React.useState(false);
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const save = async (next: boolean) => {
    setSaving(true);
    try {
      await updateEpisode(profile, ep.id, { characterIds: chars, backgroundIds: bgs });
      notifySuccess("등장 캐릭터·배경을 저장했습니다.");
      if (next) goto("story");
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>STEP 3. 등장 캐릭터</CardTitle>
          <CardDescription>
            선택한 캐릭터의 설정은 스토리 생성에, 참조 이미지·고정 외형 설명은 컷 이미지 생성에 사용됩니다.{" "}
            <Link href="/characters" className="text-primary underline">
              캐릭터 라이브러리
            </Link>
            에서 새 캐릭터를 등록할 수 있습니다.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {characters.length === 0 ? (
            <EmptyState icon={Users} title="등록된 캐릭터가 없습니다." description="캐릭터 없이도 진행할 수 있지만, 컷마다 인물 외형이 달라질 수 있습니다." />
          ) : (
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5" data-testid="pick-characters">
              {characters.map((c) => {
                const on = chars.includes(c.id);
                const img = c.images?.front ?? c.images?.full ?? null;
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => setChars((l) => toggle(l, c.id))}
                    className={cn("relative overflow-hidden rounded-lg border text-left transition", on ? "border-primary ring-2 ring-primary" : "hover:border-primary/50")}
                  >
                    <div className="flex aspect-square items-center justify-center bg-muted">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {img ? <img src={img.url} alt="" className="h-full w-full object-contain" /> : <Users className="size-8 text-muted-foreground" />}
                    </div>
                    <div className="p-2">
                      <p className="flex items-center gap-1 truncate text-sm font-medium">
                        {c.name} {c.isOfficial && <BadgeCheck className="size-3.5 text-success" />}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{labelOf(CHARACTER_TYPES, c.type)}</p>
                      {!img && <p className="text-[11px] text-warning">참조 이미지 없음</p>}
                    </div>
                    {on && <Check className="absolute right-2 top-2 size-5 rounded-full bg-primary p-0.5 text-primary-foreground" />}
                  </button>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>배경</CardTitle>
          <CardDescription>
            컷에 배경을 지정하면 사진·설명이 이미지 생성 참조로 사용됩니다.{" "}
            <Link href="/backgrounds" className="text-primary underline">
              배경 라이브러리
            </Link>
          </CardDescription>
        </CardHeader>
        <CardContent>
          {backgrounds.length === 0 ? (
            <EmptyState icon={Mountain} title="등록된 배경이 없습니다." />
          ) : (
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {backgrounds.map((b) => {
                const on = bgs.includes(b.id);
                return (
                  <button key={b.id} type="button" disabled={!canEdit} onClick={() => setBgs((l) => toggle(l, b.id))} className={cn("relative overflow-hidden rounded-lg border text-left", on ? "border-primary ring-2 ring-primary" : "hover:border-primary/50")}>
                    <div className="flex aspect-video items-center justify-center bg-muted">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {b.file?.url ? <img src={b.file.url} alt="" className="h-full w-full object-cover" /> : <Mountain className="size-6 text-muted-foreground" />}
                    </div>
                    <div className="p-2">
                      <p className="truncate text-sm font-medium">{b.name}</p>
                      <p className="text-xs text-muted-foreground">{labelOf(BACKGROUND_CATEGORIES, b.category)}</p>
                    </div>
                    {on && <Check className="absolute right-2 top-2 size-5 rounded-full bg-primary p-0.5 text-primary-foreground" />}
                  </button>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
      {canEdit && (
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => save(false)} disabled={saving} data-testid="save-characters">
            {saving && <Loader2 className="animate-spin" />} 저장
          </Button>
          <Button onClick={() => save(true)} disabled={saving}>
            저장 후 다음
          </Button>
        </div>
      )}
    </div>
  );
}
