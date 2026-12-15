import { describe, expect, it } from "vitest";
import { AI_CONNECTION_PRESETS, presetForKey, presetForUrl } from "@/lib/ai/presets";

describe("AI 연결 빠른 설정", () => {
  it("유진GPT 키(sk-br-)는 유진GPT 주소·Chat Completions로", () => {
    const p = presetForKey("  sk-br-v1-abcdef ");
    expect(p?.id).toBe("eugene");
    expect(p?.baseUrl).toMatch(/^https:\/\/.+\/v1$/);
    expect(p?.apiMode).toBe("chat");
  });
  it("Gemini 키는 Gemini 호환 주소, 그 외 키는 자동 설정 없음", () => {
    expect(presetForKey("AIzaXYZ")?.id).toBe("gemini");
    expect(presetForKey("sk-proj-abc")).toBeUndefined();
    expect(presetForKey("sk-or-v1-abc")).toBeUndefined();
    expect(presetForKey("")).toBeUndefined();
  });
  it("주소로 적용된 설정 찾기(끝 슬래시 무시), 모델명은 프리셋에 넣지 않음", () => {
    expect(presetForUrl("")?.id).toBe("openai");
    expect(presetForUrl("https://api.bizrouter.ai/v1/")?.id).toBe("eugene");
    expect(presetForUrl("https://example.com/v1")).toBeUndefined();
    for (const p of AI_CONNECTION_PRESETS) expect(Object.keys(p)).not.toContain("model");
  });
});

import { classifyModel } from "@/lib/ai/presets";
describe("모델 종류 구분", () => {
  it("이미지를 출력하는 모델은 텍스트 칸에서 제외", () => {
    expect(classifyModel("openai/gpt-image-2.6-sunburst", ["image", "text"])).toEqual({ text: false, image: true });
    expect(classifyModel("openai/gpt-5-mini", ["text"])).toEqual({ text: true, image: false });
  });
  it("정보가 없으면 이름으로 추정, 임베딩·음성 모델은 텍스트 칸에서 제외", () => {
    expect(classifyModel("gpt-image-1-mini")).toEqual({ text: false, image: true });
    expect(classifyModel("gpt-5-mini")).toEqual({ text: true, image: false });
    expect(classifyModel("text-embedding-3-small").text).toBe(false);
    expect(classifyModel("whisper-1").text).toBe(false);
  });
});
