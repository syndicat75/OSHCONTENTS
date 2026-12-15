/* 5단계 OpenAI 모의 응답(스키마 이름별) — 교육자료·TBM·퀴즈·전자책 머리말 */
const empty = { headers: [], rows: [] };
const slide = (layout, title, minutes, extra = {}) => ({ layout, title, bullets: [], notes: `${title} 강사 설명`, minutes, table: empty, imagePrompt: "", ...extra });

const material = (input) => {
  const minutes = Number(/\[교육시간\]\s*(\d+)/.exec(input)?.[1] ?? 30);
  const caseId = /caseId=([A-Za-z0-9]+)/.exec(input)?.[1] ?? "";
  const per = Math.max(1, Math.round((minutes - 4) / 9));
  return {
    lessonPlan: { objectives: ["지게차 위험요인을 설명할 수 있다"], preparation: ["빔프로젝터", "출석부"], timeline: [{ minutes: 5, activity: "도입", method: "강의" }, { minutes: minutes - 5, activity: "전개·정리", method: "강의·토의" }] },
    instructorGuide: "현장 사진으로 시작해 참여를 이끕니다.",
    slides: [
      slide("cover", "지게차 안전작업", 1),
      slide("bullets", "지게차 주요 위험", per, { bullets: ["후진 시 보행자 충돌", "포크 위 화물 낙하"], imagePrompt: "forklift in warehouse" }),
      slide("table", "운행 전 점검표", per, { table: { headers: ["항목", "기준"], rows: [["브레이크", "정상 작동"], ["경광등", "점등"]] } }),
      slide("hazards", "위험요인과 감소대책", per),
      slide("risk", "위험성평가(5×4)", per),
      slide("compare", "올바른 작업 vs 불안전한 작업", per),
      slide("case", "재해사례", per),
      slide("law", "관련 법령", per),
      slide("quiz", "확인 문제", per),
      slide("activity", "현장 토의", per),
      slide("summary", "핵심 요약", Math.max(1, minutes - 1 - per * 10), { bullets: ["유도자 배치", "포크는 낮게"] }),
    ],
    hazards: [{ hazard: "후진 중 보행자 충돌", cause: "사각지대·유도자 부재", likelihood: 4, severity: 4, controls: ["유도자 배치", "보행 통로 분리"] }],
    comparisons: [{ situation: "화물 운반", wrong: "포크를 높이 든 채 주행", right: "포크를 지면 가까이 낮추고 주행" }],
    cases: [
      { title: "DB 사례 연결", summary: "지게차 후진 중 작업자 충돌", causes: ["유도자 없음"], lesson: "유도자 배치", caseId },
      { title: "지어낸 사례", summary: "AI가 만든 사례", causes: ["부주의"], lesson: "주의", caseId: "nonexistent-case" },
    ],
    laws: [
      { lawName: "산업안전보건기준에 관한 규칙", article: "제172조", summary: "접촉의 방지", obligation: "mandatory", appliesTo: "차량계 하역운반기계", effectiveAt: "" },
      { lawName: "가짜법", article: "제999조", summary: "확인되지 않은 조문", obligation: "recommended", appliesTo: "", effectiveAt: "" },
    ],
    mcq: [
      { question: "지게차 주행 시 포크 높이로 옳은 것은?", choices: ["최대한 높게", "지면 가까이 낮게", "운전자 눈높이", "상관없음"], answer: 1, explanation: "시야 확보와 전도 방지" },
      { question: "후진 시 가장 먼저 할 일은?", choices: ["경음기", "유도자 신호 확인", "가속", "없음"], answer: 1, explanation: "유도자 신호" },
    ],
    ox: [{ statement: "지게차 포크에 사람을 태워도 된다.", answer: false, explanation: "탑승 금지" }],
    activities: [{ kind: "discussion", title: "우리 현장 사각지대 찾기", minutes: per, guide: "배치도에 표시합니다.", questions: ["가장 위험한 교차로는?"] }],
    summary: ["유도자 배치", "포크는 낮게", "보행 통로 분리"],
    handout: { title: "지게차 안전수칙", intro: "꼭 지킬 5가지", points: ["운행 전 점검"], dos: ["안전벨트 착용"], donts: ["포크 위 탑승 금지"], emergency: "즉시 정지 후 관리감독자에게 보고" },
  };
};

const tbm = () => ({
  hazards: ["고소 작업 중 추락", "공구 낙하"],
  checks: ["안전대 부착설비 확인", "작업발판 고정 상태"],
  controls: ["안전대 체결 후 작업", "하부 출입 통제"],
  ppe: ["안전모", "안전대", "안전화"],
  emergency: ["추락 시 즉시 119 신고", "관리감독자 보고"],
  discussion: ["오늘 작업에서 가장 위험한 순간은?"],
  keyMessage: "걸고 올라가고, 걸고 일한다",
  script: [{ time: "0:00~1:00", text: "오늘 작업 소개" }, { time: "1:00~4:00", text: "위험요인과 대책 확인" }, { time: "4:00~5:00", text: "구호 제창" }],
});

const quiz = () => ({
  mcq: [
    { question: "안전대 체결 위치로 옳은 것은?", choices: ["발밑", "허리 아래", "머리 위 견고한 곳", "아무 곳"], answer: 2, explanation: "추락 거리 최소화" },
    { question: "작업발판 폭 기준을 확인하는 사람은?", choices: ["작업자 누구나", "관리감독자", "외부인", "없음"], answer: 1, explanation: "관리감독자 확인" },
  ],
  ox: [{ statement: "안전모 턱끈은 느슨하게 매도 된다.", answer: false, explanation: "턱끈을 단단히" }, { statement: "작업 전 TBM에서 위험요인을 공유한다.", answer: true, explanation: "TBM의 목적" }],
});

const preface = () => ({ preface: "이 책은 우리 회사가 만든 안전보건 콘텐츠를 한데 모은 것입니다.\n현장의 모든 분이 오늘도 무사히 퇴근하시기를 바랍니다." });

export const EDU_RESPONSES = { education_material: material, tbm_sheet: tbm, quiz_set: quiz, ebook_preface: preface };
