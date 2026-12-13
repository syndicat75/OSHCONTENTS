"use client";

import * as React from "react";
import { Loader2, Save } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { updateEpisode } from "@/lib/data/webtoon";
import { notifyError, notifySuccess } from "@/lib/notify";
import type { WebtoonBasics } from "@/lib/domain/webtoon";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BasicsForm, validateBasics } from "./basics-form";
import { useStudio } from "./context";

export function StepBasics() {
  const { ep, brands, canEdit, goto } = useStudio();
  const { profile } = useSession();
  const [value, setValue] = React.useState<WebtoonBasics>(ep.basics);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const dirty = JSON.stringify(value) !== JSON.stringify(ep.basics);

  const save = async (next: boolean) => {
    const e = validateBasics(value);
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      if (dirty) await updateEpisode(profile, ep.id, { basics: value });
      notifySuccess("기본정보를 저장했습니다.");
      if (next) goto("sources");
    } catch (err) {
      notifyError(err, "저장 실패");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>STEP 1. 기본정보</CardTitle>
      </CardHeader>
      <CardContent>
        <BasicsForm value={value} onChange={setValue} brands={brands} errors={errors} disabled={!canEdit || saving} />
        {canEdit && (
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" onClick={() => save(false)} disabled={saving || !dirty} data-testid="save-basics">
              {saving ? <Loader2 className="animate-spin" /> : <Save />} 저장
            </Button>
            <Button onClick={() => save(true)} disabled={saving}>
              저장 후 다음
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
