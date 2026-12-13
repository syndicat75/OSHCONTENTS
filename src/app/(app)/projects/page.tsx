import type { Metadata } from "next";
import { Suspense } from "react";
import { ProjectsView } from "./projects-view";
import { Skeleton } from "@/components/ui/skeleton";

/** 인증 게이트 하위 화면: instant navigation 검증 제외 (app)/layout.tsx 참고 */
export const instant = false;

export const metadata: Metadata = { title: "콘텐츠 제작 이력" };

export default function ProjectsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <ProjectsView />
    </Suspense>
  );
}
