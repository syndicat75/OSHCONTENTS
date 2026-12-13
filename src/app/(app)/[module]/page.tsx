import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { NAV_ITEMS } from "@/lib/config/nav";
import { ModuleStatusPage } from "@/components/layout/module-status-page";
import { Skeleton } from "@/components/ui/skeleton";

/** 인증 게이트 하위 화면: instant navigation 검증 제외 (app)/layout.tsx 참고 */
export const instant = false;

const PLANNED = NAV_ITEMS.filter((i) => i.status === "planned");

export const metadata: Metadata = { title: "개발 예정 메뉴" };

export function generateStaticParams() {
  return PLANNED.map((i) => ({ module: i.href.slice(1) }));
}

async function ModuleContent({ params }: { params: PageProps<"/[module]">["params"] }) {
  const { module } = await params;
  const item = PLANNED.find((i) => i.href === `/${module}`);
  if (!item) notFound();
  return <ModuleStatusPage itemKey={item.key} />;
}

export default function ModulePage({ params }: PageProps<"/[module]">) {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <ModuleContent params={params} />
    </Suspense>
  );
}
