import type { AiApiMode, ChatJsonMode } from "@/lib/domain/types";

/**
 * OpenAI 호환 서비스(사내 AI 등)의 Chat Completions 방식 지원용 순수 함수.
 * 환경변수 OPENAI_API_MODE: responses(기본) | chat
 * 환경변수 OPENAI_CHAT_JSON_MODE: json_schema(기본) | json_object | prompt
 */
export function envApiMode(env: Record<string, string | undefined> = process.env): AiApiMode {
  const v = (env.OPENAI_API_MODE ?? "").trim().toLowerCase();
  return v === "chat" || v === "chat_completions" || v === "chat-completions" ? "chat" : "responses";
}

export function envChatJsonMode(env: Record<string, string | undefined> = process.env): ChatJsonMode {
  const v = (env.OPENAI_CHAT_JSON_MODE ?? "").trim().toLowerCase();
  return v === "json_object" || v === "prompt" ? v : "json_schema";
}

/** 지시문에 JSON 스키마를 덧붙인다(Chat Completions에서 json_schema 응답 형식을 쓰지 못할 때) */
export function schemaInstructions(instructions: string, js: { name: string; schema: Record<string, unknown> }) {
  return `${instructions}

[출력 형식] 반드시 아래 JSON 스키마("${js.name}")를 따르는 JSON 객체 하나만 출력하세요. 설명 문장이나 코드 블록 표시(\`\`\`)를 붙이지 마세요.
${JSON.stringify(js.schema)}`;
}

/** 응답 전체를 감싼 코드 블록(```json … ```)만 제거한다 */
export function stripCodeFence(text: string) {
  const m = text.trim().match(/^```[a-zA-Z]*\s*\n([\s\S]*?)\n?```$/);
  return m ? m[1].trim() : text.trim();
}
