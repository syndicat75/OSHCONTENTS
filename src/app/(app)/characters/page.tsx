import type { Metadata } from "next";
import { CharactersView } from "./characters-view";

/** 인증 게이트 하위 화면: instant navigation 검증 제외 (app)/layout.tsx 참고 */
export const instant = false;

export const metadata: Metadata = { title: "캐릭터 라이브러리" };

export default function Page() {
  return <CharactersView />;
}
