import { currentImage, type BubbleLayer, type EditorDoc, type EditorLayer, type PanelLayer, type TextLayer, type WebtoonBasics, type WebtoonPanel } from "@/lib/domain/webtoon";

export const CANVAS_WIDTH = 800;
const MARGIN = 40;
const GAP = 60;
const HEADER = 140;

export const REAL_ACCIDENT_NOTICE = "본 웹툰은 실제 산업재해 사례를 바탕으로 재구성하였으며, 등장인물·장소·회사명 등은 각색되었습니다.";
export const AI_NOTICE = "이 콘텐츠의 이미지와 문안 일부는 AI로 생성되었으며 담당자가 검토하였습니다.";

let seq = 0;
export function layerId(prefix: string) {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}_${seq}`;
}

function panelAspect(panel: WebtoonPanel, format: WebtoonBasics["format"]) {
  const img = currentImage(panel);
  if (img?.width && img?.height) return img.height / img.width;
  return format === "horizontal" ? 1024 / 1536 : format === "square" ? 1 : 1536 / 1024;
}

/**
 * 자동 배치(세로 스크롤 웹툰): 제목 → 컷(이미지·내레이션·말풍선) → 하단 로고·문구.
 * 말풍선 텍스트는 이미지가 아닌 편집 가능한 레이어로 배치한다(한글 품질 보장).
 */
export function buildAutoLayout(input: {
  basics: Pick<WebtoonBasics, "title" | "series" | "episodeNo" | "format" | "basedOnRealAccident">;
  panels: WebtoonPanel[];
  logo?: { path: string; url: string } | null;
  footerText?: string;
  primaryColor?: string;
}): EditorDoc {
  const layers: EditorLayer[] = [];
  const innerW = CANVAS_WIDTH - MARGIN * 2;
  const title: TextLayer = {
    id: layerId("title"),
    type: "text",
    name: "제목",
    x: MARGIN,
    y: 40,
    width: innerW,
    height: 70,
    rotation: 0,
    locked: false,
    visible: true,
    text: [input.basics.series && `${input.basics.series} ${input.basics.episodeNo ? `${input.basics.episodeNo}화` : ""}`.trim(), input.basics.title].filter(Boolean).join("\n") || "제목",
    fontSize: 30,
    fontWeight: "bold",
    fill: input.primaryColor ?? "#1F2937",
    align: "center",
    background: "",
  };
  layers.push(title);

  let y = HEADER;
  input.panels.forEach((p, idx) => {
    const h = Math.round(innerW * panelAspect(p, input.basics.format));
    const panel: PanelLayer = {
      id: layerId("panel"),
      type: "panel",
      name: `컷 ${idx + 1}`,
      slot: `panel:${idx}`,
      panelId: p.id,
      x: MARGIN,
      y,
      width: innerW,
      height: h,
      rotation: 0,
      locked: false,
      visible: true,
      borderWidth: 3,
      borderColor: "#111111",
    };
    layers.push(panel);
    if (p.caption?.trim()) {
      layers.push({
        id: layerId("caption"),
        type: "text",
        name: `컷 ${idx + 1} 내레이션`,
        x: MARGIN + 16,
        y: y + 16,
        width: Math.min(420, innerW - 32),
        height: 60,
        rotation: 0,
        locked: false,
        visible: true,
        text: p.caption.trim(),
        fontSize: 18,
        fontWeight: "bold",
        fill: "#111111",
        align: "left",
        background: "#FFF7D6",
      } satisfies TextLayer);
    }
    (p.dialogue ?? []).slice(0, 4).forEach((d, i) => {
      const left = i % 2 === 0;
      const bw = 300;
      const bx = left ? MARGIN + 24 : MARGIN + innerW - bw - 24;
      const by = y + (p.caption?.trim() ? 96 : 24) + Math.floor(i / 2) * 150 + (left ? 0 : 50);
      layers.push({
        id: layerId("bubble"),
        type: "bubble",
        name: `컷 ${idx + 1} 말풍선 ${i + 1}`,
        x: bx,
        y: by,
        width: bw,
        height: 110,
        rotation: 0,
        locked: false,
        visible: true,
        text: d.text,
        shape: /!|！/.test(d.text) ? "shout" : "round",
        tailX: left ? 60 : bw - 60,
        tailY: 150,
        fontSize: 20,
        fill: "#FFFFFF",
        stroke: "#111111",
        textColor: "#111111",
      } satisfies BubbleLayer);
    });
    y += h + GAP;
  });

  const footerTop = y;
  if (input.basics.basedOnRealAccident) {
    layers.push({
      id: layerId("notice"),
      type: "text",
      name: "실제 재해 기반 안내문",
      x: MARGIN,
      y,
      width: innerW,
      height: 50,
      rotation: 0,
      locked: false,
      visible: true,
      text: REAL_ACCIDENT_NOTICE,
      fontSize: 15,
      fontWeight: "normal",
      fill: "#374151",
      align: "center",
      background: "#F3F4F6",
    } satisfies TextLayer);
    y += 70;
  }
  if (input.footerText) {
    layers.push({
      id: layerId("footer"),
      type: "text",
      name: "하단 문구",
      x: MARGIN,
      y,
      width: innerW,
      height: 40,
      rotation: 0,
      locked: false,
      visible: true,
      text: input.footerText,
      fontSize: 16,
      fontWeight: "normal",
      fill: "#4B5563",
      align: "center",
      background: "",
    } satisfies TextLayer);
    y += 50;
  }
  if (input.logo) {
    layers.push({ id: layerId("logo"), type: "logo", name: "회사 로고(원본)", x: CANVAS_WIDTH / 2 - 80, y, width: 160, height: 60, rotation: 0, locked: false, visible: true, path: input.logo.path, url: input.logo.url });
    y += 80;
  }
  return { width: CANVAS_WIDTH, height: Math.max(y + MARGIN, footerTop + MARGIN), background: "#FFFFFF", layers };
}

/** 웹툰 배치 템플릿(4·6·8·12컷, 세로형) */
export const WEBTOON_LAYOUTS = [
  { key: "vertical", label: "세로형 웹툰(1열, 스크롤)", columns: 1, sample: 4 },
  { key: "grid4", label: "4컷 만화(2열)", columns: 2, sample: 4 },
  { key: "grid6", label: "6컷(2열)", columns: 2, sample: 6 },
  { key: "grid8", label: "8컷(2열)", columns: 2, sample: 8 },
  { key: "grid12", label: "12컷(3열)", columns: 3, sample: 12 },
] as const;
export type WebtoonLayoutKey = (typeof WEBTOON_LAYOUTS)[number]["key"];

/**
 * 격자형 배치(여러 컷을 한 화면에). 대사는 컷마다 첫 말풍선만 작게 배치하고 나머지는 편집기에서 추가한다.
 */
export function buildGridLayout(input: Parameters<typeof buildAutoLayout>[0] & { columns: number }): EditorDoc {
  const cols = Math.max(1, Math.min(4, input.columns));
  if (cols === 1) return buildAutoLayout(input);
  const auto = buildAutoLayout({ ...input, panels: [] });
  const title = auto.layers.find((l) => l.name === "제목")!;
  const footer = auto.layers.filter((l) => l !== title);
  const footerTop = Math.min(...footer.map((l) => l.y), auto.height - MARGIN);
  const gap = 24;
  const innerW = CANVAS_WIDTH - MARGIN * 2;
  const cellW = Math.floor((innerW - gap * (cols - 1)) / cols);
  const aspect = input.basics.format === "horizontal" ? 1024 / 1536 : input.basics.format === "square" ? 1 : 1536 / 1024;
  const cellH = Math.round(cellW * aspect);
  const layers: EditorLayer[] = [title];
  input.panels.forEach((p, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = MARGIN + col * (cellW + gap);
    const y = HEADER + row * (cellH + gap);
    layers.push({ id: layerId("panel"), type: "panel", name: `컷 ${idx + 1}`, slot: `panel:${idx}`, panelId: p.id, x, y, width: cellW, height: cellH, rotation: 0, locked: false, visible: true, borderWidth: 3, borderColor: "#111111" });
    const d = p.dialogue?.[0];
    if (d?.text) {
      const bw = Math.round(cellW * 0.8);
      layers.push({ id: layerId("bubble"), type: "bubble", name: `컷 ${idx + 1} 말풍선 1`, x: x + (cellW - bw) / 2, y: y + 12, width: bw, height: Math.round(cellW * 0.32), rotation: 0, locked: false, visible: true, text: d.text, shape: /!|！/.test(d.text) ? "shout" : "round", tailX: bw * 0.3, tailY: Math.round(cellW * 0.45), fontSize: cols >= 3 ? 13 : 16, fill: "#FFFFFF", stroke: "#111111", textColor: "#111111" } satisfies BubbleLayer);
    }
  });
  const rows = Math.ceil(input.panels.length / cols);
  const gridBottom = HEADER + rows * (cellH + gap) - gap + GAP;
  const shift = gridBottom - footerTop;
  for (const l of footer) layers.push({ ...l, y: l.y + shift });
  return { width: CANVAS_WIDTH, height: auto.height + shift, background: "#FFFFFF", layers };
}

/** 인쇄 해상도(DPI) 계산: 픽셀 너비 / 용지 너비(인치) */
export function printDpi(pixelWidth: number, paperWidthMm: number) {
  return Math.round(pixelWidth / (paperWidthMm / 25.4));
}

/** 세로로 긴 캔버스를 페이지 높이 단위로 분할한 영역 목록 */
export function pageSlices(totalHeight: number, pageHeight: number): { y: number; height: number }[] {
  const out: { y: number; height: number }[] = [];
  for (let y = 0; y < totalHeight; y += pageHeight) out.push({ y, height: Math.min(pageHeight, totalHeight - y) });
  return out;
}
