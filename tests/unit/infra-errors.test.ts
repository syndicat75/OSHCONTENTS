import { describe, expect, it } from "vitest";
import { classifyInfraError, isProjectMismatch } from "@/lib/infra-errors";

describe("배포 설정 오류 안내", () => {
  it("비공개 키 형식 오류", () => {
    const r = classifyInfraError({ code: "app/invalid-credential", message: "Failed to parse private key: Error: Invalid PEM formatted message." });
    expect(r?.code).toBe("SERVER_CREDENTIAL_INVALID");
    expect(r?.message).toContain("FIREBASE_ADMIN_PRIVATE_KEY");
  });
  it("서비스 계정 인증 실패", () => {
    expect(classifyInfraError({ code: "app/invalid-credential", message: 'failed to fetch a valid Google OAuth2 access token with the following error: "invalid_grant"' })?.code).toBe("SERVER_CREDENTIAL_INVALID");
    expect(classifyInfraError({ code: 16, message: "16 UNAUTHENTICATED: Request had invalid authentication credentials." })?.code).toBe("SERVER_CREDENTIAL_INVALID");
  });
  it("Firestore 미생성", () => {
    const r = classifyInfraError({ code: 5, message: "5 NOT_FOUND: The database (default) does not exist for project demo Please visit https://console.cloud.google.com" });
    expect(r?.code).toBe("FIRESTORE_NOT_CREATED");
    expect(r?.hint).not.toContain("demo");
  });
  it("Firestore 권한 없음", () => {
    expect(classifyInfraError({ code: 7, message: "7 PERMISSION_DENIED: Cloud Firestore API has not been used in project 1 before or it is disabled." })?.code).toBe("SERVER_PERMISSION_DENIED");
  });
  it("그 밖의 오류는 분류하지 않음", () => {
    expect(classifyInfraError(new Error("boom"))).toBeNull();
    expect(classifyInfraError({ code: 5, message: "5 NOT_FOUND: No document to update" })).toBeNull();
    expect(classifyInfraError(null)).toBeNull();
  });
  it("웹·서버 프로젝트 불일치", () => {
    expect(isProjectMismatch({ code: "auth/argument-error", message: 'Firebase ID token has incorrect "aud" (audience) claim. Expected "a" but got "b".' })).toBe(true);
    expect(isProjectMismatch({ code: "auth/id-token-expired", message: "Firebase ID token has expired." })).toBe(false);
  });
});
