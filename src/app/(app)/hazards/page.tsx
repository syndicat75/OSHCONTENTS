import type { Metadata } from "next";
import { Suspense } from "react";
import { HazardsPage } from "@/components/knowledge/rules-hazards";
import { Skeleton } from "@/components/ui/skeleton";

/** 인증 게이트 하위 화면: instant navigation 검증 제외 (app)/layout.tsx 참고 */
export const instant = false;

export const metadata: Metadata = { title: "업종별 유해·위험요인" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <HazardsPage />
    </Suspense>
  );
}
