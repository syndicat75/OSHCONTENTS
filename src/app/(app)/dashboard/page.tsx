import type { Metadata } from "next";
import { DashboardView } from "./dashboard-view";

/** 인증 게이트 하위 화면: instant navigation 검증 제외 (app)/layout.tsx 참고 */
export const instant = false;

export const metadata: Metadata = { title: "통합 대시보드" };

export default function DashboardPage() {
  return <DashboardView />;
}
