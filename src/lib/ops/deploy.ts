/**
 * 스케줄러 정보(화면 표시용).
 * 로컬 설치판은 실행기(local/launcher.mjs)가 앱이 켜져 있는 동안 1시간마다 /api/cron/tick을 호출한다.
 */
export const CRON_SCHEDULE = { expression: "0 * * * *", description: "1시간마다(앱이 켜져 있을 때)" } as const;
