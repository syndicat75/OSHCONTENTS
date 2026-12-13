import { AppShell } from "@/components/layout/app-shell";

/**
 * 인증 게이트(AppShell)가 로그인 확인 전에는 하위 화면을 렌더링하지 않으므로
 * 빌드/개발 시 instant navigation 검증 대상에서 제외한다. 실제 데이터는 클라이언트에서 실시간 구독한다.
 */
export const instant = false;

export default function AppLayout({ children }: LayoutProps<"/">) {
  return <AppShell>{children}</AppShell>;
}
