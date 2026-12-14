import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { ApiError, handler } from "@/server/api";
import { runTick } from "@/server/ops/tick";

export const maxDuration = 60;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET ?? "";
  if (secret.length < 16) {
    throw new ApiError(503, "CRON_NOT_CONFIGURED", "CRON_SECRET이 설정되지 않았거나 너무 짧습니다(16자 이상).", "Vercel 환경변수 CRON_SECRET에 임의의 긴 문자열을 설정하세요. Vercel Cron은 이 값을 Authorization 헤더로 보냅니다.");
  }
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * 서버 스케줄러 진입점(Vercel Cron → vercel.json).
 * 예약 작업 생성·작업 실행·일정 알림·비용 경고를 처리한다. CRON_SECRET으로만 호출 가능.
 */
export const GET = handler(async (req: Request) => {
  if (!authorized(req)) throw new ApiError(401, "UNAUTHORIZED", "크론 인증 실패");
  const r = await runTick({ budgetMs: 50_000, source: "cron" });
  return NextResponse.json(r);
});
