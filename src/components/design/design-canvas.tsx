"use client";

import * as React from "react";
import type Konva from "konva";
import { Circle, Ellipse, Group, Image as KImage, Layer, Line, Rect, Stage, Text, Transformer } from "react-konva";
import { orgFileUrl, loadImageElement } from "@/lib/storage-proxy";
import { currentImage, type BubbleLayer, type EditorDoc, type EditorLayer, type WebtoonPanel } from "@/lib/domain/webtoon";

/**
 * 오프스크린 렌더링(출력·썸네일)용: 미리 불러온 이미지와 글꼴을 넘겨 첫 렌더에서 바로 그리도록 한다.
 */
export const CanvasPreloadContext = React.createContext<{ images?: Map<string, HTMLImageElement>; font?: string; exporting?: boolean }>({});

/** 문서 한글 글꼴 패밀리(Noto Sans KR) */
export function canvasFontFamily() {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--font-noto-sans-kr").trim();
  return v ? `${v}, sans-serif` : "'Noto Sans KR', sans-serif";
}

/** next/font가 지정한 한글 글꼴 패밀리(Noto Sans KR)를 캔버스에서도 사용 */
export function useCanvasFont() {
  const pre = React.useContext(CanvasPreloadContext).font;
  const [font, setFont] = React.useState("sans-serif");
  React.useEffect(() => {
    const v = getComputedStyle(document.documentElement).getPropertyValue("--font-noto-sans-kr").trim();
    const family = v ? `${v}, sans-serif` : "'Noto Sans KR', sans-serif";
    void document.fonts.ready.then(() => setFont(family));
  }, []);
  return pre ?? font;
}

/** 조직 Storage 이미지를 동일 출처 blob URL로 불러와 캔버스 오염 없이 사용 */
export function useOrgImage(path: string | null | undefined) {
  const pre = React.useContext(CanvasPreloadContext).images;
  const preloaded = path ? pre?.get(path) : undefined;
  const [img, setImg] = React.useState<{ path: string; el: HTMLImageElement } | null>(null);
  React.useEffect(() => {
    if (!path || preloaded) return;
    let cancelled = false;
    orgFileUrl(path)
      .then(loadImageElement)
      .then((el) => !cancelled && setImg({ path, el }))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [path, preloaded]);
  if (preloaded) return preloaded;
  return img && img.path === path ? img.el : null;
}

/** 이미지가 영역을 꽉 채우도록 잘라내기(cover) */
export function coverCrop(img: HTMLImageElement, w: number, h: number) {
  const ir = img.naturalWidth / img.naturalHeight;
  const r = w / h;
  if (ir > r) {
    const cw = img.naturalHeight * r;
    return { x: (img.naturalWidth - cw) / 2, y: 0, width: cw, height: img.naturalHeight };
  }
  const ch = img.naturalWidth / r;
  return { x: 0, y: (img.naturalHeight - ch) / 2, width: img.naturalWidth, height: ch };
}

function PanelNode({ layer, panel, font }: { layer: Extract<EditorLayer, { type: "panel" }>; panel?: WebtoonPanel; font: string }) {
  const cur = panel ? currentImage(panel) : null;
  const img = useOrgImage(cur?.path);
  return (
    <>
      {img ? (
        <KImage image={img} width={layer.width} height={layer.height} crop={coverCrop(img, layer.width, layer.height)} />
      ) : (
        <>
          <Rect width={layer.width} height={layer.height} fill="#E5E7EB" />
          <Text width={layer.width} height={layer.height} align="center" verticalAlign="middle" text={panel ? `${panel.order + 1}컷 이미지 없음` : "삭제된 컷"} fontSize={22} fill="#6B7280" fontFamily={font} />
        </>
      )}
      {layer.borderWidth > 0 && <Rect width={layer.width} height={layer.height} stroke={layer.borderColor} strokeWidth={layer.borderWidth} listening={false} />}
    </>
  );
}

function shoutPoints(w: number, h: number, spikes = 16) {
  const pts: number[] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const a = (Math.PI * i) / spikes;
    const r = i % 2 === 0 ? 1 : 0.78;
    pts.push(w / 2 + Math.cos(a) * (w / 2) * r, h / 2 + Math.sin(a) * (h / 2) * r);
  }
  return pts;
}

