import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SAFETY CONTENT STUDIO · AI 안전보건 콘텐츠 통합 제작소",
    short_name: "SAFETY STUDIO",
    description: "AI 기반 산업안전보건 콘텐츠 통합 제작 플랫폼",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    lang: "ko",
    background_color: "#F7F8FB",
    theme_color: "#1F4E9E",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
