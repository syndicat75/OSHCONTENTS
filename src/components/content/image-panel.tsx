"use client";

import * as React from "react";
import { Check, ImageUp, Loader2, Sparkles } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { apiFetch } from "@/lib/api-client";
import { addUploadedContentImage } from "@/lib/data/content";
import { uploadFile } from "@/lib/data/storage";
import { imageFileDims } from "@/lib/storage-proxy";
import { notifyError, notifySuccess } from "@/lib/notify";
import type { ContentImage, ContentItem } from "@/lib/domain/content";
import type { ImageQuality, ImageSize } from "@/lib/domain/webtoon";
import { cn } from "@/lib/utils";
import { useCostConfirm } from "@/components/ai/cost-confirm";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";

export const QUALITY_OPTIONS = [
  { value: "low", label: "품질 낮음(시안용)" },
  { value: "medium", label: "품질 보통" },
  { value: "high", label: "품질 높음(최종본)" },
];

/** AI 이미지 생성 요청(비용 확인 → 서버 재검증). 생성 결과는 콘텐츠 이미지 목록에 추가된다 */
export async function requestContentImage(
  confirmCost: ReturnType<typeof useCostConfirm>["confirmCost"],
  content: ContentItem,
  opts: { target: string; prompt: string; quality: ImageQuality; size: ImageSize; useReferences: boolean; label: string },
): Promise<ContentImage | null> {
  const est = await confirmCost(opts.label, { kind: "image", count: 1, quality: opts.quality, size: opts.size }, <span>해상도 {opts.size} · 회사 로고는 AI로 그리지 않고 원본 이미지를 편집 레이어로 넣습니다.</span>);
  if (!est) return null;
  const r = await apiFetch<{ image: ContentImage }>(`/api/contents/${content.id}/image`, {
    method: "POST",
    json: { target: opts.target, prompt: opts.prompt, quality: opts.quality, useReferences: opts.useReferences, confirmedEstimateUsd: est.unitUsd, force: true },
  });
  return r.image;
}

/**
 * 대상(포스터 대표 이미지·카드 페이지·썸네일)의 이미지 후보: AI 생성 · 직접 업로드 · 이전 버전에서 선택
 */
export function ImagePanel({
  content,
  target,
  size,
  defaultPrompt,
  selectedPath,
  onUse,
  canEdit,
  hasCharacters,
  compact,
}: {
  content: ContentItem;
  target: string;
  size: ImageSize;
  defaultPrompt: string;
  selectedPath: string | null;
  onUse: (img: ContentImage) => void | Promise<void>;
  canEdit: boolean;
  hasCharacters: boolean;
  compact?: boolean;
}) {
  const { profile } = useSession();
  const { confirmCost, costDialog } = useCostConfirm();
  const [prompt, setPrompt] = React.useState(defaultPrompt);
  const [quality, setQuality] = React.useState<ImageQuality>("medium");
  const [useRefs, setUseRefs] = React.useState(true);
  const [busy, setBusy] = React.useState<"ai" | "upload" | null>(null);
  const [lastDefault, setLastDefault] = React.useState(defaultPrompt);
  if (defaultPrompt !== lastDefault) {
    // AI 문구가 새로 적용되면 프롬프트 기본값 갱신(사용자가 고친 값은 덮어쓰지 않음)
    setLastDefault(defaultPrompt);
    if (!prompt.trim() || prompt === lastDefault) setPrompt(defaultPrompt);
  }
  const images = content.images.filter((i) => i.target === target);

  const generate = async () => {
    if (!prompt.trim()) return notifyError(new Error("이미지 설명을 입력하세요."));
    setBusy("ai");
    try {
      const img = await requestContentImage(confirmCost, content, { target, prompt, quality, size, useReferences: useRefs, label: "AI 이미지 생성" });
      if (img) {
        await onUse(img);
        notifySuccess("이미지를 생성해 적용했습니다.", "AI 생성 이미지는 보호구·장비 표현을 검토하세요.");
      }
    } catch (e) {
      notifyError(e, "이미지 생성 실패");
    } finally {
      setBusy(null);
    }
  };

  const upload = async (file: File) => {
    setBusy("upload");
    try {
      const dims = await imageFileDims(file);
      const stored = await uploadFile(`orgs/${profile.orgId}/projects/${content.projectId}/contents/${content.id}`, file, "image");
      const img = await addUploadedContentImage(profile, content.id, stored, dims, target);
      await onUse(img);
      notifySuccess("업로드한 이미지를 적용했습니다.");
    } catch (e) {
      notifyError(e, "업로드 실패");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3" data-testid="image-panel">
      {canEdit && (
        <>
          <Textarea aria-label="이미지 설명(프롬프트)" rows={compact ? 3 : 4} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="그릴 장면을 설명하세요. 글자·로고는 이미지에 넣지 않고 편집기에서 넣습니다." className="text-xs" />
          <div className="flex flex-wrap items-center gap-2">
            <NativeSelect aria-label="이미지 품질" className="w-40" value={quality} onChange={(e) => setQuality(e.target.value as ImageQuality)} options={QUALITY_OPTIONS} />
            {hasCharacters && (
              <label className="flex items-center gap-1.5 text-xs">
                <Switch checked={useRefs} onCheckedChange={setUseRefs} /> 캐릭터 참조
              </label>
            )}
            <Button size="sm" onClick={generate} disabled={Boolean(busy)} data-testid="gen-image">
              {busy === "ai" ? <Loader2 className="animate-spin" /> : <Sparkles />} AI 생성
            </Button>
            <label className={cn("inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-sm hover:bg-accent", busy && "pointer-events-none opacity-50")}>
              {busy === "upload" ? <Loader2 className="size-4 animate-spin" /> : <ImageUp className="size-4" />} 업로드
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" data-testid="upload-image" onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void upload(f);
              }} />
            </label>
          </div>
        </>
      )}
      {images.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" data-testid="image-versions">
          {images.map((img, i) => {
            const on = img.path === selectedPath;
            return (
              <button
                key={img.id}
                type="button"
                disabled={!canEdit}
                onClick={() => onUse(img)}
                className={cn("relative aspect-square overflow-hidden rounded-md border bg-muted", on ? "ring-2 ring-primary" : "hover:border-primary/60")}
                title={img.kind === "upload" ? "업로드 이미지" : img.prompt}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img.url} alt={`후보 ${i + 1}`} className="h-full w-full object-cover" />
                <span className="absolute bottom-0.5 left-0.5 rounded bg-black/60 px-1 text-[10px] text-white">
                  {i + 1}
                  {img.kind === "upload" ? " 업로드" : ""}
                </span>
                {on && <Check className="absolute right-1 top-1 size-4 rounded-full bg-primary p-0.5 text-primary-foreground" />}
              </button>
            );
          })}
        </div>
      )}
      {costDialog}
    </div>
  );
}
