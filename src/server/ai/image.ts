import "server-only";
import { toFile } from "openai";
import { ApiError } from "../api";
import { getSettings, resolveModels } from "../settings";
import { assertBudget, acquireJob, completeJob, failJob } from "./guard";
import { recordUsage } from "./usage";
import { openai, openAiErrorHint } from "./openai";
import { imageCostUsd } from "@/lib/ai/cost";
import type { Session } from "../auth";
import type { ImageQuality, ImageSize } from "@/lib/domain/webtoon";

export interface ImageGenerationInput<T> {
  feature: string;
  /** generate: 새 이미지(참조 이미지가 있으면 참조 기반 생성), edit: 마스크 기반 부분 수정 */
  mode: "generate" | "edit";
  prompt: string;
  size: ImageSize;
  quality: ImageQuality;
  /** 참조 이미지(PNG). edit 모드에서는 첫 번째가 수정 대상 원본 */
  images: { name: string; data: Buffer }[];
  mask?: Buffer;
  projectId: string | null;
  /** 사용자가 화면에서 확인한 예상 비용. 서버 계산값보다 작으면 실행하지 않는다 */
  confirmedEstimateUsd: number;
  force?: boolean;
  /** 중복 실행 판정용 입력(경로·프롬프트 등) */
  idempotencyPayload: unknown;
  /** 생성된 이미지를 저장하고 결과를 반환(이 결과가 중복 요청 시 캐시로 반환됨) */
  persist: (out: { data: Buffer; model: string; costUsd: number }) => Promise<T>;
}

export interface ImageGenerationResult<T> {
  result: T;
  cached: boolean;
  costUsd: number;
  model: string;
}

export async function estimateImageCost(orgId: string, count: number, quality: ImageQuality, size: ImageSize) {
  const settings = await getSettings(orgId);
  return { settings, unitUsd: imageCostUsd(1, quality, size, settings.cost.pricing), totalUsd: imageCostUsd(count, quality, size, settings.cost.pricing) };
}

/**
 * 이미지 생성·수정 공통 진입점.
 * 순서: 모델 확인 → 예상 비용 계산·사용자 확인값 대조 → 월 한도 → 중복 실행 방지 → 호출 → 저장 → 사용량 기록
 */
export async function generateImage<T>(session: Session, input: ImageGenerationInput<T>): Promise<ImageGenerationResult<T>> {
  const { settings, unitUsd } = await estimateImageCost(session.orgId, 1, input.quality, input.size);
  const { imageModel } = resolveModels(settings);
  if (!imageModel) {
    throw new ApiError(503, "MODEL_NOT_CONFIGURED", "이미지 생성 모델이 설정되지 않았습니다.", "환경변수 OPENAI_IMAGE_MODEL 또는 [환경설정 → AI 모델]에서 이미지 모델명을 지정하세요.");
  }
  const api = openai();

  if (!(input.confirmedEstimateUsd + 1e-9 >= unitUsd)) {
    throw new ApiError(
      409,
      "COST_CONFIRMATION_REQUIRED",
      `예상 비용($${unitUsd.toFixed(4)})이 확인한 금액과 다릅니다.`,
      "단가 설정이 변경되었을 수 있습니다. 예상 비용을 다시 확인한 후 실행하세요.",
    );
  }
  if (input.mode === "edit" && (!input.images.length || !input.mask)) {
    throw new ApiError(400, "EDIT_INPUT_MISSING", "부분 수정에는 원본 이미지와 마스크가 필요합니다.");
  }
  await assertBudget(session.orgId, settings, unitUsd);

  const job = await acquireJob({
    orgId: session.orgId,
    uid: session.uid,
    kind: `image:${input.feature}`,
    payload: { model: imageModel, mode: input.mode, prompt: input.prompt, size: input.size, quality: input.quality, ref: input.idempotencyPayload },
    projectId: input.projectId,
    force: input.force,
  });
  if (job.cachedResult) {
    return { result: job.cachedResult as T, cached: true, costUsd: 0, model: imageModel };
  }

  const kind = input.mode === "edit" ? "imageEdit" : "imageGenerate";
  try {
    const common = { model: imageModel, prompt: input.prompt, size: input.size, quality: input.quality, n: 1 } as const;
    const res =
      input.images.length === 0
        ? await api.images.generate(common)
        : await api.images.edit({
            ...common,
            image: await Promise.all(input.images.map((img) => toFile(img.data, img.name, { type: "image/png" }))),
            ...(input.mask ? { mask: await toFile(input.mask, "mask.png", { type: "image/png" }) } : {}),
          });

    const item = res.data?.[0];
    let data: Buffer | null = null;
    if (item?.b64_json) data = Buffer.from(item.b64_json, "base64");
    else if (item?.url) {
      const r = await fetch(item.url);
      if (r.ok) data = Buffer.from(await r.arrayBuffer());
    }
    if (!data) throw new ApiError(502, "IMAGE_EMPTY", "AI가 이미지를 반환하지 않았습니다.", "프롬프트가 정책에 의해 거부되었을 수 있습니다. 표현을 바꿔 다시 시도하세요.");

    const result = await input.persist({ data, model: imageModel, costUsd: unitUsd });
    await recordUsage({
      orgId: session.orgId,
      uid: session.uid,
      projectId: input.projectId,
      feature: input.feature,
      kind,
      model: imageModel,
      inputTokens: res.usage?.input_tokens,
      outputTokens: res.usage?.output_tokens,
      imageCount: 1,
      imageQuality: input.quality,
      imageSize: input.size,
      estimatedCostUsd: unitUsd,
      costBasis: "estimated",
      jobId: job.id,
      success: true,
    });
    await completeJob(job.id, result);
    return { result, cached: false, costUsd: unitUsd, model: imageModel };
  } catch (e) {
    const status = (e as { status?: number }).status;
    const message = e instanceof Error ? e.message : String(e);
    await failJob(job.id, { code: e instanceof ApiError ? e.code : String(status ?? "ERROR"), message });
    await recordUsage({
      orgId: session.orgId,
      uid: session.uid,
      projectId: input.projectId,
      feature: input.feature,
      kind,
      model: imageModel,
      estimatedCostUsd: 0,
      costBasis: "estimated",
      jobId: job.id,
      success: false,
      errorCode: e instanceof ApiError ? e.code : String(status ?? "ERROR"),
    });
    if (e instanceof ApiError) throw e;
    throw new ApiError(502, "OPENAI_ERROR", `이미지 생성에 실패했습니다: ${message}`, openAiErrorHint(status));
  }
}
