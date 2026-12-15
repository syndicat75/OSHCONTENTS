import type { Metadata } from "next";
import { Suspense } from "react";
import { LawList } from "@/components/laws/law-list";
import { Skeleton } from "@/components/ui/skeleton";

/** 인증 게이트 하위 화면: instant navigation 검증 제외 (app)/layout.tsx 참고 */
export const instant = false;

export const metadata: Metadata = { title: "안전보건 법령 데이터베이스" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <LawList />
    </Suspense>
  );
}
