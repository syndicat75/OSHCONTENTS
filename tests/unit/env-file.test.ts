import { describe, expect, it } from "vitest";
import { updateEnvText } from "@/lib/config/env-file";

describe("config.env 편집", () => {
  const base = "# 설명\nOPENAI_BASE_URL=\n# OPENAI_API_KEY=주석은 그대로\nOPENAI_API_KEY=old\nAPP_PORT=3939\n";

  it("기존 줄만 바꾸고 주석·다른 값은 유지", () => {
    const out = updateEnvText(base, { OPENAI_BASE_URL: "https://ai.example/v1", OPENAI_API_KEY: "new" });
    expect(out).toBe("# 설명\nOPENAI_BASE_URL=https://ai.example/v1\n# OPENAI_API_KEY=주석은 그대로\nOPENAI_API_KEY=new\nAPP_PORT=3939\n");
  });

  it("없는 키는 끝에 추가", () => {
    const out = updateEnvText(base, { OPENAI_API_MODE: "chat" });
    expect(out.endsWith("\n# ---- 앱 화면에서 저장한 AI 연결 ----\nOPENAI_API_MODE=chat\n")).toBe(true);
    expect(out).toContain("APP_PORT=3939");
  });

  it("Windows 줄바꿈(CRLF) 유지, 빈 파일 처리", () => {
    expect(updateEnvText("A=1\r\nB=2\r\n", { B: "3" })).toBe("A=1\r\nB=3\r\n");
    expect(updateEnvText("", { A: "1" })).toBe("# ---- 앱 화면에서 저장한 AI 연결 ----\nA=1\n");
  });
});
