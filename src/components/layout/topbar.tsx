"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { LogOut, Menu, Moon, Sun, UserRound, Monitor } from "lucide-react";
import { findNavItem } from "@/lib/config/nav";
import { useAuth } from "@/lib/auth/auth-provider";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { NotificationBell } from "@/components/notifications/notification-bell";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function Topbar({ onOpenMobileNav }: { onOpenMobileNav: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const { setTheme, resolvedTheme } = useTheme();
  const current = findNavItem(pathname);

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur md:px-6">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onOpenMobileNav} aria-label="메뉴 열기">
        <Menu />
      </Button>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">{current?.label ?? "SAFETY CONTENT STUDIO"}</div>
        {current && <div className="hidden truncate text-xs text-muted-foreground sm:block">{current.summary}</div>}
      </div>
      <NotificationBell />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="화면 테마">
            {resolvedTheme === "dark" ? <Moon /> : <Sun />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => setTheme("light")}><Sun /> 라이트 모드</DropdownMenuItem>
          <DropdownMenuItem onClick={() => setTheme("dark")}><Moon /> 다크 모드</DropdownMenuItem>
          <DropdownMenuItem onClick={() => setTheme("system")}><Monitor /> 시스템 설정</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="flex items-center gap-2 rounded-full p-0.5 pr-2 hover:bg-accent cursor-pointer" data-testid="user-menu">
            <span className="flex size-8 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">
              {profile?.displayName?.slice(0, 1) ?? <UserRound className="size-4" />}
            </span>
            <span className="hidden text-left leading-tight md:block">
              <span className="block max-w-32 truncate text-sm font-medium">{profile?.displayName}</span>
              <span className="block text-[11px] text-muted-foreground">{profile ? ROLE_LABELS[profile.role] : ""}</span>
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="font-normal">
            <div className="truncate text-sm font-medium text-foreground">{profile?.displayName}</div>
            <div className="truncate text-xs">{profile?.email}</div>
            {profile && <Badge className="mt-1.5">{ROLE_LABELS[profile.role]}</Badge>}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={async () => {
              await signOut();
              router.replace("/login");
            }}
          >
            <LogOut /> 로그아웃
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
