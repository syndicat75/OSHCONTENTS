import type { Metadata } from "next";
import { Suspense } from "react";
import { PublishingStudioLoader } from "@/components/content/studio-loaders";
import { Skeleton } from "@/components/ui/skeleton";

/** 인증 게이트 하위 화면: instant navigation 검증 제외 (app)/layout.tsx 참고 */
export const instant = false;

export const metadata: Metadata = { title: "게시자료 편집" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <PublishingStudioLoader />
    </Suspense>
  );
}
