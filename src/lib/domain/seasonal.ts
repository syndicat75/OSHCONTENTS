/**
 * 계절별 주요 안전보건 이슈 (일반적인 산업안전보건 계절 위험요인 정리).
 * - 특정 법령 조문·통계 수치는 포함하지 않는다(검증되지 않은 사실 생성 방지).
 * - 관리자 설정에서 덮어쓰는 기능은 6단계(운영 자동화)에서 제공 예정.
 */
export interface SeasonalIssue {
  title: string;
  description: string;
  hazards: string[];
}

const SPRING: SeasonalIssue[] = [
  { title: "해빙기 지반 약화", description: "동결·융해로 인한 석산 사면, 굴착면, 적치물 붕괴 위험 점검", hazards: ["무너짐", "낙석"] },
  { title: "황사·미세먼지", description: "옥외작업자 호흡보호구 지급 및 작업시간 조정", hazards: ["호흡기 질환"] },
  { title: "신규 채용자 교육", description: "봄철 신규 인력 투입 시 채용 시 교육 및 작업 전 TBM 강화", hazards: ["미숙련 작업"] },
];
const SUMMER: SeasonalIssue[] = [
  { title: "폭염 온열질환 예방", description: "물·그늘·휴식 제공, 무더위 시간대 작업 조정, 온열질환 증상 교육", hazards: ["온열질환"] },
  { title: "집중호우·태풍 대비", description: "배수로·사면 점검, 감전 위험 설비 점검, 강풍 시 고소작업 중지", hazards: ["감전", "무너짐", "떨어짐"] },
  { title: "밀폐공간 질식", description: "하절기 맨홀·탱크·피트 내 유해가스 측정 및 환기", hazards: ["질식"] },
];
const AUTUMN: SeasonalIssue[] = [
  { title: "환절기 건강관리", description: "일교차에 따른 뇌·심혈관 질환 위험 근로자 관리", hazards: ["뇌·심혈관 질환"] },
  { title: "추석 전후 작업 재개", description: "장기 휴무 후 설비 재가동 시 점검 및 끼임 예방", hazards: ["끼임"] },
  { title: "화재 예방", description: "건조한 날씨로 인한 화기작업 화재 예방 및 소화설비 점검", hazards: ["화재·폭발"] },
];
const WINTER: SeasonalIssue[] = [
  { title: "한랭질환 예방", description: "방한 보호구 지급, 따뜻한 휴게시설 및 음료 제공", hazards: ["한랭질환"] },
  { title: "결빙 넘어짐 예방", description: "믹서트럭 사다리·작업통로·계단 결빙 제거 및 미끄럼 방지", hazards: ["넘어짐", "떨어짐"] },
  { title: "질식·화재 예방", description: "보온 양생 시 갈탄·난로 사용에 따른 일산화탄소 중독 및 화재 예방", hazards: ["질식", "화재·폭발"] },
];

export function seasonOf(month: number): "spring" | "summer" | "autumn" | "winter" {
  if (month >= 3 && month <= 5) return "spring";
  if (month >= 6 && month <= 8) return "summer";
  if (month >= 9 && month <= 11) return "autumn";
  return "winter";
}

export const SEASON_LABEL = { spring: "봄철", summer: "여름철", autumn: "가을철", winter: "겨울철" } as const;

export function seasonalIssues(date = new Date()): { season: keyof typeof SEASON_LABEL; issues: SeasonalIssue[] } {
  const season = seasonOf(date.getMonth() + 1);
  const map = { spring: SPRING, summer: SUMMER, autumn: AUTUMN, winter: WINTER };
  return { season, issues: map[season] };
}
