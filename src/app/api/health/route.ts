import { NextResponse } from "next/server";
import { connection } from "next/server";
import { missingFirebaseConfig } from "@/lib/firebase/config";

/** 설정 상태 점검 (값은 노출하지 않고 설정 여부만 반환) */
export async function GET() {
  await connection();
  const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  const adminMissing = emulator
    ? []
    : ["FIREBASE_ADMIN_PROJECT_ID", "FIREBASE_ADMIN_CLIENT_EMAIL", "FIREBASE_ADMIN_PRIVATE_KEY"].filter((k) => !process.env[k]);
  return NextResponse.json({
    ok: true,
    emulator,
    firebaseClient: { configured: missingFirebaseConfig().length === 0, missing: missingFirebaseConfig() },
    firebaseAdmin: { configured: adminMissing.length === 0, missing: adminMissing },
    openai: {
      configured: Boolean(process.env.OPENAI_API_KEY),
      textModelEnv: Boolean(process.env.OPENAI_TEXT_MODEL),
      imageModelEnv: Boolean(process.env.OPENAI_IMAGE_MODEL),
    },
    initialAdminsConfigured: Boolean(process.env.INITIAL_SUPER_ADMIN_EMAILS),
  });
}
