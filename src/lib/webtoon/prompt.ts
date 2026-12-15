import {
  CAMERA_SHOTS,
  PANEL_FORMATS,
  WEBTOON_STYLES,
  type Character,
  type LibraryAsset,
  type StoryPanel,
  type WebtoonBasics,
  type WebtoonPanel,
} from "@/lib/domain/webtoon";

const CAMERA_EN: Record<string, string> = {
  wide: "wide establishing shot",
  full: "full body shot",
  medium: "medium shot",
  closeup: "close-up shot",
  over: "over-the-shoulder shot",
  top: "high angle shot from above",
  low: "low angle shot from below",
};

/** 이미지 생성 시 항상 붙는 정책 문장 (텍스트는 편집기에서 별도 레이어로 넣는다) */
export const IMAGE_POLICY =
  "Do not draw any text, letters, numbers, speech bubbles, captions, logos or watermarks in the image. " +
  "Depict personal protective equipment, machinery and work procedures accurately and realistically for Korean industrial sites. " +
  "No gore or graphic injury; show danger through situation and expression only.";

export function characterDescriptor(c: Pick<Character, "name" | "referencePrompt" | "appearance" | "outfit" | "ppe">): string {
  const parts = [c.referencePrompt.trim() || c.appearance.trim(), c.outfit.trim() && `outfit: ${c.outfit.trim()}`, c.ppe.trim() && `PPE: ${c.ppe.trim()}`].filter(Boolean);
  return `${c.name} (${parts.join("; ") || "consistent design"})`;
}

/**
 * 컷별 이미지 프롬프트 자동 구성 (순수 함수).
 * 그림체 + 화면 비율 + 장면 + 카메라 + 등장 캐릭터 고정 설명 + 배경 + 안전 정확성·텍스트 금지 정책
 */
export function buildPanelPrompt(input: {
  basics: Pick<WebtoonBasics, "style" | "format" | "tone">;
  panel: Pick<WebtoonPanel, "scene" | "action" | "camera" | "characterIds" | "backgroundId">;
  characters: Pick<Character, "id" | "name" | "referencePrompt" | "appearance" | "outfit" | "ppe">[];
  backgrounds: Pick<LibraryAsset, "id" | "name" | "description">[];
}): string {
  const { basics, panel } = input;
  const style = WEBTOON_STYLES.find((s) => s.value === basics.style)?.prompt ?? basics.style;
  const format = PANEL_FORMATS.find((f) => f.value === basics.format);
  const orientation = format?.value === "horizontal" ? "landscape" : format?.value === "square" ? "square" : "portrait";
  const chars = panel.characterIds.map((id) => input.characters.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => Boolean(c));
  const bg = panel.backgroundId ? input.backgrounds.find((b) => b.id === panel.backgroundId) : undefined;

  const lines = [
    `Single ${orientation} comic panel. Art style: ${style}.${basics.tone ? ` Mood: ${basics.tone}.` : ""}`,
    `Scene: ${panel.scene.trim()}${panel.action.trim() ? ` Action: ${panel.action.trim()}` : ""}`,
    panel.camera && `Camera: ${CAMERA_EN[panel.camera] ?? panel.camera}.`,
    chars.length > 0 && `Characters (keep exactly the same design as the reference images): ${chars.map(characterDescriptor).join(" | ")}.`,
    bg && `Background: ${bg.name}${bg.description ? ` — ${bg.description}` : ""}.`,
    IMAGE_POLICY,
  ].filter(Boolean);
  return lines.join("\n");
}

export function cameraLabel(v: string) {
  return CAMERA_SHOTS.find((c) => c.value === v)?.label ?? v;
}

/** 스토리 컷 → 콘티 컷 초안 변환. 등장인물 이름을 캐릭터 라이브러리 ID로 매칭한다. */
export function storyPanelToDraft(
  sp: StoryPanel,
  characters: Pick<Character, "id" | "name">[],
  backgrounds: Pick<LibraryAsset, "id" | "name">[],
): Pick<WebtoonPanel, "scene" | "action" | "camera" | "characterIds" | "backgroundId" | "dialogue" | "caption"> {
  const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();
  const characterIds = characters.filter((c) => sp.characters.some((n) => norm(n).includes(norm(c.name)) || norm(c.name).includes(norm(n)))).map((c) => c.id);
  const bg = backgrounds.find((b) => sp.background && (norm(sp.background).includes(norm(b.name)) || norm(b.name).includes(norm(sp.background))));
  const camera = CAMERA_SHOTS.some((c) => c.value === sp.camera) ? sp.camera : "medium";
  return {
    scene: sp.scene,
    action: sp.action,
    camera,
    characterIds,
    backgroundId: bg?.id ?? null,
    dialogue: sp.dialogue.filter((d) => d.text.trim()),
    caption: sp.caption,
  };
}
