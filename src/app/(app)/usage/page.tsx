import type { Metadata } from "next";
import { UsageView } from "./usage-view";

/** 인증 게이트 하위 화면: instant navigation 검증 제외 (app)/layout.tsx 참고 */
export const instant = false;

export const metadata: Metadata = { title: "AI 사용량 및 비용 관리" };

export default function UsagePage() {
  return <UsageView />;
}
