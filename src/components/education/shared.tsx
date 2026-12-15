"use client";

import * as React from "react";
import { Loader2, Wand2 } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useSession } from "@/lib/auth/auth-provider";
import { markUsed, usePrompts } from "@/lib/data/library";
import { NativeSelect } from "@/components/ui/native-select";
import { orgFileBlob } from "@/lib/storage-proxy";
import { notifyError } from "@/lib/notify";
import type { ContentItem } from "@/lib/domain/content";
import type { BrandProfile } from "@/lib/domain/types";
import { useCostConfirm } from "@/components/ai/cost-confirm";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

/** 교육자료·TBM·퀴즈·머리말 AI 생성: 비용 확인 → 서버 생성 → 결과는 '제안'으로만 반환 */
export function useEduGenerate<T>(c: ContentItem, label: string, est: { inputChars: number; maxOutputTokens: number }) {
  const { confirmCost, costDialog } = useCostConfirm();
  const [busy, setBusy] = React.useState(false);
  const run = async (mode: "create" | "revise", instruction?: string, current?: unknown): Promise<{ result: T; model: string; cached: boolean } | null> => {
    const ok = await confirmCost(mode === "create" ? label : `${label} 수정`, { kind: "text", inputChars: est.inputChars + (current ? JSON.stringify(current).length : 0), maxOutputTokens: est.maxOutputTokens }, "설정·익명화된 참고자료·DB 근거 자료만 외부 AI(OpenAI)로 전송됩니다.");
    if (!ok) return null;
    setBusy(true);
    try {
      return await apiFetch<{ result: T; model: string; cached: boolean }>(`/api/contents/${c.id}/generate`, { method: "POST", json: { mode, instruction, current, confirm: true, force: true } });
    } catch (e) {
      notifyError(e, `${label} 실패`);
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, costDialog };
}

/** 자연어 수정 지시 입력 */
export function ReviseBox({ onRun, busy, disabled, placeholder, promptKind }: { onRun: (instruction: string) => void; busy: boolean; disabled?: boolean; placeholder: string; promptKind?: string }) {
  const [v, setV] = React.useState("");
  const { profile } = useSession();
  const { data: allPrompts } = usePrompts(profile.orgId);
  const prompts = allPrompts.filter((p) => !promptKind || p.kind === promptKind || p.kind === "other");
  return (
    <div className="space-y-2">
      {prompts.length > 0 && (
        <NativeSelect
          aria-label="프롬프트 라이브러리에서 추가"
          className="h-8 w-64 text-xs"
          value=""
          placeholder="프롬프트 라이브러리 문구 추가…"
          disabled={disabled || busy}
          options={prompts.map((p) => ({ value: p.id, label: p.title }))}
          onChange={(e) => {
            const p = prompts.find((x) => x.id === e.target.value);
            if (!p) return;
            setV((cur) => (cur ? `${cur}\n${p.body}` : p.body).slice(0, 2000));
            void markUsed("prompts", p.id).catch(() => {});
          }}
        />
      )}
      <Textarea aria-label="AI 수정 지시" rows={2} value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} disabled={disabled || busy} data-testid="revise-instruction" />
      <Button size="sm" variant="outline" disabled={disabled || busy || !v.trim()} onClick={() => onRun(v.trim())} data-testid="revise-run">
        {busy ? <Loader2 className="animate-spin" /> : <Wand2 />} 수정안 받기
      </Button>
    </div>
  );
}

export const linesToText = (xs: string[] | undefined) => (xs ?? []).join("\n");
export const textToLines = (s: string, max = 12) =>
  s
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, max);

export function baseFileName(title: string, suffix = "") {
  return `${(title || "자료").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60)}${suffix}`;
}

/** Storage 이미지 → data URL(PowerPoint 삽입용) */
export async function pathToDataUrl(path: string): Promise<string | null> {
  try {
    const blob = await orgFileBlob(path);
    return await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function saveDocx(blocks: import("@/lib/export/docx").DocBlock[], o: { title: string; fileName: string; company?: string; landscape?: boolean }) {
  const [D, { buildDocx }, { saveBlob }] = await Promise.all([import("docx"), import("@/lib/export/docx"), import("@/components/design/render")]);
  const doc = buildDocx(D, { title: o.title, company: o.company, blocks, landscape: o.landscape });
  saveBlob(await D.Packer.toBlob(doc), `${o.fileName}.docx`);
}

export const companyOf = (brand: BrandProfile | null) => brand?.companyName ?? "";
