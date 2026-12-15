import "server-only";
import sharp from "sharp";
import { ApiError } from "./api";

export async function imageSize(buf: Buffer): Promise<{ width: number; height: number }> {
  const m = await sharp(buf).metadata();
  return { width: m.width ?? 0, height: m.height ?? 0 };
}

/** 참조 이미지 정규화: PNG 변환·긴 변 1536px 이하로 축소(업로드량·비용 절감) */
export async function toApiPng(buf: Buffer, maxSide = 1536): Promise<Buffer> {
  return sharp(buf, { density: 144 })
    .rotate()
    .resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
}

/** data:image/png;base64,... → Buffer (크기 제한) */
export function decodeDataUrl(dataUrl: string, maxBytes = 4 * 1024 * 1024): Buffer {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new ApiError(400, "INVALID_MASK", "마스크 이미지 형식이 올바르지 않습니다.", "PNG 마스크만 허용됩니다.");
  const buf = Buffer.from(m[1], "base64");
  if (buf.length > maxBytes) throw new ApiError(413, "MASK_TOO_LARGE", "마스크 이미지가 너무 큽니다.", "선택 영역을 줄이거나 다시 그려 주세요.");
  return buf;
}

/**
 * 마스크 준비: 편집 대상 이미지와 같은 크기의 RGBA PNG로 맞춘다.
 * OpenAI 규칙: 알파가 0(투명)인 영역이 수정 대상.
 * 또한 수정 영역이 비어 있으면 거부(불필요한 과금 방지).
 */
export async function prepareMask(mask: Buffer, width: number, height: number): Promise<{ png: Buffer; alpha: Buffer; editRatio: number }> {
  const { data } = await sharp(mask).resize(width, height, { fit: "fill" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const alpha = Buffer.alloc(width * height);
  let editPixels = 0;
  for (let i = 0; i < width * height; i++) {
    alpha[i] = data[i * 4 + 3];
    if (alpha[i] < 128) editPixels++;
  }
  const editRatio = editPixels / (width * height);
  if (editRatio < 0.001) {
    throw new ApiError(400, "EMPTY_MASK", "수정할 영역이 선택되지 않았습니다.", "브러시로 수정할 부분을 칠한 뒤 다시 시도하세요.");
  }
  const png = await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer();
  return { png, alpha, editRatio };
}

/**
 * 선택 영역 외부 보존 합성: 결과 = 마스크 투명 영역은 생성본, 나머지는 원본 픽셀 그대로.
 * 모델이 전체 이미지를 미세하게 다시 그리더라도 선택 영역 밖은 원본과 동일하게 유지된다.
 */
export async function compositeMasked(original: Buffer, generated: Buffer, alpha: Buffer, width: number, height: number): Promise<Buffer> {
  const [o, g] = await Promise.all([
    sharp(original).resize(width, height, { fit: "fill" }).ensureAlpha().raw().toBuffer(),
    sharp(generated).resize(width, height, { fit: "fill" }).ensureAlpha().raw().toBuffer(),
  ]);
  const out = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const keep = alpha[i] / 255; // 1 = 원본 유지, 0 = 생성본 사용
    for (let c = 0; c < 4; c++) {
      out[i * 4 + c] = Math.round(o[i * 4 + c] * keep + g[i * 4 + c] * (1 - keep));
    }
  }
  return sharp(out, { raw: { width, height, channels: 4 } }).png().toBuffer();
}
