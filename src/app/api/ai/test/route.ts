import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { generateText } from "@/server/ai/openai";

const Body = z.object({ confirm: z.literal(true), force: z.boolean().optional() });

/**
 * AI 연결 테스트(유료 호출). 사용자가 화면에서 확인(confirm=true)한 경우에만 실행.
 * 사용량 기록·비용 한도·중복 실행 방지 파이프라인을 그대로 거친다.
 */
export const POST = handler(async (req: Request) => {
  const s = await requirePermission(req, "settings.manage");
  const body = Body.parse(await readJson(req));
  const r = await generateText(s, {
    feature: "connectionTest",
    instructions: "You are a connectivity check. Reply in Korean with one short sentence.",
    input: "연결 테스트입니다. '연결 성공'이라고만 답하세요.",
    maxOutputTokens: 64,
    force: body.force,
  });
  return NextResponse.json(r);
});
