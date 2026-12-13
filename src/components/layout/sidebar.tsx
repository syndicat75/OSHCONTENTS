"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { NAV_GROUPS } from "@/lib/config/nav";
import { useAuth } from "@/lib/auth/auth-provider";
import { Tooltip } from "@/components/ui/tooltip";
import { BrandMark } from "./brand-mark";
import { cn } from "@/lib/utils";

export function SidebarNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { can } = useAuth();
  return (
    <nav className="flex-1 overflow-y-auto overflow-x-hidden px-2 py-3" aria-label="주 메뉴">
      {NAV_GROUPS.map((group) => (
        <div key={group.label} className="mb-4">
          {collapsed ? (
            <div className="mx-3 mb-2 h-px bg-sidebar-accent" />
          ) : (
            <div className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">{group.label}</div>
          )}
          <ul className="flex flex-col gap-0.5">
            {group.items
              .filter((item) => !item.permission || can(item.permission))
              .map((item) => {
                const active = pathname === item.href || pathname.startsWith(item.href + "/");
                const Icon = item.icon;
                return (
                  <li key={item.key}>
                    <Tooltip content={item.label} disabled={!collapsed}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "group flex items-center gap-2.5 rounded-md px-3 py-2 text-[13px] transition-colors",
                          active
                            ? "bg-sidebar-accent font-semibold text-white"
                            : "text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-white",
                          collapsed && "justify-center px-0",
                        )}
                      >
                        <Icon className={cn("size-[18px] shrink-0", active ? "text-sidebar-primary" : "text-sidebar-muted group-hover:text-sidebar-foreground")} />
                        {!collapsed && (
                          <>
                            <span className="truncate">{item.label}</span>
                            {item.status === "planned" && (
                              <span className="ml-auto shrink-0 rounded bg-sidebar-accent px-1.5 py-px text-[10px] text-sidebar-muted">
                                {item.stage}단계
                              </span>
                            )}
                          </>
                        )}
                      </Link>
                    </Tooltip>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-screen shrink-0 flex-col bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex",
        collapsed ? "w-[68px]" : "w-[264px]",
      )}
    >
      <div className={cn("flex h-16 items-center border-b border-sidebar-accent px-4", collapsed && "justify-center px-2")}>
        <Link href="/dashboard" className="min-w-0">
          <BrandMark collapsed={collapsed} />
        </Link>
      </div>
      <SidebarNav collapsed={collapsed} />
      <div className="border-t border-sidebar-accent p-2">
        <button
          type="button"
          onClick={onToggle}
          className={cn(
            "flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-white cursor-pointer",
            collapsed && "justify-center px-0",
          )}
          aria-label={collapsed ? "사이드바 펼치기" : "사이드바 접기"}
        >
          {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          {!collapsed && "사이드바 접기"}
        </button>
      </div>
    </aside>
  );
}
