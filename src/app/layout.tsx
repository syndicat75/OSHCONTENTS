import type { Metadata, Viewport } from "next";
import { Noto_Sans_KR } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const notoSansKr = Noto_Sans_KR({
  variable: "--font-noto-sans-kr",
  weight: ["400", "500", "700"],
  preload: false,
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "SAFETY CONTENT STUDIO · AI 안전보건 콘텐츠 통합 제작소",
    template: "%s · SAFETY CONTENT STUDIO",
  },
  description: "산업안전보건 콘텐츠의 기획·제작·편집·검토·저장·배포를 하나로 관리하는 AI 콘텐츠 통합 제작 플랫폼",
  applicationName: "SAFETY CONTENT STUDIO",
  appleWebApp: { capable: true, title: "SAFETY STUDIO", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#1F4E9E" },
    { media: "(prefers-color-scheme: dark)", color: "#141821" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className={`${notoSansKr.variable} h-full`} suppressHydrationWarning>
      <body className="min-h-full">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
