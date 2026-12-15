"use client";

import * as React from "react";
import type Konva from "konva";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { orgFileUrl, loadImageElement } from "@/lib/storage-proxy";
import { currentImage, type EditorDoc, type WebtoonPanel } from "@/lib/domain/webtoon";
import { CanvasPreloadContext, DesignCanvas, canvasFontFamily } from "./design-canvas";

/** 브라우저 캔버스 한 변 최대 크기(Safari 등 호환 고려) */
export const MAX_CANVAS_SIDE = 16000;

/** 문서에 쓰인 모든 이미지 경로(보이는 레이어만) */
export function docImagePaths(doc: EditorDoc, panels: WebtoonPanel[] = []): string[] {
  const byId = new Map(panels.map((p) => [p.id, p]));
  const out = new Set<string>();
  for (const l of doc.layers) {
    if (!l.visible) continue;
    if (l.type === "panel") {
      const img = currentImage(byId.get(l.panelId) ?? { images: [], currentImageId: null });
      if (img) out.add(img.path);
    } else if ((l.type === "logo" || l.type === "image") && l.path) out.add(l.path);
  }
  return [...out];
}

export async function preloadImages(paths: string[]): Promise<Map<string, HTMLImageElement>> {
  const entries = await Promise.all(paths.map(async (p) => [p, await loadImageElement(await orgFileUrl(p))] as const));
  return new Map(entries);
}

/**
 * 편집 문서를 화면 밖에서 그려 캔버스로 반환한다(편집 화면과 같은 렌더러 사용 → 결과 일치).
 * @param pixelRatio 1 = 문서 픽셀 그대로, 2 = 2배 해상도
 * @param area 잘라낼 영역(문서 좌표). 없으면 전체
 */
export async function renderDoc(
  doc: EditorDoc,
  opts: { panels?: WebtoonPanel[]; pixelRatio?: number; area?: { y: number; height: number }; images?: Map<string, HTMLImageElement> } = {},
): Promise<HTMLCanvasElement> {
  const ratio = opts.pixelRatio ?? 1;
  const area = opts.area ?? { y: 0, height: doc.height };
  if (doc.width * ratio > MAX_CANVAS_SIDE || area.height * ratio > MAX_CANVAS_SIDE) {
    throw new Error(`출력 크기(${Math.round(doc.width * ratio)}×${Math.round(area.height * ratio)}px)가 브라우저 한도(${MAX_CANVAS_SIDE}px)를 넘습니다. 배율을 낮추거나 페이지로 나누어 출력하세요.`);
  }
  const images = opts.images ?? (await preloadImages(docImagePaths(doc, opts.panels)));
  await document.fonts.ready;
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-100000px;top:0;pointer-events:none;opacity:0";
  document.body.appendChild(host);
  const root = createRoot(host);
  const stageRef: React.RefObject<Konva.Stage | null> = { current: null };
  try {
    flushSync(() => {
      root.render(
        <CanvasPreloadContext.Provider value={{ images, font: canvasFontFamily(), exporting: true }}>
          <DesignCanvas doc={doc} panels={opts.panels} scale={1} stageRef={stageRef} />
        </CanvasPreloadContext.Provider>,
      );
    });
    // react-konva가 노드를 그릴 시간을 한 프레임 준다
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    const stage = stageRef.current;
    if (!stage) throw new Error("렌더러를 준비하지 못했습니다.");
    stage.batchDraw();
    return stage.toCanvas({ x: 0, y: area.y, width: doc.width, height: area.height, pixelRatio: ratio });
  } finally {
    root.unmount();
    host.remove();
  }
}

export function canvasToBlob(c: HTMLCanvasElement, type = "image/png", quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("이미지 변환 실패"))), type, quality));
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function safeBaseName(s: string, fallback = "content") {
  return (s || fallback).replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60) || fallback;
}
