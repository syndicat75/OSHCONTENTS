"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { cleanSource, createKnowledge, LawSchema, setCollectedStatus, settleSource, updateKnowledge } from "@/lib/data/knowledge";
import { notifyError, notifySuccess } from "@/lib/notify";
import { INDUSTRIES } from "@/lib/domain/constants";
import { EMPTY_SOURCE, LAW_TYPES, OBLIGATIONS, todayIso, type CollectedItem, type LegalReference, type Obligation, type SourceMeta } from "@/lib/domain/safety";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SourceFields } from "@/components/knowledge/shared";

interface LawInput {
  lawName: string;
  lawType: string;
  article: string;
  articleTitle: string;
  text: string;
  summary: string;
  obligation: Obligation;
  industries: string[];
  keywords: string[];
}

const EMPTY_LAW: LawInput = { lawName: "", lawType: "act", article: "", articleTitle: "", text: "", summary: "", obligation: "mandatory", industries: [], keywords: [] };

/** 법령 직접 등록·수정(원문 붙여넣기·URL). 원문을 바꾸면 이전 원문은 개정 이력으로 보관 */
export function LawFormDialog({ open, onOpenChange, existing, fromItem, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; existing?: LegalReference | null; fromItem?: CollectedItem | null; onSaved?: (id: string) => void }) {
  const { profile, can } = useSession();
  const canVerify = can("knowledge.verify");
  const init = (): LawInput =>
    existing
      ? { lawName: existing.lawName, lawType: existing.lawType, article: existing.article, articleTitle: existing.articleTitle, text: existing.text, summary: existing.summary, obligation: existing.obligation, industries: existing.industries ?? [], keywords: existing.keywords ?? [] }
      : fromItem
        ? { ...EMPTY_LAW, lawName: fromItem.title.slice(0, 150), text: (fromItem.body || fromItem.summary).slice(0, 50000) }
        : EMPTY_LAW;
  const [v, setV] = React.useState<LawInput>(init);
  const [source, setSource] = React.useState<SourceMeta>(() => existing?.source ?? (fromItem ? { ...EMPTY_SOURCE, ...fromItem.source, status: "unverified" } : { ...EMPTY_SOURCE, collectedAt: todayIso() }));
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const set = <K extends keyof LawInput>(k: K, x: LawInput[K]) => setV((s) => ({ ...s, [k]: x }));

  const save = async () => {
    setBusy(true);
    try {
      const data = LawSchema.parse(v);
      const textChanged = Boolean(existing) && existing!.text.trim() !== data.text.trim();
      const changed = !existing || textChanged || existing.lawName !== data.lawName || existing.article !== data.article;
      // 내용을 바꾸고 검증 상태를 직접 바꾸지 않았다면 '재확인 필요'로 되돌림
      const src = cleanSource(settleSource(source, { canVerify, contentChanged: Boolean(existing) && changed && source.status === existing!.source.status, profile }));
      const revisions = textChanged
        ? [...(existing!.revisions ?? []), { at: todayIso(), by: profile.displayName, effectiveAt: existing!.source.effectiveAt, text: existing!.text, note: note.trim() || "직접 수정 전 원문" }].slice(-20)
        : (existing?.revisions ?? []);
      const payload = { ...data, source: src, revisions, api: existing?.api ?? null };
      let id = existing?.id;
      if (existing) await updateKnowledge(profile, "legalReferences", existing.id, payload);
      else {
        id = await createKnowledge(profile, "legalReferences", payload);
        if (fromItem) await setCollectedStatus(profile, fromItem.id, "converted", { kind: "legalReference", id });
      }
      notifySuccess(existing ? "법령 정보를 저장했습니다." : "법령을 등록했습니다.", src.status !== "verified" ? "검증 전까지 콘텐츠에 '미검증'으로 표시됩니다." : undefined);
      onOpenChange(false);
      onSaved?.(id!);
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto" data-testid="law-form">
        <DialogHeader>
          <DialogTitle>{existing ? "법령 정보 수정" : "법령 직접 등록"}</DialogTitle>
          <DialogDescription>국가법령정보센터 등 공식 원문을 그대로 붙여넣고 원문 URL을 함께 기록하세요. 원문을 바꾸면 이전 원문은 개정 이력으로 보관됩니다.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="법령명" htmlFor="law-name" required>
            <Input id="law-name" value={v.lawName} onChange={(e) => set("lawName", e.target.value)} placeholder="예: 산업안전보건기준에 관한 규칙" />
          </Field>
          <Field label="구분" htmlFor="law-type">
            <NativeSelect id="law-type" value={v.lawType} onChange={(e) => set("lawType", e.target.value)} options={LAW_TYPES} />
          </Field>
          <Field label="조문 번호" htmlFor="law-article" hint="예: 제38조, 제38조의2 (비우면 법령 전체)">
            <Input id="law-article" value={v.article} onChange={(e) => set("article", e.target.value)} />
          </Field>
          <Field label="조문 제목" htmlFor="law-article-title">
            <Input id="law-article-title" value={v.articleTitle} onChange={(e) => set("articleTitle", e.target.value)} placeholder="예: 안전조치" />
          </Field>
          <Field label="원문" htmlFor="law-text" className="sm:col-span-2">
            <Textarea id="law-text" rows={8} value={v.text} onChange={(e) => set("text", e.target.value)} />
          </Field>
          {existing && v.text.trim() !== existing.text.trim() && (
            <Field label="원문 변경 사유" htmlFor="law-note" className="sm:col-span-2">
              <Input id="law-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 2026.1.1. 시행 개정 반영" />
            </Field>
          )}
          <Field label="쉬운 설명(콘텐츠 활용용)" htmlFor="law-summary" className="sm:col-span-2">
            <Textarea id="law-summary" rows={3} value={v.summary} onChange={(e) => set("summary", e.target.value)} />
          </Field>
          <Field label="의무·권고 구분" htmlFor="law-obligation">
            <NativeSelect id="law-obligation" value={v.obligation} onChange={(e) => set("obligation", e.target.value as Obligation)} options={OBLIGATIONS} />
          </Field>
          <Field label="키워드(쉼표 구분)" htmlFor="law-keywords">
            <Input id="law-keywords" value={v.keywords.join(", ")} onChange={(e) => set("keywords", e.target.value.split(",").map((x) => x.trim()))} placeholder="예: 추락, 작업발판" />
          </Field>
          <fieldset className="sm:col-span-2">
            <legend className="mb-1 text-sm font-medium">관련 업종</legend>
            <div className="flex flex-wrap gap-3">
              {INDUSTRIES.map((i) => (
                <label key={i.value} className="flex items-center gap-1 text-sm">
                  <input type="checkbox" checked={v.industries.includes(i.value)} onChange={(e) => set("industries", e.target.checked ? [...v.industries, i.value] : v.industries.filter((x) => x !== i.value))} />
                  {i.label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <div className="border-t pt-3">
          <p className="mb-2 text-sm font-medium">출처·검증</p>
          <SourceFields value={source} onChange={setSource} canVerify={canVerify} prefix="law-src" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button onClick={save} disabled={busy || !v.lawName.trim()} data-testid="save-law">
            {busy && <Loader2 className="animate-spin" />} 저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
