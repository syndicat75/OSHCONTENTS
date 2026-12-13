import { describe, expect, it } from "vitest";
import { safeFileName, validateUpload } from "@/lib/validation/upload";
import { idempotencyKey, stableStringify } from "@/lib/ai/idempotency";
import { ProjectInputSchema } from "@/lib/validation/project";
import { EMPTY_PROJECT_INPUT } from "@/lib/data/projects";

describe("업로드 검증", () => {
  it("허용된 이미지 통과", () => {
    expect(validateUpload({ name: "logo.png", size: 1000, type: "image/png" }, "image").ok).toBe(true);
  });
  it("확장자·MIME·크기 위반 차단", () => {
    expect(validateUpload({ name: "a.exe", size: 10, type: "application/octet-stream" }, "image").ok).toBe(false);
    expect(validateUpload({ name: "a.png", size: 10, type: "text/html" }, "image").ok).toBe(false);
    expect(validateUpload({ name: "a.png", size: 11 * 1024 * 1024, type: "image/png" }, "image").ok).toBe(false);
    expect(validateUpload({ name: "a.png", size: 0, type: "image/png" }, "image").ok).toBe(false);
  });
  it("파일명 정규화(경로 문자 제거)", () => {
    const n = safeFileName("../../위험 성/평가.PNG");
    expect(n).not.toContain("/");
    expect(n.endsWith(".png")).toBe(true);
  });
});

describe("중복 실행 방지 키", () => {
  it("키 순서와 무관하게 동일한 키", async () => {
    expect(stableStringify({ b: 1, a: [1, { d: 2, c: 3 }] })).toBe(stableStringify({ a: [1, { c: 3, d: 2 }], b: 1 }));
    const k1 = await idempotencyKey({ orgId: "o", uid: "u", kind: "k", payload: { x: 1, y: 2 } });
    const k2 = await idempotencyKey({ orgId: "o", uid: "u", kind: "k", payload: { y: 2, x: 1 } });
    const k3 = await idempotencyKey({ orgId: "o", uid: "u2", kind: "k", payload: { y: 2, x: 1 } });
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
    expect(k1).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("프로젝트 입력 검증", () => {
  it("프로젝트명 필수", () => {
    expect(ProjectInputSchema.safeParse(EMPTY_PROJECT_INPUT).success).toBe(false);
    expect(ProjectInputSchema.safeParse({ ...EMPTY_PROJECT_INPUT, name: "테스트" }).success).toBe(true);
  });
  it("잘못된 URL·상태 거부", () => {
    expect(ProjectInputSchema.safeParse({ ...EMPTY_PROJECT_INPUT, name: "a", publishedUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(ProjectInputSchema.safeParse({ ...EMPTY_PROJECT_INPUT, name: "a", status: "hacked" }).success).toBe(false);
  });
});
