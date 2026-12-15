import type { Metadata } from "next";
import { Suspense } from "react";
import { TemplatesLoader } from "@/components/content/studio-loaders";
import { Skeleton } from "@/components/ui/skeleton";

/** 인증 게이트 하위 화면: instant navigation 검증 제외 (app)/layout.tsx 참고 */
export const instant = false;

export const metadata: Metadata = { title: "디자인 템플릿" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <TemplatesLoader />
    </Suspense>
  );
}
