/**
 * 배포 설정(Firebase Admin·Firestore) 문제로 생기는 서버 오류를 원인·해결 방법이 있는 안내로 바꾼다(순수 함수).
 * 원본 오류 메시지(프로젝트 ID 등)는 응답에 그대로 싣지 않고, 서버 로그에만 남긴다.
 */
export interface InfraErrorInfo {
  status: number;
  code: string;
  message: string;
  hint: string;
}

const CONSOLE = "Firebase 콘솔";

export function classifyInfraError(e: unknown): InfraErrorInfo | null {
  if (!e || typeof e !== "object") return null;
  const err = e as { code?: unknown; message?: unknown };
  const code = typeof err.code === "string" ? err.code : typeof err.code === "number" ? String(err.code) : "";
  const msg = typeof err.message === "string" ? err.message : "";

  // 비공개 키 형식 오류(줄바꿈·따옴표 누락 등)
  if (/private key|PEM/i.test(msg)) {
    return {
      status: 503,
      code: "SERVER_CREDENTIAL_INVALID",
      message: "서버의 Firebase 비공개 키(FIREBASE_ADMIN_PRIVATE_KEY) 형식이 올바르지 않습니다.",
      hint: "서비스 계정 JSON의 private_key 값 전체(-----BEGIN PRIVATE KEY----- ~ -----END PRIVATE KEY-----)를 넣었는지, 줄바꿈이 \\n으로 들어갔는지 확인한 뒤 재배포하세요.",
    };
  }
  // 서비스 계정 인증 실패(키 삭제·이메일과 키 불일치·다른 프로젝트)
  if (code.includes("invalid-credential") || /invalid_grant|access token/i.test(msg) || code === "16") {
    return {
      status: 503,
      code: "SERVER_CREDENTIAL_INVALID",
      message: "서버가 Firebase 서비스 계정으로 인증하지 못했습니다.",
      hint: `${CONSOLE} → 프로젝트 설정 → 서비스 계정에서 새 비공개 키를 발급해 FIREBASE_ADMIN_PROJECT_ID·CLIENT_EMAIL·PRIVATE_KEY를 같은 JSON 값으로 다시 넣고 재배포하세요.`,
    };
  }
  // Firestore 데이터베이스 미생성
  if ((code === "5" || /NOT_FOUND/.test(msg)) && /database.*does not exist|does not exist.*database/i.test(msg)) {
    return {
      status: 503,
      code: "FIRESTORE_NOT_CREATED",
      message: "Firestore 데이터베이스가 아직 만들어지지 않았습니다.",
      hint: `${CONSOLE} → Firestore Database → [데이터베이스 만들기](프로덕션 모드)로 생성한 뒤 보안 규칙·인덱스를 배포하세요.`,
    };
  }
  // Firestore API 미사용·서비스 계정 권한 부족
  if (code === "7" || /PERMISSION_DENIED/.test(msg)) {
    return {
      status: 503,
      code: "SERVER_PERMISSION_DENIED",
      message: "서버 서비스 계정이 Firestore에 접근할 권한이 없습니다.",
      hint: "서비스 계정이 앱과 같은 Firebase 프로젝트의 것인지, Firestore 데이터베이스가 생성되어 있는지 확인하세요(Firestore를 처음 만들면 API가 켜지기까지 몇 분 걸릴 수 있습니다).",
    };
  }
  return null;
}

/** ID 토큰이 다른 Firebase 프로젝트에서 발급된 경우(웹 설정과 서버 설정이 서로 다른 프로젝트) */
export function isProjectMismatch(e: unknown): boolean {
  const msg = (e as { message?: unknown })?.message;
  return typeof msg === "string" && /incorrect "(aud|iss)"/i.test(msg);
}
