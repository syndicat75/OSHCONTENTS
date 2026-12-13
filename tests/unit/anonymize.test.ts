import { describe, expect, it } from "vitest";
import { anonymize, detectHighRisk } from "@/lib/privacy/anonymize";

describe("anonymize", () => {
  it("주민번호·전화·이메일·사업자번호·차량번호를 치환한다", () => {
    const src = "재해자 연락처 010-1234-5678, 주민번호 850101-1234567, 메일 kim@example.com, 사업자 123-45-67890, 차량 82가 1234";
    const r = anonymize(src);
    expect(r.text).not.toMatch(/010-1234-5678|850101|kim@example|123-45-67890|82가 1234/);
    expect(r.text).toContain("[전화번호]");
    expect(r.text).toContain("[주민등록번호]");
    expect(r.text).toContain("[이메일]");
    expect(r.text).toContain("[사업자등록번호]");
    expect(r.text).toContain("[차량번호]");
    expect(detectHighRisk(r.text)).toEqual([]);
  });

  it("직함·라벨이 붙은 성명을 일관된 토큰으로 바꾸고 재등장도 치환한다", () => {
    const r = anonymize("성명: 홍길동\n김철수 반장이 지시하였고 홍길동은 믹서트럭 뒤에 있었다. 김철수는 이후 신고하였다.");
    expect(r.text).not.toMatch(/홍길동|김철수/);
    expect(r.text).toContain("성명: 근로자A");
    expect(r.text).toContain("근로자B 반장");
    expect(r.text).toContain("근로자A은");
    expect(r.findings.filter((f) => f.type === "name")).toHaveLength(2);
  });

  it("일반 명사+직함은 이름으로 오탐하지 않는다", () => {
    const r = anonymize("현장 반장과 협력 업체 근로자가 참석했다. 안전관리자 확인.");
    expect(r.findings.filter((f) => f.type === "name")).toHaveLength(0);
  });

  it("나이를 연령대로, 주소를 [주소]로, 사용자 지정 단어를 치환한다", () => {
    const r = anonymize("만 47세 근로자, 경기도 화성시 남양읍 시청로 159 소재 대한레미콘 화성공장", ["대한레미콘", "화성공장"]);
    expect(r.text).toContain("40대");
    expect(r.text).toContain("[주소]");
    expect(r.text).not.toMatch(/대한레미콘|화성공장/);
  });

  it("detectHighRisk는 원문 고위험 패턴을 탐지한다", () => {
    expect(detectHighRisk("문의 02-123-4567")).toContain("phone");
    expect(detectHighRisk("940203-2345678")).toContain("rrn");
    expect(detectHighRisk("일반 문장입니다.")).toEqual([]);
  });
});