function BubbleNode({ layer, font, selected, onTail }: { layer: BubbleLayer; font: string; selected: boolean; onTail?: (x: number, y: number) => void }) {
  const { width: w, height: h } = layer;
  const cx = Math.min(Math.max(layer.tailX, w * 0.3), w * 0.7);
  const tail = [cx - 16, h / 2, cx + 16, h / 2, layer.tailX, layer.tailY];
  const body =
    layer.shape === "rect" ? (
      <Rect width={w} height={h} cornerRadius={18} fill={layer.fill} stroke={layer.stroke} strokeWidth={2.5} />
    ) : layer.shape === "shout" ? (
      <Line points={shoutPoints(w, h)} closed fill={layer.fill} stroke={layer.stroke} strokeWidth={2.5} />
    ) : (
      <Ellipse x={w / 2} y={h / 2} radiusX={w / 2} radiusY={h / 2} fill={layer.fill} stroke={layer.stroke} strokeWidth={2.5} />
    );
  return (
    <>
      {layer.shape === "thought" ? (
        <>
          <Circle x={(w / 2 + layer.tailX) / 2} y={(h + layer.tailY) / 2} radius={9} fill={layer.fill} stroke={layer.stroke} strokeWidth={2} />
          <Circle x={layer.tailX} y={layer.tailY} radius={5} fill={layer.fill} stroke={layer.stroke} strokeWidth={2} />
        </>
      ) : (
        <Line points={tail} closed fill={layer.fill} stroke={layer.stroke} strokeWidth={2.5} />
      )}
      {body}
      {/* 꼬리와 몸체가 만나는 테두리를 가려 자연스럽게 연결 */}
      {layer.shape !== "thought" && <Line points={[cx - 13, h / 2, cx + 13, h / 2, layer.tailX + (cx - layer.tailX) * 0.12, layer.tailY + (h / 2 - layer.tailY) * 0.12]} closed fill={layer.fill} listening={false} />}
      <Text x={w * 0.12} y={0} width={w * 0.76} height={h} align="center" verticalAlign="middle" text={layer.text} fontSize={layer.fontSize} fontFamily={font} fill={layer.textColor} wrap="word" lineHeight={1.25} />
      {selected && onTail && (
        <Circle
          x={layer.tailX}
          y={layer.tailY}
          radius={9}
          fill="#3B82F6"
          stroke="#fff"
          strokeWidth={2}
          draggable
          onDragMove={(e) => {
            e.cancelBubble = true;
          }}
          onDragEnd={(e) => {
            e.cancelBubble = true;
            onTail(Math.round(e.target.x()), Math.round(e.target.y()));
          }}
        />
      )}
    </>
  );
}

function ImageNode({ path, width, height, fit, font }: { path: string; width: number; height: number; fit?: "fill" | "cover" | "contain"; font: string }) {
  const img = useOrgImage(path || null);
  const exporting = React.useContext(CanvasPreloadContext).exporting;
  if (img && fit === "contain") {
    // 로고: 원본 비율 유지(늘이거나 자르지 않음)
    const k = Math.min(width / img.naturalWidth, height / img.naturalHeight);
    const w = img.naturalWidth * k;
    const h = img.naturalHeight * k;
    return <KImage image={img} x={(width - w) / 2} y={(height - h) / 2} width={w} height={h} />;
  }
  if (img) return <KImage image={img} width={width} height={height} crop={fit === "cover" ? coverCrop(img, width, height) : undefined} />;
  // 빈 이미지 자리는 편집 화면에서만 표시(출력물에는 그리지 않음)
  if (exporting) return null;
  return (
    <>
      <Rect width={width} height={height} fill="#F3F4F6" stroke="#9CA3AF" strokeWidth={2} dash={[10, 6]} />
      {!path && <Text width={width} height={height} align="center" verticalAlign="middle" text="이미지 자리" fontSize={Math.max(14, Math.min(40, width / 12))} fill="#6B7280" fontFamily={font} />}
    </>
  );
}

