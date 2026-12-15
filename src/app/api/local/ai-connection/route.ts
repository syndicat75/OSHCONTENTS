import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { writeAudit } from "@/server/audit";
import { readAiConnection, writeAiConnection } from "@/server/local-config";

/** 로컬 설치판의 AI 서비스 연결 상태(API 키 값은 반환하지 않음, 설정 여부만) */
export const GET = handler(async (req: Request) => {
  await requirePermission(req, "settings.manage");
  return NextResponse.json(readAiConnection());
});

const modelName = z.string().trim().max(100).regex(/^[\w.\-:/]*$/, "모델명에 허용되지 않는 문자가 있습니다.");
const Body = z.object({
  baseUrl: z.union([z.literal(""), z.url({ protocol: /^https?$/, error: "주소는 http:// 또는 https://로 시작해야 합니다." }).max(500)]),
  /** 비우면 기존 키 유지 */
  apiKey: z.string().trim().max(500).regex(/^[\x21-\x7e]*$/, "API 키에 공백이나 허용되지 않는 문자가 있습니다.").optional(),
  textModel: modelName,
  imageModel: modelName,
  apiMode: z.enum(["responses", "chat"]),
});

/** 로컬 설치판: 화면에서 입력한 AI 연결값을 이 PC의 config.env에 저장하고 즉시 적용(최고관리자 전용) */
export const PUT = handler(async (req: Request) => {
  const s = await requirePermission(req, "settings.manage");
  const b = Body.parse(await readJson(req));
  writeAiConnection({
    OPENAI_BASE_URL: b.baseUrl.replace(/\/+$/, ""),
    ...(b.apiKey ? { OPENAI_API_KEY: b.apiKey } : {}),
    OPENAI_TEXT_MODEL: b.textModel,
    OPENAI_IMAGE_MODEL: b.imageModel,
    OPENAI_API_MODE: b.apiMode,
  });
  await writeAudit(s, "settings.aiConnection", { type: "settings", id: s.orgId }, {
    baseUrlSet: Boolean(b.baseUrl),
    apiKeyChanged: Boolean(b.apiKey),
    textModel: b.textModel,
    imageModel: b.imageModel,
    apiMode: b.apiMode,
  });
  return NextResponse.json(readAiConnection());
});
