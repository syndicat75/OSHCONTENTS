import "server-only";
import fs from "node:fs";
import { ApiError } from "./api";
import { updateEnvText } from "@/lib/config/env-file";
import { envApiMode } from "@/lib/ai/chat-format";

/**
 * 로컬 설치판 전용: AI 서비스 연결값을 이 PC의 설정 파일(config.env)에 저장하고 즉시 적용한다.
 * - 실행기(local/launcher.mjs)가 SCS_CONFIG_FILE로 파일 위치를 알려 줄 때만 동작한다.
 * - API 키는 파일과 서버 메모리에만 있고 화면(클라이언트)으로 돌려보내지 않는다.
 */
export const AI_CONNECTION_KEYS = ["OPENAI_BASE_URL", "OPENAI_API_KEY", "OPENAI_TEXT_MODEL", "OPENAI_IMAGE_MODEL", "OPENAI_API_MODE"] as const;
export type AiConnectionKey = (typeof AI_CONNECTION_KEYS)[number];

export function localConfigFile(): string | null {
  const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  if (process.env.LOCAL_MODE !== "1" || !emulator) return null;
  return process.env.SCS_CONFIG_FILE || null;
}

export function requireLocalConfigFile(): string {
  const f = localConfigFile();
  if (!f) {
    throw new ApiError(
      404,
      "LOCAL_CONFIG_UNAVAILABLE",
      "이 기능은 로컬 설치판에서만 사용할 수 있습니다.",
      "설치판은 바탕화면 아이콘으로 실행하세요. 개발 환경에서는 .env.local에 값을 넣고 서버를 다시 시작합니다.",
    );
  }
  return f;
}

export function writeAiConnection(values: Partial<Record<AiConnectionKey, string>>) {
  const file = requireLocalConfigFile();
  for (const v of Object.values(values)) {
    if (v !== undefined && /[\r\n]/.test(v)) throw new ApiError(400, "INVALID_VALUE", "값에 줄바꿈을 넣을 수 없습니다.");
  }
  // turbopackIgnore: 실행 시점의 경로이므로 빌드 시 파일 추적 대상에서 제외
  const before = fs.existsSync(/* turbopackIgnore: true */ file) ? fs.readFileSync(/* turbopackIgnore: true */ file, "utf8") : "";
  const tmp = `${file}.tmp`;
  fs.writeFileSync(/* turbopackIgnore: true */ tmp, updateEnvText(before, values), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(/* turbopackIgnore: true */ tmp, /* turbopackIgnore: true */ file);
  // 다시 시작하지 않아도 바로 적용
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined) continue;
    if (v === "") delete process.env[k];
    else process.env[k] = v;
  }
}

export function readAiConnection() {
  return {
    available: Boolean(localConfigFile()),
    baseUrl: process.env.OPENAI_BASE_URL ?? "",
    apiKeyConfigured: Boolean(process.env.OPENAI_API_KEY),
    textModel: process.env.OPENAI_TEXT_MODEL ?? "",
    imageModel: process.env.OPENAI_IMAGE_MODEL ?? "",
    apiMode: envApiMode(),
  };
}
