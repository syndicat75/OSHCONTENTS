"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck } from "lucide-react";
import { useAuth } from "@/lib/auth/auth-provider";
import { markNotificationRead, useNotifications } from "@/lib/data/calendar";
import { formatDate } from "@/lib/utils";
import { NOTIFICATION_KINDS } from "@/lib/domain/operations";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

/** 상단바 알림: 앱 안 알림(Web Push 미설정·미지원 기기에서도 항상 표시) */
export function NotificationBell() {
  const { profile } = useAuth();
  const router = useRouter();
  const { data } = useNotifications(profile?.uid, 30);
  const unread = data.filter((n) => !n.read);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`알림${unread.length ? ` ${unread.length}건 읽지 않음` : ""}`} data-testid="notification-bell" className="relative">
          <Bell />
          {unread.length > 0 && (
            <span className="absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-4 text-white" data-testid="notification-count">
              {unread.length > 9 ? "9+" : unread.length}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel className="flex items-center justify-between">
          <span>알림</span>
          {unread.length > 0 && (
            <button type="button" className="flex items-center gap-1 text-xs font-normal text-primary hover:underline" onClick={() => void Promise.all(unread.map((n) => markNotificationRead(n.id)))}>
              <CheckCheck className="size-3.5" /> 모두 읽음
            </button>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {data.length === 0 && <p className="px-2 py-6 text-center text-xs text-muted-foreground">새 알림이 없습니다.</p>}
        {data.slice(0, 8).map((n) => (
          <DropdownMenuItem
            key={n.id}
            className="flex flex-col items-start gap-0.5"
            onClick={() => {
              if (!n.read) void markNotificationRead(n.id);
              if (n.href?.startsWith("/")) router.push(n.href);
            }}
          >
            <span className="flex w-full items-center gap-1.5">
              {!n.read && <span className="size-1.5 shrink-0 rounded-full bg-primary" />}
              <span className="truncate text-sm font-medium">{n.title}</span>
            </span>
            <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>
            <span className="text-[10px] text-muted-foreground">
              {NOTIFICATION_KINDS.find((k) => k.value === n.kind)?.label} · {formatDate(n.createdAt, true)}
            </span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/notifications" className="justify-center text-xs" data-testid="notification-all">
            전체 알림·알림 설정
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
