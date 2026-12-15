/**
 * 개인정보·민감정보 익명화 (외부 AI API 전송 전 단계).
 *
 * - 패턴 기반 자동 탐지: 주민/외국인등록번호, 전화번호, 이메일, 사업자등록번호, 차량번호, 도로명 주소, 직함이 붙은 성명, 나이
 * - 사용자가 지정한 단어(회사명·현장명·실명 등)를 추가로 치환
 * - 자동 탐지는 완전하지 않으므로, 화면에서 결과를 확인하고 사용자가 '전송 동의'를 체크해야만 AI 분석을 실행한다.
 * - 서버(/api/webtoon/analyze)는 detectHighRisk()로 고위험 패턴이 남아 있으면 요청을 거부한다.
 */

export type FindingType = "rrn" | "phone" | "email" | "bizno" | "plate" | "address" | "name" | "age" | "custom";

export const FINDING_LABELS: Record<FindingType, string> = {
  rrn: "주민·외국인등록번호",
  phone: "전화번호",
  email: "이메일",
  bizno: "사업자등록번호",
  plate: "차량번호",
  address: "주소",
  name: "성명",
  age: "나이",
  custom: "사용자 지정",
};

export interface Finding {
  type: FindingType;
  original: string;
  replacement: string;
}

export interface AnonymizeResult {
  text: string;
  findings: Finding[];
}

const TITLES =
  "씨|님|군|양|과장|대리|부장|차장|팀장|반장|주임|사원|기사|소장|대표|조장|직장|계장|실장|본부장|이사|상무|전무|사장|작업자|근로자|운전원|운전자|기능공|기능장";

interface Rule {
  type: Exclude<FindingType, "name" | "age" | "custom">;
  re: RegExp;
  replace: string;
}

/** 고위험(그대로 외부 전송 금지) 패턴 — 서버에서도 동일하게 검사 */
const HIGH_RISK_RULES: Rule[] = [
  { type: "rrn", re: /(?<!\d)\d{6}\s?-\s?[1-8]\d{6}(?!\d)/g, replace: "[주민등록번호]" },
  { type: "email", re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, replace: "[이메일]" },
  { type: "phone", re: /(?<!\d)(?:01[016789]|0[2-6][0-9]?|070)[-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/g, replace: "[전화번호]" },
  { type: "bizno", re: /(?<!\d)\d{3}-\d{2}-\d{5}(?!\d)/g, replace: "[사업자등록번호]" },
];

const OTHER_RULES: Rule[] = [
  { type: "plate", re: /(?<![\d가-힣])\d{2,3}\s?[가-힣]\s?\d{4}(?!\d)/g, replace: "[차량번호]" },
  {
    type: "address",
    re: /[가-힣]+(?:시|도)\s+[가-힣]+(?:시|군|구)\s+(?:[가-힣0-9]+(?:읍|면|동|가)\s+)?[가-힣0-9]+(?:로|길)\s?\d+(?:-\d+)?(?:\s?\d+(?:동|호|층))*/g,
    replace: "[주소]",
  },
];

// 직함 뒤에는 조사 1글자(이/은/께 등)까지 허용
const NAME_WITH_TITLE = new RegExp(`(?<![가-힣])([가-힣]{2,4})(\\s?)(${TITLES})(?![가-힣]{2})`, "g");
const NAME_AFTER_LABEL = /(성명|이름|재해자|피재자|부상자|사망자|목격자|신고자|작성자)(\s*[:：]\s*|\s+)([가-힣]{2,4})(?![가-힣])/g;
const AGE = /(?:만\s?)?(\d{2})\s?(?:세|살)/g;

/** 직함 앞 두 글자 단어 중 이름이 아닌 일반 명사(오탐 방지) */
const NOT_NAMES = new Set([
  "현장", "공장", "협력", "하청", "원청", "신규", "외국", "관리", "안전", "보건", "생산", "품질", "설비", "운송", "운반", "담당",
  "해당", "모든", "일반", "특수", "전체", "소속", "작업", "근로", "운전", "기능", "정비", "보수", "타워", "크레인", "지게차",
  "레미콘", "덤프", "굴착", "용접", "도장", "전기", "배관", "철근", "형틀", "고소", "야간", "주간", "선임", "후임", "동료", "부상",
  "연락처", "진술", "업체", "회사", "인근", "주변", "다른", "여러", "남성", "여성", "고령", "숙련", "미숙", "임시", "일용", "파견", "용역", "소속", "본인", "가족", "등은", "들은", "들이", "에게", "으로", "포함", "발생", "확인", "사망", "중상", "경상",
]);

function nameToken(i: number) {
  return `근로자${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ""}`;
}

export function anonymize(input: string, customTerms: string[] = []): AnonymizeResult {
  let text = input.normalize("NFC");
  const findings: Finding[] = [];
  const push = (type: FindingType, original: string, replacement: string) => {
    if (!findings.some((f) => f.type === type && f.original === original)) findings.push({ type, original, replacement });
  };

  // 1) 사용자 지정 단어(긴 단어부터)
  const terms = [...new Set(customTerms.map((t) => t.trim()).filter((t) => t.length >= 2))].sort((a, b) => b.length - a.length);
  terms.forEach((term, i) => {
    const rep = `[지정${i + 1}]`;
    if (text.includes(term)) {
      push("custom", term, rep);
      text = text.split(term).join(rep);
    }
  });

  // 2) 고위험·기타 패턴
  for (const rule of [...HIGH_RISK_RULES, ...OTHER_RULES]) {
    text = text.replace(rule.re, (m) => {
      push(rule.type, m, rule.replace);
      return rule.replace;
    });
  }

  // 3) 성명: 같은 이름은 같은 토큰으로 일관 치환
  const names = new Map<string, string>();
  const tokenFor = (name: string) => {
    if (!names.has(name)) names.set(name, nameToken(names.size));
    return names.get(name)!;
  };
  text = text.replace(NAME_AFTER_LABEL, (m, label: string, sep: string, name: string) => {
    if (NOT_NAMES.has(name)) return m;
    const tok = tokenFor(name);
    push("name", name, tok);
    return `${label}${sep}${tok}`;
  });
  text = text.replace(NAME_WITH_TITLE, (m, name: string, sp: string, title: string) => {
    if (NOT_NAMES.has(name) || name.startsWith("근로자")) return m;
    const tok = tokenFor(name);
    push("name", name, tok);
    return `${tok}${sp}${title}`;
  });
  // 이미 확인된 이름이 직함 없이 다시 나오는 경우도 치환
  for (const [name, tok] of names) {
    text = text.replace(new RegExp(`(?<![가-힣])${name}`, "g"), tok);
  }

  // 4) 나이 → 연령대
  text = text.replace(AGE, (m, n: string) => {
    const rep = `${Math.floor(Number(n) / 10) * 10}대`;
    push("age", m, rep);
    return rep;
  });

  return { text, findings };
}

/** 외부 전송 전 서버 재검사: 고위험 패턴이 남아 있으면 해당 유형 목록 반환 */
export function detectHighRisk(text: string): FindingType[] {
  const found = new Set<FindingType>();
  for (const rule of HIGH_RISK_RULES) {
    rule.re.lastIndex = 0;
    if (rule.re.test(text)) found.add(rule.type);
    rule.re.lastIndex = 0;
  }
  return [...found];
}
