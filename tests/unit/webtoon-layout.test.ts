import { describe, expect, it } from "vitest";
import { buildAutoLayout, CANVAS_WIDTH, pageSlices, printDpi, REAL_ACCIDENT_NOTICE } from "@/lib/webtoon/layout";
import type { WebtoonPanel } from "@/lib/domain/webtoon";

const panel = (id: string, extra: Partial<WebtoonPanel> = {}) =>
  ({ id, order: 0, scene: "", action: "", camera: "", characterIds: [], backgroundId: null, dialogue: [], caption: "", prompt: "", images: [], currentImageId: null, ...extra }) as unknown as WebtoonPanel;

describe("buildAutoLayout", () => {
  it("컷 순서대로 세로 배치하고 말풍선·내레이션·안내문·로고 레이어를 만든다", () => {
    const doc = buildAutoLayout({
      basics: { title: "후진 사고", series: "안전툰", episodeNo: 3, format: "vertical", basedOnRealAccident: true },
      panels: [
        panel("a", { caption: "출하장 아침", dialogue: [{ speaker: "A", text: "후진합니다" }, { speaker: "B", text: "멈춰!" }] }),
        panel("b", { images: [{ id: "i1", width: 1536, height: 1024 } as never], currentImageId: "i1" }),
      ],
      logo: { path: "orgs/x/brands/b/logo.png", url: "u" },
      footerText: "OO레미콘 안전보건팀",
    });
    const panels = doc.layers.filter((l) => l.type === "panel");
    expect(panels).toHaveLength(2);
    expect(panels[1].y).toBeGreaterThan(panels[0].y + panels[0].height);
    // 가로형 이미지 비율 반영
    expect(Math.round(panels[1].height / panels[1].width * 100)).toBe(67);
    expect(doc.layers.filter((l) => l.type === "bubble")).toHaveLength(2);
    expect(doc.layers.find((l) => l.type === "bubble" && l.text === "멈춰!")).toMatchObject({ shape: "shout" });
    expect(doc.layers.some((l) => l.type === "text" && l.text === REAL_ACCIDENT_NOTICE)).toBe(true);
    expect(doc.layers.some((l) => l.type === "logo")).toBe(true);
    expect(doc.width).toBe(CANVAS_WIDTH);
    expect(doc.height).toBeGreaterThan(panels[1].y + panels[1].height);
    expect(new Set(doc.layers.map((l) => l.id)).size).toBe(doc.layers.length);
  });
});

describe("print helpers", () => {
  it("A4(210mm) 300DPI에는 약 2480px 필요", () => {
    expect(printDpi(2480, 210)).toBe(300);
    expect(printDpi(800, 210)).toBeLessThan(100);
  });
  it("페이지 분할", () => {
    expect(pageSlices(2500, 1000)).toEqual([{ y: 0, height: 1000 }, { y: 1000, height: 1000 }, { y: 2000, height: 500 }]);
  });
});
