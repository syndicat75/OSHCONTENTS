"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";

// Konva(캔버스)는 브라우저 전용 — 디자인 편집 화면은 클라이언트에서만 로드한다
const loading = () => <Skeleton className="h-[600px] w-full" />;

export const PosterStudioLoader = dynamic(() => import("@/components/poster/poster-studio").then((m) => m.PosterStudio), { ssr: false, loading });
export const CardnewsStudioLoader = dynamic(() => import("@/components/cardnews/cardnews-studio").then((m) => m.CardnewsStudio), { ssr: false, loading });
export const PublishingStudioLoader = dynamic(() => import("@/components/publishing/publishing-studio").then((m) => m.PublishingStudio), { ssr: false, loading });
export const TemplatesLoader = dynamic(() => import("@/components/templates/template-gallery").then((m) => m.TemplateGallery), { ssr: false, loading });
