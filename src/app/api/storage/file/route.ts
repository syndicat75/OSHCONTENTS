import { handler } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { readOrgFile } from "@/server/storage";

/**
 * 같은 조직 Storage 파일을 동일 출처로 전달한다(편집기 캔버스 내보내기 시 CORS 오염 방지).
 * 경로는 orgs/{본인 조직}/ 하위만 허용.
 */
export const GET = handler(async (req: Request) => {
  const s = await requirePermission(req, "project.read");
  const path = new URL(req.url).searchParams.get("path") ?? "";
  const { data, contentType } = await readOrgFile(s.orgId, path);
  // SVG는 스크립트 실행 위험이 있어 다운로드 전용으로 전달
  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "Cache-Control": "private, max-age=300",
    "X-Content-Type-Options": "nosniff",
  };
  if (contentType.includes("svg")) headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'";
  return new Response(new Uint8Array(data), { headers });
});
