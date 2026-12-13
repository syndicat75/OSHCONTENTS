"use client";

import { ShieldCheck } from "lucide-react";
import { useSettings } from "./settings-context";
import { cn } from "@/lib/utils";

export function BrandMark({ collapsed = false, className }: { collapsed?: boolean; className?: string }) {
  const { settings } = useSettings();
  return (
    <div className={cn("flex min-w-0 items-center gap-2.5", className)}>
      {settings.logo?.url ? (
        // 관리자가 업로드한 원본 로고 그대로 사용
        // eslint-disable-next-line @next/next/no-img-element
        <img src={settings.logo.url} alt="서비스 로고" className="size-9 shrink-0 rounded-lg bg-white object-contain p-0.5" />
      ) : (
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-[oklch(0.2_0.03_260)]">
          <ShieldCheck className="size-5" />
        </div>
      )}
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <div className="truncate text-[13px] font-bold tracking-wide">{settings.serviceNameEn}</div>
          <div className="truncate text-[11px] text-sidebar-muted">{settings.serviceNameKo}</div>
        </div>
      )}
    </div>
  );
}
