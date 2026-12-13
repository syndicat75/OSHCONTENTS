import type { Metadata } from "next";
import { Suspense } from "react";
import { ReviewList } from "@/components/review/review-pages";
import { Skeleton } from "@/components/ui/skeleton";

/** 인증 게이트 하위 화면: instant navigation 검증 제외 (app)/layout.tsx 참고 */
export const instant = false;

export const metadata: Metadata = { title: "AI 콘텐츠 검토" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <ReviewList />
    </Suspense>
  );
}
