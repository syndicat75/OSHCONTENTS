import type { AiApiMode } from "@/lib/domain/types";

/**
 * 로컬 설치판 [AI 서비스 연결]의 빠른 설정.
 * 주소·호출 방식만 채우며 모델명은 넣지 않는다(모델은 [모델 목록 불러오기]로 서비스에서 받아 선택).
 * 사용자는 채워진 주소를 언제든 직접 고칠 수 있다.
 */
export interface AiConnectionPreset {
  id: "eugene" | "openai" | "gemini";
  label: string;
  /** 빈 문자열 = OpenAI 공식 서버 */
  baseUrl: string;
  apiMode: AiApiMode;
  /** 이 키 모양이면 주소가 비어 있을 때 이 설정을 자동 적용 */
  keyPattern?: RegExp;
  note: string;
}

export const AI_CONNECTION_PRESETS: AiConnectionPreset[] = [
  {
    id: "eugene",
    label: "유진GPT",
    // 사내 '스마트 법규관리' 앱이 유진GPT 키(sk-br-…)로 호출하는 OpenAI 호환 주소(BizRouter)
    baseUrl: "https://api.bizrouter.ai/v1",
    apiMode: "chat",
    keyPattern: /^sk-br-/i,
    note: "회사에서 받은 유진GPT API 키(sk-br-로 시작)만 넣으면 됩니다.",
  },
  { id: "openai", label: "OpenAI 공식", baseUrl: "", apiMode: "responses", note: "OpenAI에서 발급한 키(sk-proj- 등)를 넣으세요." },
  {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    apiMode: "chat",
    keyPattern: /^AIza/,
    note: "Google AI Studio 키(AIza로 시작). 무료 등급은 입력 내용이 Google 서비스 개선에 쓰일 수 있으니 사내자료·개인정보는 넣지 마세요. 이미지 생성은 유료 등급만 됩니다.",
  },
];

/** 키 모양으로 알맞은 빠른 설정 찾기(키 값은 이 PC 화면 안에서만 확인) */
export function presetForKey(apiKey: string): AiConnectionPreset | undefined {
  const k = apiKey.trim();
  if (!k) return undefined;
  return AI_CONNECTION_PRESETS.find((p) => p.keyPattern?.test(k));
}

/** 주소로 현재 적용된 빠른 설정 찾기 */
export function presetForUrl(baseUrl: string): AiConnectionPreset | undefined {
  const u = baseUrl.trim().replace(/\/+$/, "");
  return AI_CONNECTION_PRESETS.find((p) => p.baseUrl === u);
}

const IMAGE_NAME = /(gpt-image|dall-e|imagen|image|flux|stable-diffusion|seedream)/i;
const NON_CHAT_NAME = /(embed|tts|whisper|transcrib|moderation|audio|realtime|rerank|speech)/i;

/**
 * 모델 목록의 한 항목을 텍스트(글쓰기)·이미지 칸으로 분류한다.
 * 서비스가 output_modalities를 주면 그것을 쓰고, 이미지를 출력하는 모델은 텍스트 칸에서 뺀다
 * (이미지 모델은 설명 글도 함께 출력한다고 표시하는 경우가 많음). 정보가 없으면 이름으로 추정한다.
 */
export function classifyModel(id: string, outputModalities?: unknown): { text: boolean; image: boolean } {
  const out = Array.isArray(outputModalities) ? outputModalities.filter((x): x is string => typeof x === "string") : null;
  const image = out ? out.includes("image") : IMAGE_NAME.test(id);
  const text = !image && (out ? out.includes("text") : true) && !NON_CHAT_NAME.test(id);
  return { text, image };
}
