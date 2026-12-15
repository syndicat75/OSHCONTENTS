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
