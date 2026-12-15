import { NextResponse } from "next/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/server/firebase-admin";
import { handler, readJson } from "@/server/api";
import { requirePermission, requireSession } from "@/server/auth";
import { writeAudit } from "@/server/audit";
import { envApiMode, envChatJsonMode, getSettings } from "@/server/settings";

export const GET = handler(async (req: Request) => {
  const s = await requireSession(req);
  const settings = await getSettings(s.orgId);
  return NextResponse.json({
    settings,
    env: {
      textModel: process.env.OPENAI_TEXT_MODEL || "",
      imageModel: process.env.OPENAI_IMAGE_MODEL || "",
      apiMode: envApiMode(),
      chatJsonMode: envChatJsonMode(),
    },
  });
});

const price = z.number().min(0).max(1000);
const sizes = z.object({ "1024x1024": price, "1024x1536": price, "1536x1024": price });
const storedFile = z
  .object({
    path: z.string().max(500),
    url: z.url({ protocol: /^https?$/ }).max(2000),
    contentType: z.string().max(100),
    size: z.number().int().min(0),
    name: z.string().max(300),
  })
  .nullable();

const SettingsSchema = z
  .object({
    serviceNameEn: z.string().trim().min(1).max(60),
    serviceNameKo: z.string().trim().min(1).max(60),
    logo: storedFile,
    ai: z.object({
      textModel: z.string().trim().max(100).regex(/^[\w.\-:]*$/, "모델명에 허용되지 않는 문자가 있습니다."),
      imageModel: z.string().trim().max(100).regex(/^[\w.\-:]*$/, "모델명에 허용되지 않는 문자가 있습니다."),
      apiMode: z.enum(["", "responses", "chat"]).optional(),
      chatJsonMode: z.enum(["", "json_schema", "json_object", "prompt"]).optional(),
      defaultImageQuality: z.enum(["low", "medium", "high"]),
      defaultImageSize: z.enum(["1024x1024", "1024x1536", "1536x1024"]),
    }),
    cost: z.object({
      monthlyLimitUsd: z.number().min(0).max(100000),
      warnRatio: z.number().min(0.1).max(1),
      blockOnExceed: z.boolean(),
      pricingVerified: z.boolean(),
      pricingNote: z.string().max(500),
      pricing: z.object({
        textInputPerMTok: price,
        textOutputPerMTok: price,
        image: z.object({ low: sizes, medium: sizes, high: sizes }),
      }),
    }),
  })
  .partial();

/** 설정 변경 (최고관리자 전용). Firestore Rules는 settings 클라이언트 쓰기를 차단하므로 이 API로만 변경 가능. */
export const PUT = handler(async (req: Request) => {
  const s = await requirePermission(req, "settings.manage");
  const patch = SettingsSchema.parse(await readJson(req));
  const ref = adminDb().collection("settings").doc(s.orgId);
  const before = await getSettings(s.orgId);
  await ref.set({ ...patch, updatedAt: FieldValue.serverTimestamp(), updatedBy: s.uid }, { merge: true });
  await writeAudit(s, "settings.update", { type: "settings", id: s.orgId }, {
    changedKeys: Object.keys(patch),
    before: Object.fromEntries(Object.keys(patch).map((k) => [k, (before as unknown as Record<string, unknown>)[k]])),
  });
  return NextResponse.json({ settings: await getSettings(s.orgId) });
});
