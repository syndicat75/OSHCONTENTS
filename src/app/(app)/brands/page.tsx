import type { Metadata } from "next";
import { BrandsView } from "./brands-view";

/** 인증 게이트 하위 화면: instant navigation 검증 제외 (app)/layout.tsx 참고 */
export const instant = false;

export const metadata: Metadata = { title: "브랜드 관리" };

export default function BrandsPage() {
  return <BrandsView />;
}
