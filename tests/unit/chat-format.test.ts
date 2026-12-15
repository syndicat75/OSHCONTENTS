import { describe, expect, it } from "vitest";
import { envApiMode, envChatJsonMode, schemaInstructions, stripCodeFence } from "@/lib/ai/chat-format";

describe("Chat Completions 호환", () => {
  it("OPENAI_API_MODE: 기본 responses, chat 계열 값은 chat", () => {
    expect(envApiMode({})).toBe("responses");
    expect(envApiMode({ OPENAI_API_MODE: "responses" })).toBe("responses");
    expect(envApiMode({ OPENAI_API_MODE: " Chat " })).toBe("chat");
    expect(envApiMode({ OPENAI_API_MODE: "chat_completions" })).toBe("chat");
    expect(envApiMode({ OPENAI_API_MODE: "unknown" })).toBe("responses");
  });

  it("OPENAI_CHAT_JSON_MODE: 기본 json_schema, 허용 값만 인정", () => {
    expect(envChatJsonMode({})).toBe("json_schema");
    expect(envChatJsonMode({ OPENAI_CHAT_JSON_MODE: "JSON_OBJECT" })).toBe("json_object");
    expect(envChatJsonMode({ OPENAI_CHAT_JSON_MODE: "prompt" })).toBe("prompt");
    expect(envChatJsonMode({ OPENAI_CHAT_JSON_MODE: "xml" })).toBe("json_schema");
  });

  it("지시문에 스키마 이름과 내용을 덧붙임", () => {
    const s = schemaInstructions("요약하세요.", { name: "source_analysis", schema: { type: "object", properties: { a: { type: "string" } } } });
    expect(s.startsWith("요약하세요.")).toBe(true);
    expect(s).toContain('JSON 스키마("source_analysis")');
    expect(s).toContain('"properties":{"a":{"type":"string"}}');
  });

  it("응답 전체를 감싼 코드 블록만 제거", () => {
    expect(stripCodeFence('```json\n{"a":1}\n```')).toBe('{"a":1}');
    expect(stripCodeFence('```\n{"a":1}```')).toBe('{"a":1}');
    expect(stripCodeFence('  {"a":"```x```"}  ')).toBe('{"a":"```x```"}');
    expect(stripCodeFence("설명\n```json\n{}\n```")).toBe("설명\n```json\n{}\n```");
  });
});
