import { NextResponse } from "next/server";
import { connection } from "next/server";
import { localMode, missingFirebaseConfig } from "@/lib/firebase/config";
import { LOCAL_LOG_HINT } from "@/lib/platform-errors";
import { classifyInfraError } from "@/lib/infra-errors";
import { envApiMode } from "@/lib/ai/chat-format";

interface CheckResult {
  ok: boolean;
  code?: string;
  message?: string;
  hint?: string;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(Object.assign(new Error("timeout"), { code: "TIMEOUT" })), ms)),
  ]);
}

function describe(e: unknown): CheckResult {
  if (e instanceof Error && e.name === "AdminNotConfiguredError") {
    return { ok: false, code: "SERVER_NOT_CONFIGURED", message: e.message, hint: "Vercel 환경변수에 Firebase Admin 서비스 계정 값을 넣고 재배포하세요." };
  }
  if ((e as { code?: unknown })?.code === "TIMEOUT") {
    return { ok: false, code: "TIMEOUT", message: "서버가 Firebase에 제시간에 연결하지 못했습니다.", hint: "잠시 후 다시 확인하세요. 반복되면 서비스 계정 값과 Firestore 생성 여부를 확인하세요." };
  }
  const infra = classifyInfraError(e);
  if (infra) return { ok: false, code: infra.code, message: infra.message, hint: infra.hint };
  console.error("[health] check failed", e);
  return { ok: false, code: "UNKNOWN", message: "서버의 Firebase 연결 점검이 실패했습니다.", hint: localMode ? LOCAL_LOG_HINT : "Vercel → 프로젝트 → Logs에서 [health] 오류를 확인하세요." };
}

/** 실제 연결 점검: 서비스 계정 인증(액세스 토큰 발급) → Firestore 읽기 1회. 원본 오류 내용은 응답에 싣지 않는다. */
async function deepCheck(): Promise<{ module?: CheckResult; credential: CheckResult; firestore: CheckResult }> {
  // Firebase Admin 라이브러리를 여기서만 불러온다: 불러오기에 실패해도 이 점검 페이지는 응답하도록
  let mod: typeof import("@/server/firebase-admin");
  try {
    mod = await import("@/server/firebase-admin");
  } catch (e) {
    console.error("[health] firebase-admin load failed", e);
    const skipped = { ok: false, code: "SKIPPED", message: "서버 라이브러리를 불러오지 못해 점검하지 않았습니다." };
    return {
      module: {
        ok: false,
        code: "SERVER_MODULE_LOAD_FAILED",
        message: `서버가 Firebase Admin 라이브러리를 불러오지 못했습니다(Node.js ${process.version}).`,
        hint: localMode ? LOCAL_LOG_HINT : "Vercel → 프로젝트 → Logs에서 [health] firebase-admin load failed 오류 내용을 확인하세요. ERR_REQUIRE_ESM이면 package.json overrides(jwks-rsa → jose 5)가 배포에 반영됐는지 확인하세요.",
      },
      credential: skipped,
      firestore: skipped,
    };
  }
  const { adminApp, adminDb } = mod;
  let credential: CheckResult;
  try {
    const cred = adminApp().options.credential;
    if (cred) await withTimeout(cred.getAccessToken(), 8000);
    credential = { ok: true };
  } catch (e) {
    return { credential: describe(e), firestore: { ok: false, code: "SKIPPED", message: "서비스 계정 인증 실패로 점검하지 않았습니다." } };
  }
  try {
    await withTimeout(adminDb().collection("_health").doc("ping").get(), 8000);
    return { credential, firestore: { ok: true } };
  } catch (e) {
    return { credential, firestore: describe(e) };
  }
}

/**
 * 설정 상태 점검 (값은 노출하지 않고 설정 여부만 반환).
 * ?check=1 이면 서버가 실제로 Firebase에 인증·접속되는지까지 점검한다.
 */
export async function GET(req: Request) {
  await connection();
  const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  const clientProject = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const adminProject = process.env.FIREBASE_ADMIN_PROJECT_ID;
  // 서버(firebase-admin.ts)와 같은 기준: FIREBASE_ADMIN_PROJECT_ID가 없으면 웹 설정의 프로젝트 ID를 사용
  const adminMissing = emulator
    ? []
    : [
        !(adminProject || clientProject) && "FIREBASE_ADMIN_PROJECT_ID",
        !process.env.FIREBASE_ADMIN_CLIENT_EMAIL && "FIREBASE_ADMIN_CLIENT_EMAIL",
        !process.env.FIREBASE_ADMIN_PRIVATE_KEY && "FIREBASE_ADMIN_PRIVATE_KEY",
      ].filter((k): k is string => Boolean(k));
  const key = process.env.FIREBASE_ADMIN_PRIVATE_KEY ?? "";
  const wantCheck = new URL(req.url).searchParams.get("check") === "1";
  return NextResponse.json({
    ok: true,
    emulator,
    nodeVersion: process.version,
    firebaseClient: { configured: missingFirebaseConfig().length === 0, missing: missingFirebaseConfig() },
    firebaseAdmin: {
      configured: adminMissing.length === 0,
      missing: adminMissing,
      // 웹 설정과 서버 설정이 같은 Firebase 프로젝트인지(값은 노출하지 않음)
      sameProjectAsClient: clientProject && adminProject ? clientProject === adminProject : null,
      // FIREBASE_ADMIN_PROJECT_ID 없이 웹 설정의 프로젝트 ID를 대신 사용 중인지
      projectIdFromClientConfig: !adminProject && Boolean(clientProject),
      // 비공개 키 형식 점검(값은 노출하지 않음)
      privateKeyLooksValid: key ? /-----BEGIN PRIVATE KEY-----/.test(key.replace(/\\n/g, "\n")) && /-----END PRIVATE KEY-----/.test(key) : null,
      privateKeyHasQuotes: key ? /^["']|["']$/.test(key.trim()) : null,
    },
    ...(wantCheck && !emulator && adminMissing.length === 0 ? { serverCheck: await deepCheck() } : {}),
    openai: {
      configured: Boolean(process.env.OPENAI_API_KEY),
      textModelEnv: Boolean(process.env.OPENAI_TEXT_MODEL),
      imageModelEnv: Boolean(process.env.OPENAI_IMAGE_MODEL),
      baseUrlConfigured: Boolean(process.env.OPENAI_BASE_URL),
      apiModeEnv: envApiMode(),
    },
    initialAdminsConfigured: Boolean(process.env.INITIAL_SUPER_ADMIN_EMAILS),
  });
}
