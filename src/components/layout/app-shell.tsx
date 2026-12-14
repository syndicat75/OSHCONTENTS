"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useAuth } from "@/lib/auth/auth-provider";
import { useAppSettings } from "@/lib/data/settings";
import { Sidebar, SidebarNav } from "./sidebar";
import { Topbar } from "./topbar";
import { BrandMark } from "./brand-mark";
import { SettingsContext } from "./settings-context";
import { ErrorScreen, FullScreenLoader, SetupRequired } from "./status-screens";

const COLLAPSE_KEY = "scs.sidebar.collapsed";

export function AppShell({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const router = useRouter();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const settingsState = useAppSettings(auth.profile?.orgId);

  React.useEffect(() => {
    // localStorage는 브라우저에서만 접근 가능하므로 마운트 후 동기화
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
  }, []);

  React.useEffect(() => {
    if (auth.status === "signedOut") router.replace("/login");
  }, [auth.status, router]);

  if (auth.status === "unconfigured") return <SetupRequired missing={auth.missingConfig} />;
  if (auth.status === "error")
    return <ErrorScreen message={auth.error ?? ""} hint={auth.errorHint} onRetry={() => window.location.reload()} onSignOut={() => void auth.signOut()} />;
  if (auth.status !== "signedIn" || !auth.profile) return <FullScreenLoader />;

  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      return !c;
    });
  };

  return (
    <SettingsContext.Provider value={settingsState}>
      <div className="flex min-h-screen">
        <Sidebar collapsed={collapsed} onToggle={toggle} />
        <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/50 lg:hidden" />
            <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 flex w-[280px] flex-col bg-sidebar text-sidebar-foreground shadow-xl lg:hidden">
              <DialogPrimitive.Title className="sr-only">메뉴</DialogPrimitive.Title>
              <div className="flex h-16 items-center border-b border-sidebar-accent px-4">
                <BrandMark />
              </div>
              <SidebarNav collapsed={false} onNavigate={() => setMobileOpen(false)} />
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar onOpenMobileNav={() => setMobileOpen(true)} />
          <main className="mx-auto w-full max-w-[1600px] flex-1 p-4 md:p-6 lg:p-8">{children}</main>
        </div>
      </div>
    </SettingsContext.Provider>
  );
}
