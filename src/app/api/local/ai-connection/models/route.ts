import { NextResponse } from "next/server";
import { z } from "zod";
import OpenAI from "openai";
import { ApiError, handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { requireLocalConfigFile } from "@/server/local-config";
import { classifyModel } from "@/lib/ai/presets";

const Body = z.object({
  baseUrl: z.union([z.literal(""), z.url({ protocol: /^https?$/ }).max(500)]).optional(),
  /** 비우면 저장된 키 사용 */
  apiKey: z.string().trim().max(500).optional(),
});

/**
 * 로컬 설치판: AI 서비스의 모델 목록(GET /models) 조회. 생성 호출이 아니므로 토큰 비용이 들지 않는다.
 * 사용자가 [모델 목록 불러오기]를 누를 때만 실행한다.
 */
export const POST = handler(async (req: Request) => {
  await requirePermission(req, "settings.manage");
  requireLocalConfigFile();
  const b = Body.parse(await readJson(req));
  const apiKey = b.apiKey || process.env.OPENAI_API_KEY;
  // 주소를 비우면 OpenAI 공식 서버(api.openai.com)
  const baseURL = (b.baseUrl ?? process.env.OPENAI_BASE_URL ?? "").replace(/\/+$/, "") || undefined;
  if (!apiKey) throw new ApiError(400, "API_KEY_REQUIRED", "API 키를 입력하세요.");
  try {
    const api = new OpenAI({ apiKey, baseURL, timeout: 15_000, maxRetries: 0 });
    const ids: string[] = [];
    const text = new Set<string>();
    const image = new Set<string>();
    for await (const m of api.models.list()) {
      if (typeof m?.id !== "string") continue;
      ids.push(m.id);
      // 서비스가 output_modalities를 주면 그것으로, 없으면 이름으로 텍스트·이미지 모델을 구분
      const kind = classifyModel(m.id, (m as unknown as { output_modalities?: unknown }).output_modalities);
      if (kind.text) text.add(m.id);
      if (kind.image) image.add(m.id);
      if (ids.length >= 500) break;
    }
    return NextResponse.json({ models: [...new Set(ids)].sort(), textModels: [...text].sort(), imageModels: [...image].sort() });
  } catch (e) {
    const status = (e as { status?: number }).status;
    const message = e instanceof Error ? e.message : String(e);
    throw new ApiError(
      502,
      "MODEL_LIST_FAILED",
      `모델 목록을 불러오지 못했습니다${status ? `(${status})` : ""}: ${message}`,
      status === 401 || status === 403
        ? baseURL
          ? "API 키가 맞는지, 이 키로 해당 서비스를 쓸 권한이 있는지 확인하세요."
          : "주소를 비우면 OpenAI 공식 서버로 연결합니다. OpenAI 키(sk-로 시작)가 아니면 키를 발급한 서비스의 API 주소를 입력하세요."
        : status === 404
          ? "주소를 확인하세요(보통 /v1로 끝남). 서비스가 모델 목록 기능을 제공하지 않으면 모델 이름을 직접 입력하세요."
          : status
            ? "잠시 후 다시 시도하거나 모델 이름을 직접 입력하세요."
            : "주소에 접속할 수 없습니다. 주소 오타, 회사 VPN·사내망 연결, 방화벽을 확인하세요.",
    );
  }
});
