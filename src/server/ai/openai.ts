import "server-only";
import { createHash } from "node:crypto";
import OpenAI from "openai";
import { ApiError } from "../api";
import { getSettings, resolveApiMode, resolveModels } from "../settings";
import type { AiApiMode, ChatJsonMode } from "@/lib/domain/types";
import { schemaInstructions, stripCodeFence } from "@/lib/ai/chat-format";
import { assertBudget, acquireJob, completeJob, failJob } from "./guard";
import { recordUsage } from "./usage";
import { estimateTokens, textCostUsd } from "@/lib/ai/cost";
import type { Session } from "../auth";

let client: OpenAI | null = null;
let clientSig = "";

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
        ? "최고관리자가 [환경설정 → AI 모델 → AI 서비스 연결]에서 AI 서비스 주소와 API 키를 입력하고 모델을 골라 저장하세요."
        : "서버 환경변수 OPENAI_API_KEY를 설정하세요(.env.local 등 서버 환경변수). 클라이언트에는 절대 노출하지 마세요.",
    );
  }
  // 로컬 설치판은 화면에서 주소·키를 바꾸면 다시 시작하지 않고 적용되므로 값이 바뀌면 새로 만든다
  const sig = `${process.env.OPENAI_BASE_URL ?? ""}\n${process.env.OPENAI_API_KEY}`;
  if (!client || clientSig !== sig) {
    clientSig = sig;
    client = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
      organization: process.env.OPENAI_ORG_ID || undefined,
      // 선택: 사내 프록시 또는 테스트용 모의 서버. 비워 두면 OpenAI 공식 엔드포인트 사용
      baseURL: process.env.OPENAI_BASE_URL || undefined,
    });
  }
  return client;
}

export function openAiErrorHint(status: number | undefined, apiMode?: AiApiMode) {
  return status === 401
    ? "OPENAI_API_KEY가 올바른지 확인하세요."
    : status === 404
      ? apiMode === "responses"
        ? "모델명이 올바른지 확인하세요. 사내 AI 서비스라면 Responses API(/responses)를 지원하지 않을 수 있습니다 — [환경설정 → AI 모델 → API 호출 방식]을 'Chat Completions'로 바꿔 보세요. 주소(OPENAI_BASE_URL) 끝의 /v1 여부도 확인하세요."
        : "모델명과 주소가 올바른지 확인하세요. 모델이 없어졌다는 메시지면 [AI 서비스 연결]에서 [모델 목록 불러오기]로 다른(더 새) 모델을 고르세요."
      : status === 400
        ? apiMode === "chat"
          ? "모델이 이 요청 형식을 지원하는지 확인하세요. 구조화 출력 오류라면 [환경설정 → AI 모델 → JSON 출력 방식]을 'JSON 모드' 또는 '지시문만'으로 바꿔 보세요. 이미지 입력은 비전 지원 모델에서만 됩니다."
          : "모델이 이 요청 형식(크기·품질·참조 이미지·마스크 등)을 지원하는지 OpenAI 문서에서 확인하세요."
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
  const { apiMode, chatJsonMode } = resolveApiMode(settings);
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
      apiMode,
      images: images.length ? createHash("sha256").update(images.join("|")).digest("hex") : null,
    },
    projectId: opts.projectId,
    force: opts.force,
  });
  if (job.cachedResult) {
    return { ...(job.cachedResult as TextGenerationResult), cached: true, jobId: job.id };
  }

  try {
    const res = await callTextApi(api, apiMode, chatJsonMode, textModel, opts, images);
    const inputTokens = res.inputTokens ?? estInput;
    const outputTokens = res.outputTokens ?? 0;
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
      costBasis: res.hasUsage ? "measured" : "estimated",
      requestId: res.id,
      jobId: job.id,
      success: true,
    });
    // 토큰은 이미 소비되었으므로 사용량을 기록한 뒤 오류 처리
    if (res.incompleteReason) {
      throw new ApiError(
        502,
        "OPENAI_INCOMPLETE",
        `AI 응답이 중간에 끊겼습니다(${res.incompleteReason}).`,
        "컷 수를 줄이거나 다시 시도하세요. 최대 출력 토큰 한도에 도달했을 수 있습니다.",
      );
    }
    if (res.refusal) {
      throw new ApiError(502, "OPENAI_REFUSED", `AI가 요청을 거절했습니다: ${res.refusal}`, "입력 내용을 확인하거나 표현을 바꿔 다시 시도하세요.");
    }
    const result: TextGenerationResult = {
      text: res.text,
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
      openAiErrorHint(status, apiMode),
    );
  }
}

interface TextCallResult {
  text: string;
  model?: string;
  id?: string;
  inputTokens?: number;
  outputTokens?: number;
  hasUsage: boolean;
  incompleteReason?: string;
  refusal?: string;
}

type TextOpts = { instructions: string; input: string; maxOutputTokens: number; jsonSchema?: { name: string; schema: Record<string, unknown> } };

async function callTextApi(api: OpenAI, apiMode: AiApiMode, chatJsonMode: ChatJsonMode, model: string, opts: TextOpts, images: string[]): Promise<TextCallResult> {
  if (apiMode === "chat") {
    const js = opts.jsonSchema;
    const system = js && chatJsonMode !== "json_schema" ? schemaInstructions(opts.instructions, js) : opts.instructions;
    const res = await api.chat.completions.create({
      model,
      messages: [
        { role: "system", content: system },
        {
          role: "user",
          content: images.length
            ? [{ type: "text" as const, text: opts.input }, ...images.map((url) => ({ type: "image_url" as const, image_url: { url, detail: "auto" as const } }))]
            : opts.input,
        },
      ],
      // OpenAI 공식 서버는 max_completion_tokens(신규 모델은 max_tokens 거부), 호환 서비스 다수는 max_tokens만 지원
      ...(process.env.OPENAI_BASE_URL ? { max_tokens: opts.maxOutputTokens } : { max_completion_tokens: opts.maxOutputTokens }),
      ...(js
        ? chatJsonMode === "json_schema"
          ? { response_format: { type: "json_schema" as const, json_schema: { name: js.name, schema: js.schema, strict: true } } }
          : chatJsonMode === "json_object"
            ? { response_format: { type: "json_object" as const } }
            : {}
        : {}),
    });
    const choice = res.choices?.[0];
    const content = choice?.message?.content ?? "";
    return {
      text: js ? stripCodeFence(content) : content,
      model: res.model,
      id: res.id,
      inputTokens: res.usage?.prompt_tokens,
      outputTokens: res.usage?.completion_tokens,
      hasUsage: Boolean(res.usage),
      incompleteReason: choice?.finish_reason === "length" ? "max_tokens" : choice?.finish_reason === "content_filter" ? "content_filter" : undefined,
      refusal: choice?.message?.refusal || (!choice ? "응답에 결과(choices)가 없습니다." : undefined),
    };
  }
  const res = await api.responses.create({
    model,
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
  return {
    text: res.output_text ?? "",
    model: res.model,
    id: res.id,
    inputTokens: res.usage?.input_tokens,
    outputTokens: res.usage?.output_tokens,
    hasUsage: Boolean(res.usage),
    incompleteReason: res.status === "incomplete" ? (res.incomplete_details?.reason ?? "unknown") : undefined,
  };
}
