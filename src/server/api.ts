import "server-only";
import { NextResponse, connection } from "next/server";
import { ZodError } from "zod";
import { AdminNotConfiguredError } from "./firebase-admin";
import { classifyInfraError } from "@/lib/infra-errors";

/**
 * API 오류: 사용자에게 원인(message)과 해결 방법(hint)을 함께 전달한다.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public hint?: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export interface ApiErrorBody {
  error: { code: string; message: string; hint?: string; details?: unknown };
}

export function errorResponse(e: unknown): NextResponse<ApiErrorBody> {
  if (e instanceof ApiError) {
    return NextResponse.json({ error: { code: e.code, message: e.message, hint: e.hint, details: e.details } }, { status: e.status });
  }
  if (e instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "입력값이 올바르지 않습니다.",
          hint: e.issues.map((i) => `${i.path.join(".") || "(body)"}: ${i.message}`).join(" / "),
        },
      },
      { status: 400 },
    );
  }
  if (e instanceof AdminNotConfiguredError) {
    return NextResponse.json(
      {
        error: {
          code: "SERVER_NOT_CONFIGURED",
          message: e.message,
          hint: "Vercel 프로젝트(또는 .env.local)에 Firebase Admin 서비스 계정 환경변수를 설정하세요. README.md의 'Firebase 설정' 참고.",
        },
      },
      { status: 503 },
    );
  }
  const infra = classifyInfraError(e);
  if (infra) {
    console.error(`[api] ${infra.code}`, e);
    return NextResponse.json({ error: { code: infra.code, message: infra.message, hint: infra.hint } }, { status: infra.status });
  }
  console.error("[api] unexpected error", e);
  return NextResponse.json(
    { error: { code: "INTERNAL_ERROR", message: "서버 내부 오류가 발생했습니다.", hint: "잠시 후 다시 시도하고, 반복되면 서버 로그를 확인하세요." } },
    { status: 500 },
  );
}

/** Route Handler 래퍼: 예외를 일관된 JSON 오류 응답으로 변환 */
export function handler<Args extends unknown[]>(fn: (...args: Args) => Promise<Response>) {
  return async (...args: Args): Promise<Response> => {
    // 인증 API는 항상 요청 시점에 실행(빌드 시 프리렌더링 제외)
    await connection();
    try {
      return await fn(...args);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ApiError(400, "INVALID_JSON", "요청 본문(JSON)을 읽을 수 없습니다.");
  }
}