function LayerNode({ layer, panel, font, selected, onTail }: { layer: EditorLayer; panel?: WebtoonPanel; font: string; selected: boolean; onTail?: (x: number, y: number) => void }) {
  switch (layer.type) {
    case "panel":
      return <PanelNode layer={layer} panel={panel} font={font} />;
    case "bubble":
      return <BubbleNode layer={layer} font={font} selected={selected} onTail={onTail} />;
    case "text":
      return (
        <>
          {layer.background && <Rect width={layer.width} height={layer.height} fill={layer.background} cornerRadius={4} />}
          <Text x={8} y={6} width={layer.width - 16} height={layer.height - 12} text={layer.text} fontSize={layer.fontSize} fontStyle={layer.fontWeight === "bold" ? "bold" : "normal"} fill={layer.fill} align={layer.align} verticalAlign="middle" fontFamily={font} wrap="word" lineHeight={1.3} />
        </>
      );
    case "logo":
      return <ImageNode path={layer.path} width={layer.width} height={layer.height} fit="contain" font={font} />;
    case "image":
      return <ImageNode path={layer.path} width={layer.width} height={layer.height} fit={layer.fit} font={font} />;
    case "rect":
      return <Rect width={layer.width} height={layer.height} fill={layer.fill} stroke={layer.stroke} strokeWidth={layer.strokeWidth} cornerRadius={layer.cornerRadius} />;
  }
}

export function DesignCanvas({
  doc,
  panels,
  scale,
  interactive = false,
  selectedId = null,
  onSelect,
  onChange,
  stageRef,
}: {
  doc: EditorDoc;
  panels?: WebtoonPanel[];
  scale: number;
  interactive?: boolean;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  onChange?: (id: string, patch: Partial<EditorLayer>) => void;
  stageRef?: React.RefObject<Konva.Stage | null>;
}) {
  const font = useCanvasFont();
  const trRef = React.useRef<Konva.Transformer>(null);
  const nodes = React.useRef(new Map<string, Konva.Group>());
  const byPanel = React.useMemo(() => new Map((panels ?? []).map((p) => [p.id, p])), [panels]);
  const selected = doc.layers.find((l) => l.id === selectedId);

  React.useEffect(() => {
    const tr = trRef.current;
    if (!tr) return;
    const node = selectedId ? nodes.current.get(selectedId) : undefined;
    tr.nodes(node && selected && !selected.locked && selected.visible ? [node] : []);
    tr.getLayer()?.batchDraw();
  }, [selectedId, selected, doc]);

  return (
    <Stage
      ref={stageRef}
      width={doc.width * scale}
      height={doc.height * scale}
      scaleX={scale}
      scaleY={scale}
      onMouseDown={(e) => interactive && e.target === e.target.getStage() && onSelect?.(null)}
      onTouchStart={(e) => interactive && e.target === e.target.getStage() && onSelect?.(null)}
    >
      <Layer>
        <Rect width={doc.width} height={doc.height} fill={doc.background} listening={interactive} onMouseDown={() => interactive && onSelect?.(null)} onTap={() => interactive && onSelect?.(null)} />
        {doc.layers
          .filter((l) => l.visible)
          .map((l) => (
            <Group
              key={l.id}
              ref={(n) => {
                if (n) nodes.current.set(l.id, n);
                else nodes.current.delete(l.id);
              }}
              x={l.x}
              y={l.y}
              rotation={l.rotation}
              draggable={interactive && !l.locked}
              listening={interactive}
              onMouseDown={() => onSelect?.(l.id)}
              onTap={() => onSelect?.(l.id)}
              onDragEnd={(e) => onChange?.(l.id, { x: Math.round(e.target.x()), y: Math.round(e.target.y()) })}
              onTransformEnd={(e) => {
                const n = e.target;
                const sx = n.scaleX();
                const sy = n.scaleY();
                n.scaleX(1);
                n.scaleY(1);
                const patch: Partial<EditorLayer> = {
                  x: Math.round(n.x()),
                  y: Math.round(n.y()),
                  rotation: Math.round(n.rotation()),
                  width: Math.max(20, Math.round(l.width * sx)),
                  height: Math.max(20, Math.round(l.height * sy)),
                };
                if (l.type === "bubble") Object.assign(patch, { tailX: Math.round(l.tailX * sx), tailY: Math.round(l.tailY * sy) });
                onChange?.(l.id, patch);
              }}
            >
              <LayerNode
                layer={l}
                panel={l.type === "panel" ? byPanel.get(l.panelId) : undefined}
                font={font}
                selected={interactive && l.id === selectedId}
                onTail={l.type === "bubble" && !l.locked ? (x, y) => onChange?.(l.id, { tailX: x, tailY: y }) : undefined}
              />
            </Group>
          ))}
        {interactive && <Transformer ref={trRef} rotateEnabled keepRatio={false} boundBoxFunc={(o, n) => (n.width < 20 || n.height < 20 ? o : n)} />}
      </Layer>
    </Stage>
  );
}

/** 2단계 호환 이름 */
export const WebtoonCanvas = DesignCanvas;
