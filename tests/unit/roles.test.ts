import { describe, expect, it } from "vitest";
import { can, ROLES } from "@/lib/auth/roles";

describe("권한 매트릭스", () => {
  it("최고관리자만 설정·사용자 관리 가능", () => {
    for (const r of ROLES) {
      expect(can(r, "settings.manage")).toBe(r === "superAdmin");
      expect(can(r, "users.manage")).toBe(r === "superAdmin");
    }
  });
  it("열람자는 읽기만 가능", () => {
    expect(can("viewer", "project.read")).toBe(true);
    expect(can("viewer", "project.create")).toBe(false);
    expect(can("viewer", "ai.generate")).toBe(false);
  });
  it("검토자는 검토는 가능하지만 승인·생성 불가", () => {
    expect(can("reviewer", "project.review")).toBe(true);
    expect(can("reviewer", "project.approve")).toBe(false);
    expect(can("reviewer", "project.create")).toBe(false);
  });
  it("역할이 없으면 모든 권한 거부", () => {
    expect(can(null, "project.read")).toBe(false);
    expect(can(undefined, "project.read")).toBe(false);
  });
});
