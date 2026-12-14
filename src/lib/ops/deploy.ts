/**
 * 배포 스케줄러 정보(vercel.json의 crons와 일치시킬 것).
 * Vercel Hobby 요금제는 크론을 하루 1회만 허용하므로 기본값은 매일 00:00 UTC(= 09:00 KST).
 * Pro 이상이면 vercel.json의 schedule을 예: "*\/10 * * * *"(10분마다)로 바꿔 더 자주 실행할 수 있다.
 */
export const CRON_SCHEDULE = { expression: "0 0 * * *", description: "매일 1회 09:00(KST)" } as const;
