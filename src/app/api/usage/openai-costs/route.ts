import { NextResponse } from "next/server";
import { ApiError, handler } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { parseOpenAiCosts } from "@/lib/ops/openai-costs";

export const maxDuration = 30;

/**
 * OpenAI 조직의 이번 달 실제 비용(Costs API). OPENAI_ADMIN_KEY(관리자 키)가 있을 때만 조회한다.
 * 조직 전체 금액이므로 이 앱의 예상 비용과 다를 수 있다.
 */
export const GET = handler(async (req: Request) => {
  await requirePermission(req, "usage.read");
  const key = process.env.OPENAI_ADMIN_KEY;
  if (!key) {
    return NextResponse.json({ configured: false, hint: "OpenAI 대시보드 → Admin keys에서 관리자 키를 발급해 서버 환경변수 OPENAI_ADMIN_KEY에 넣으면 실제 청구 기준 비용을 함께 표시합니다." });
  }
  const base = (process.env.OPENAI_ADMIN_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const now = new Date();
  const start = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) / 1000);
  const pages: unknown[] = [];
  let page: string | null = null;
  for (let i = 0; i < 3; i++) {
    const url = new URL(`${base}/organization/costs`);
    url.searchParams.set("start_time", String(start));
    url.searchParams.set("bucket_width", "1d");
    url.searchParams.set("limit", "31");
    url.searchParams.append("group_by", "line_item");
    if (page) url.searchParams.set("page", page);
    let res: Response;
    try {
      res = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000), cache: "no-store" });
    } catch (e) {
      throw new ApiError(502, "OPENAI_COSTS_UNREACHABLE", `OpenAI Costs API에 연결하지 못했습니다: ${(e as Error).message}`, "잠시 후 다시 시도하세요.");
    }
    if (!res.ok) {
      throw new ApiError(502, "OPENAI_COSTS_ERROR", `OpenAI Costs API 응답 오류(${res.status})`, res.status === 401 || res.status === 403 ? "OPENAI_ADMIN_KEY가 조직 관리자 키(Admin key)인지 확인하세요. 일반 API 키로는 조회할 수 없습니다." : "잠시 후 다시 시도하세요.");
    }
    const body = (await res.json()) as { has_more?: boolean; next_page?: string | null };
    pages.push(body);
    if (!body.has_more || !body.next_page) break;
    page = body.next_page;
  }
  const summary = parseOpenAiCosts(pages);
  if (!summary) throw new ApiError(502, "OPENAI_COSTS_FORMAT", "OpenAI Costs API 응답 형식을 해석하지 못했습니다.", "API 형식이 바뀌었을 수 있습니다. OpenAI 대시보드에서 직접 확인하세요.");
  return NextResponse.json({ configured: true, since: new Date(start * 1000).toISOString().slice(0, 10), ...summary });
});
