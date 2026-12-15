/**
 * 앱의 JSON 오류가 아닌 응답(서버 함수 비정상 종료·시간 초과 등)을 원인·해결 방법이 있는 안내로 바꾼다.
 * Vercel은 이런 경우 x-vercel-error 헤더에 오류 코드를 싣는다.
 */
import { localMode } from "@/lib/firebase/config";

/** 로컬 설치판: 앱 서버 기록 위치 안내 */
export const LOCAL_LOG_HINT =
  "앱 서버 기록(%LOCALAPPDATA%\\SafetyContentStudio\\logs\\app.log, 시작 메뉴 [데이터 폴더 열기]에서 한 단계 위 폴더의 logs)의 마지막 부분에서 해당 시각의 오류를 확인하세요. 해결되지 않으면 그 내용을 관리자·개발 담당자에게 전달하세요(API 키가 보이면 가리세요).";

export function describePlatformError(
  status: number,
  vercelError: string | null,
  vercelId: string | null,
): { code: string; message: string; hint: string } {
  const ref = vercelId ? ` (요청 ID: ${vercelId})` : "";
  const logs = localMode
    ? LOCAL_LOG_HINT
    : `Vercel → 프로젝트 → Logs에서 해당 시각의 오류를 확인하세요${ref}. 배포 주소 뒤에 /api/health?check=1 을 열면 서버의 Firebase 연결을 직접 점검할 수 있습니다.`;
  if (vercelError === "FUNCTION_INVOCATION_TIMEOUT" || status === 504) {
    return {
      code: vercelError ?? "HTTP_504",
      message: `서버 응답 시간이 초과되었습니다 (${status}${vercelError ? `, ${vercelError}` : ""}).`,
      hint: `서버가 Firebase에 연결하지 못하고 있을 수 있습니다. 서비스 계정 값(FIREBASE_ADMIN_*)과 Firestore 데이터베이스 생성 여부를 확인하세요. ${logs}`,
    };
  }
  if (vercelError) {
    return {
      code: vercelError,
      message: `서버 함수가 비정상 종료되었습니다 (${status}, ${vercelError}).`,
      hint: `주로 서버 환경변수(FIREBASE_ADMIN_PRIVATE_KEY 형식 등) 문제입니다. ${logs}`,
    };
  }
  return {
    code: "HTTP_" + status,
    message: `요청 실패 (${status})`,
    hint: status >= 500 ? `${localMode ? "앱 서버 오류입니다(앱 결함일 수 있음). 다른 화면은 계속 쓸 수 있습니다." : "서버 오류입니다."} ${logs}` : "잠시 후 다시 시도하세요.",
  };
}
