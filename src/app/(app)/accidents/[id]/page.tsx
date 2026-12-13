import type { Metadata } from "next";
import { Suspense } from "react";
import { CaseEditor } from "@/components/accidents/case-editor";
import { Skeleton } from "@/components/ui/skeleton";

/** 인증 게이트 하위 화면: instant navigation 검증 제외 (app)/layout.tsx 참고 */
export const instant = false;

export const metadata: Metadata = { title: "재해사례" };

async function Body({ params }: { params: PageProps<"/accidents/[id]">["params"] }) {
  const { id } = await params;
  return <CaseEditor id={id} />;
}

export default function Page({ params }: PageProps<"/accidents/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <Body params={params} />
    </Suspense>
  );
}
