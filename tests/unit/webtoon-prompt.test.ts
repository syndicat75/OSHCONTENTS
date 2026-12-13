import { describe, expect, it } from "vitest";
import { buildPanelPrompt, IMAGE_POLICY, storyPanelToDraft } from "@/lib/webtoon/prompt";

const characters = [
  { id: "c1", name: "김안전", referencePrompt: "Korean man in his 40s, short black hair, round glasses", appearance: "", outfit: "navy work uniform", ppe: "white hard hat, safety shoes" },
  { id: "c2", name: "박신입", referencePrompt: "", appearance: "young woman with ponytail", outfit: "", ppe: "" },
];
const backgrounds = [{ id: "b1", name: "레미콘 공장", description: "batching plant with mixer trucks" }];

describe("buildPanelPrompt", () => {
  it("그림체·장면·카메라·캐릭터 고정 설명·배경·정책을 포함한다", () => {
    const p = buildPanelPrompt({
      basics: { style: "eduSoft", format: "vertical", tone: "긴장감" },
      panel: { scene: "믹서트럭이 후진한다", action: "근로자가 뒤에 서 있다", camera: "wide", characterIds: ["c1", "c2"], backgroundId: "b1" },
      characters,
      backgrounds,
    });
    expect(p).toContain("portrait");
    expect(p).toContain("Korean educational webtoon");
    expect(p).toContain("wide establishing shot");
    expect(p).toContain("김안전 (Korean man in his 40s");
    expect(p).toContain("PPE: white hard hat");
    expect(p).toContain("박신입 (young woman with ponytail)");
    expect(p).toContain("레미콘 공장 — batching plant");
    expect(p).toContain(IMAGE_POLICY);
  });

  it("존재하지 않는 캐릭터·배경 ID는 무시한다", () => {
    const p = buildPanelPrompt({
      basics: { style: "monoPen", format: "square", tone: "" },
      panel: { scene: "회의", action: "", camera: "", characterIds: ["x"], backgroundId: "y" },
      characters,
      backgrounds,
    });
    expect(p).toContain("square");
    expect(p).not.toContain("Characters");
    expect(p).not.toContain("Background:");
  });
});

describe("storyPanelToDraft", () => {
  it("이름으로 캐릭터·배경을 매칭하고 빈 대사를 제거한다", () => {
    const d = storyPanelToDraft(
      { scene: "s", action: "a", camera: "closeup", characters: ["김안전 반장"], background: "레미콘공장 출하장", dialogue: [{ speaker: "김안전", text: "멈춰!" }, { speaker: "x", text: " " }], caption: "" },
      characters,
      backgrounds,
    );
    expect(d.characterIds).toEqual(["c1"]);
    expect(d.backgroundId).toBe("b1"); // 공백을 무시하고 포함 관계로 매칭
    expect(d.dialogue).toHaveLength(1);
    expect(d.camera).toBe("closeup");
  });
});
