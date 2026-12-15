/** 템플릿·자동 구성용 레이어 생성 도우미 */
import { layerId } from "@/lib/webtoon/layout";
import type { ImageLayer, LogoLayer, RectLayer, TextLayer } from "@/lib/domain/webtoon";

export const B = { rotation: 0, locked: false, visible: true } as const;
const r = Math.round;

export function text(slot: string | undefined, name: string, x: number, y: number, w: number, h: number, value: string, fontSize: number, o: Partial<TextLayer> = {}): TextLayer {
  return { ...B, id: layerId("text"), type: "text", name, slot, x: r(x), y: r(y), width: r(w), height: r(h), text: value, fontSize: r(fontSize), fontWeight: "normal", fill: "#111827", align: "left", background: "", ...o };
}
export function rect(name: string, x: number, y: number, w: number, h: number, fill: string, o: Partial<RectLayer> = {}): RectLayer {
  return { ...B, id: layerId("rect"), type: "rect", name, x: r(x), y: r(y), width: r(w), height: r(h), fill, stroke: "#000000", strokeWidth: 0, cornerRadius: 0, ...o };
}
export function image(x: number, y: number, w: number, h: number, name = "메인 이미지"): ImageLayer {
  return { ...B, id: layerId("image"), type: "image", name, slot: "image", x: r(x), y: r(y), width: r(w), height: r(h), path: "", url: "", fit: "cover" };
}
export function logo(x: number, y: number, w: number, h: number): LogoLayer {
  return { ...B, id: layerId("logo"), type: "logo", name: "회사 로고(원본)", slot: "logo", x: r(x), y: r(y), width: r(w), height: r(h), path: "", url: "" };
}

