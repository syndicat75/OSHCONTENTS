import "server-only";
import { createHash } from "node:crypto";
import OpenAI from "openai";
import { ApiError } from "../api";
import { getSettings, resolveModels } from "../settings";
import { assertBudget, acquireJob, completeJob, failJob } from "./guard";
import { recordUsage } from "./usage";
import { estimateTokens, textCostUsd } from "@/lib/ai/cost";
import type { Session } from "../auth";

let client: OpenAI | null = null;

export function isOpenAiConfigured() {
  return Boolean(process.env.OPENAI_API_KEY);
}

export function openai(): OpenAI {
  if (!process.env.OPENAI_API_KEY) {
    throw new ApiError(
      503,
      "OPENAI_NOT_CONFIGURED",
      "OpenAI API Key가 설정되지 않았습니다.",
      process.env.LOCAL_MODE === "1"
        ? "시작 메뉴 [설정 열기]로 config.env를 열어 OPENAI_BASE_URL(사내 AI 서비스 주소)·OPENAI_API_KEY·OPENAI_TEXT_MODEL을 입력하고 앱을 다시 시작하세요."
        : "서버 환경변수 OPENAI_API_KEY를 설정하세요(.env.local 등 서버 환경변수). 클라이언트에는 절대 노출하지 마세요.",
    );
  }
  if (!client) {
    client = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
      organization: process.env.OPENAI_ORG_ID || undefined,
      // 선택: 사내 프록시 또는 테스트용 모의 서버. 비워 두면 OpenAI 공식 엔드포인트 사용
      baseURL: process.env.OPENAI_BASE_URL || undefined,
    });
  }
  return client;
}

export function openAiErrorHint(status: number | undefined) {
  return status === 401
    ? "OPENAI_API_KEY가 올바른지 확인하세요."
    : status === 404
      ? "설정된 모델명이 존재하는지 OpenAI 문서에서 확인하세요."
      : status === 400
        ? "모델이 이 요청 형식(크기·품질·참조 이미지·마스크 등)을 지원하는지 OpenAI 문서에서 확인하세요."
        : status === 429
          ? "요청 한도 또는 크레딧을 확인하세요."
          : "잠시 후 다시 시도하세요.";
}

/** 이미지 입력 1장당 추정 토큰(실제 사용량은 응답 usage로 기록) */
export const IMAGE_INPUT_TOKENS = 1600;

export interface TextGenerationResult {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  cached: boolean;
  jobId: string;
}

/**
 * 텍스트 생성 공통 진입점.
 * 순서: 모델 확인 → 예상 비용 산출 → 월 한도 확인 → 중복 실행 방지 → 호출 → 사용량 기록
 */
export async function generateText(
  session: Session,
  opts: {
    feature: string;
    instructions: string;
    input: string;
    maxOutputTokens: number;
    projectId?: string | null;
    force?: boolean;
    /** 구조화 출력(JSON Schema, strict). 지정 시 text는 JSON 문자열 */
    jsonSchema?: { name: string; schema: Record<string, unknown> };
    /** 이미지 입력(data URL, 검토용). 이미지 1장당 입력 토큰을 보수적으로 추정해 비용에 반영 */
    images?: string[];
  },
): Promise<TextGenerationResult> {
  const settings = await getSettings(session.orgId);
  const { textModel } = resolveModels(settings);
  if (!textModel) {
    throw new ApiError(503, "MODEL_NOT_CONFIGURED", "텍스트 생성 모델이 설정되지 않았습니다.", "환경변수 OPENAI_TEXT_MODEL 또는 [환경설정 → AI 모델]에서 모델명을 지정하세요.");
  }
  const api = openai();

  const images = opts.images ?? [];
  const estInput = estimateTokens(opts.instructions + opts.input) + images.length * IMAGE_INPUT_TOKENS;
  const estimate = textCostUsd(estInput, opts.maxOutputTokens, settings.cost.pricing);
  await assertBudget(session.orgId, settings, estimate);

  const job = await acquireJob({
    orgId: session.orgId,
    uid: session.uid,
    kind: `text:${opts.feature}`,
    payload: {
      model: textModel,
      instructions: opts.instructions,
      input: opts.input,
      max: opts.maxOutputTokens,
      schema: opts.jsonSchema?.name ?? null,
      images: images.length ? createHash("sha256").update(images.join("|")).digest("hex") : null,
    },
    projectId: opts.projectId,
    force: opts.force,
  });
  if (job.cachedResult) {
    return { ...(job.cachedResult as TextGenerationResult), cached: true, jobId: job.id };
  }

  try {
    const res = await api.responses.create({
      model: textModel,
      instructions: opts.instructions,
      input: images.length
        ? [
            {
              role: "user" as const,
              content: [
                { type: "input_text" as const, text: opts.input },
                ...images.map((url) => ({ type: "input_image" as const, image_url: url, detail: "auto" as const })),
              ],
            },
          ]
        : opts.input,
      max_output_tokens: opts.maxOutputTokens,
      ...(opts.jsonSchema
        ? { text: { format: { type: "json_schema" as const, name: opts.jsonSchema.name, schema: opts.jsonSchema.schema, strict: true } } }
        : {}),
    });
    const inputTokens = res.usage?.input_tokens ?? estInput;
    const outputTokens = res.usage?.output_tokens ?? 0;
    const cost = textCostUsd(inputTokens, outputTokens, settings.cost.pricing);
    await recordUsage({
      orgId: session.orgId,
      uid: session.uid,
      projectId: opts.projectId ?? null,
      feature: opts.feature,
      kind: "text",
      model: res.model ?? textModel,
      inputTokens,
      outputTokens,
      estimatedCostUsd: cost,
      costBasis: res.usage ? "measured" : "estimated",
      requestId: res.id,
      jobId: job.id,
      success: true,
    });
    // 토큰은 이미 소비되었으므로 사용량을 기록한 뒤 오류 처리
    if (res.status === "incomplete") {
      throw new ApiError(
        502,
        "OPENAI_INCOMPLETE",
        `AI 응답이 중간에 끊겼습니다(${res.incomplete_details?.reason ?? "unknown"}).`,
        "컷 수를 줄이거나 다시 시도하세요. 최대 출력 토큰 한도에 도달했을 수 있습니다.",
      );
    }
    const result: TextGenerationResult = {
      text: res.output_text ?? "",
      model: res.model ?? textModel,
      inputTokens,
      outputTokens,
      estimatedCostUsd: cost,
      cached: false,
      jobId: job.id,
    };
    await completeJob(job.id, result);
    return result;
  } catch (e) {
    const status = (e as { status?: number }).status;
    const message = e instanceof Error ? e.message : String(e);
    await failJob(job.id, { code: String(status ?? "ERROR"), message });
    await recordUsage({
      orgId: session.orgId,
      uid: session.uid,
      projectId: opts.projectId ?? null,
      feature: opts.feature,
      kind: "text",
      model: textModel,
      estimatedCostUsd: 0,
      costBasis: "estimated",
      jobId: job.id,
      success: false,
      errorCode: String(status ?? "ERROR"),
    });
    if (e instanceof ApiError) throw e;
    throw new ApiError(
      502,
      "OPENAI_ERROR",
      `OpenAI API 호출에 실패했습니다: ${message}`,
      openAiErrorHint(status),
    );
  }
}
