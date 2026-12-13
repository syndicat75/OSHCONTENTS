import { z } from "zod";
import { CAMERA_SHOTS } from "@/lib/domain/webtoon";

/* AI 구조화 출력 스키마 (OpenAI strict JSON Schema + 서버 측 zod 재검증) */

const str = { type: "string" } as const;
const strArr = { type: "array", items: str } as const;

export const ANALYSIS_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "hazards", "causes", "preventions", "keyMessage", "unverified"],
  properties: {
    summary: str,
    hazards: strArr,
    causes: strArr,
    preventions: strArr,
    keyMessage: str,
    unverified: strArr,
  },
} as const;

export const AnalysisSchema = z.object({
  summary: z.string().max(3000),
  hazards: z.array(z.string().max(300)).max(20),
  causes: z.array(z.string().max(300)).max(20),
  preventions: z.array(z.string().max(300)).max(20),
  keyMessage: z.string().max(500),
  unverified: z.array(z.string().max(300)).max(20),
});

const CAMERA_VALUES = CAMERA_SHOTS.map((c) => c.value) as [string, ...string[]];

export const STORY_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "logline", "synopsis", "lesson", "safetyPoints", "panels"],
  properties: {
    title: str,
    logline: str,
    synopsis: str,
    lesson: str,
    safetyPoints: strArr,
    panels: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["scene", "action", "camera", "characters", "background", "dialogue", "caption"],
        properties: {
          scene: str,
          action: str,
          camera: { type: "string", enum: CAMERA_VALUES },
          characters: strArr,
          background: str,
          dialogue: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["speaker", "text"],
              properties: { speaker: str, text: str },
            },
          },
          caption: str,
        },
      },
    },
  },
} as const;

export const StorySchema = z.object({
  title: z.string().max(200),
  logline: z.string().max(500),
  synopsis: z.string().max(5000),
  lesson: z.string().max(1000),
  safetyPoints: z.array(z.string().max(300)).max(20),
  panels: z
    .array(
      z.object({
        scene: z.string().max(1000),
        action: z.string().max(1000),
        camera: z.string().max(20),
        characters: z.array(z.string().max(60)).max(10),
        background: z.string().max(200),
        dialogue: z.array(z.object({ speaker: z.string().max(60), text: z.string().max(300) })).max(6),
        caption: z.string().max(500),
      }),
    )
    .min(1)
    .max(40),
});

export type StoryOutput = z.infer<typeof StorySchema>;

/** AI JSON 응답 파싱 (실패 시 원인 안내) */
export function parseJsonOutput<T>(text: string, schema: z.ZodType<T>): T {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("AI 응답이 올바른 JSON 형식이 아닙니다.");
  }
  return schema.parse(raw);
}
