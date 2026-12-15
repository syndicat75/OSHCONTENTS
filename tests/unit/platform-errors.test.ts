import { describe, it, expect } from "vitest";
import { describePlatformError } from "@/lib/platform-errors";

describe("describePlatformError", () => {
  it("Vercel 함수 비정상 종료는 코드와 확인 방법을 안내한다", () => {
    const r = describePlatformError(500, "FUNCTION_INVOCATION_FAILED", "icn1::abc");
    expect(r.code).toBe("FUNCTION_INVOCATION_FAILED");
    expect(r.message).toContain("비정상 종료");
    expect(r.hint).toContain("icn1::abc");
    expect(r.hint).toContain("/api/health?check=1");
  });
  it("시간 초과는 Firebase 연결 문제로 안내한다", () => {
    const r = describePlatformError(504, "FUNCTION_INVOCATION_TIMEOUT", null);
    expect(r.message).toContain("시간이 초과");
    expect(r.hint).toContain("FIREBASE_ADMIN_");
  });
  it("헤더가 없는 5xx도 로그 확인 방법을 안내한다", () => {
    const r = describePlatformError(500, null, null);
    expect(r.code).toBe("HTTP_500");
    expect(r.hint).toContain("Logs");
  });
});
