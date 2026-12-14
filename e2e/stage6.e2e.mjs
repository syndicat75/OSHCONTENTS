/**
 * 6단계(운영 자동화) E2E 시나리오 — Firebase 에뮬레이터 + Next.js dev + Chromium + OpenAI 모의 서버 + Web Push 모의 서버(HTTPS)
 * - 콘텐츠 캘린더: 반복 일정 프리셋(매주 월요일) → 목록 보기 반복 전개 → 이 날짜만 제외 → 월·주 보기
 * - 일정 알림: 크론(CRON_SECRET) 인증 → 알림 1회 발송(중복 없음) → 알림 벨·알림 센터 → 모두 읽음
 * - Web Push: VAPID 설정 → 구독(https만) → 테스트 발송(aes128gcm·VAPID 헤더) → 만료(410) 구독 자동 삭제
 * - 예약 작업: 유료 동의 없이 저장 400 → 화면에서 AI 초안 예약 등록 → 비용 확인 후 실행 → '적용 대기' 초안 → 사용자가 불러와 적용
 *   → 무료 초안 실행 → 실패(원인·해결 안내) → 다시 실행 → 예약 시각 도래 시 중복 없이 1건 생성 → 취소·재실행·중복 실행 409
 * - 검토·승인: 검토 요청 → 수정 요청(의견 필수) → 재요청 → 승인 → 게시 완료, 승인 이력·검토 센터, 열람자 403
 * - 통계 CSV(BOM), API 사용량(월별·기능별·CSV·OpenAI 실제 비용 카드), 대시보드 다가오는 일정
 */
import { spawn, spawnSync } from "node:child_process";
import { createECDH, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import https from "node:https";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
import { startMockOpenAI } from "./mock-openai.mjs";
const { chromium } = require("playwright");
const webpush = require("web-push");

const PORT = 3106;
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.E2E_SCREENSHOT_DIR || "test-results/e2e";
mkdirSync(SHOTS, { recursive: true });
const TMP = "test-results/e2e-tmp";
mkdirSync(TMP, { recursive: true });

/* ---- Web Push 모의 서버(자체 서명 HTTPS) ---- */
const PUSH_PORT = 3443;
const certFile = `${TMP}/push-cert.pem`;
const keyFile = `${TMP}/push-key.pem`;
const gen = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", keyFile, "-out", certFile, "-days", "2", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { stdio: "pipe" });
if (gen.status !== 0) {
  console.error("openssl로 테스트 인증서를 만들지 못했습니다.", gen.stderr?.toString());
  process.exit(1);
}
// dev 서버가 모의 푸시 서버 인증서를 신뢰하도록(기존 추가 CA 유지)
const caBundle = `${TMP}/push-ca-bundle.pem`;
const extra = process.env.NODE_EXTRA_CA_CERTS && existsSync(process.env.NODE_EXTRA_CA_CERTS) ? readFileSync(process.env.NODE_EXTRA_CA_CERTS, "utf8") + "\n" : "";
writeFileSync(caBundle, extra + readFileSync(certFile, "utf8"));
const pushLog = [];
const pushServer = https.createServer({ key: readFileSync(keyFile), cert: readFileSync(certFile) }, (req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    pushLog.push({ url: req.url, encoding: req.headers["content-encoding"], auth: req.headers.authorization ?? "", ttl: req.headers.ttl, bytes: Buffer.concat(chunks).length });
    res.writeHead(req.url.includes("/gone") ? 410 : 201);
    res.end();
  });
});
await new Promise((r) => pushServer.listen(PUSH_PORT, "127.0.0.1", r));

const vapid = webpush.generateVAPIDKeys();
const CRON_SECRET = randomBytes(24).toString("hex");

const env = {
  ...process.env,
  NEXT_PUBLIC_USE_FIREBASE_EMULATOR: "true",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-scs",
  FIREBASE_ADMIN_PROJECT_ID: "demo-scs",
  FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099",
  FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080",
  FIREBASE_STORAGE_EMULATOR_HOST: process.env.FIREBASE_STORAGE_EMULATOR_HOST || "127.0.0.1:9199",
  INITIAL_SUPER_ADMIN_EMAILS: "admin@test.local,studio@test.local,design@test.local,safety@test.local,edu@test.local,ops@test.local",
  OPENAI_API_KEY: "sk-mock-e2e",
  OPENAI_BASE_URL: "http://127.0.0.1:3199/v1",
  OPENAI_TEXT_MODEL: "mock-text-model",
  OPENAI_IMAGE_MODEL: "mock-image-model",
  OPENAI_ADMIN_KEY: "sk-admin-mock-e2e",
  OPENAI_ADMIN_BASE_URL: "http://127.0.0.1:3199/v1",
  CRON_SECRET,
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  VAPID_SUBJECT: "mailto:ops@example.com",
  NODE_EXTRA_CA_CERTS: caBundle,
  NEXT_TELEMETRY_DISABLED: "1",
};

let passed = 0;
const failures = [];
let shotPage = null;
async function step(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✔ ${name}`);
  } catch (e) {
    failures.push(name);
    if (shotPage) await shotPage.screenshot({ path: `${SHOTS}/s6-fail-${failures.length}.png` }).catch(() => {});
    console.log(`  ✘ ${name}\n    ${String(e?.message ?? e).split("\n").slice(0, 8).join("\n    ")}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("dev 서버가 시작되지 않았습니다.");
}

try {
  await fetch(`${BASE}/api/health`);
  console.error(`포트 ${PORT}에서 이미 서버가 실행 중입니다. 종료 후 다시 실행하세요.`);
  process.exit(1);
} catch {}

const { server: mock, log: mockLog } = await startMockOpenAI(3199);
const server = spawn("node_modules/.bin/next", ["dev", "-p", String(PORT), "-H", "127.0.0.1"], { env, stdio: ["ignore", "pipe", "pipe"], detached: true });
const stopServer = () => {
  try {
    process.kill(-server.pid, "SIGTERM");
  } catch {}
  mock.close();
  pushServer.close();
};
process.on("exit", stopServer);
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));

async function tokenOf(p) {
  return p.evaluate(async () => {
    const db = indexedDB.open("firebaseLocalStorageDb");
    return await new Promise((res) => {
      db.onsuccess = () => {
        const all = db.result.transaction("firebaseLocalStorage", "readonly").objectStore("firebaseLocalStorage").getAll();
        all.onsuccess = () => res(all.result[0]?.value?.stsTokenManager?.accessToken);
      };
    });
  });
}
async function api(p, path, init = {}) {
  const token = await tokenOf(p);
  const r = await fetch(`${BASE}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const text = await r.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {}
  return { status: r.status, body, raw: text };
}

/* ---- 에뮬레이터 직접 접근(관리자 권한, 테스트 준비·검증용) ---- */
const FS = `http://${env.FIRESTORE_EMULATOR_HOST}/v1/projects/demo-scs/databases/(default)/documents`;
const OWNER = { Authorization: "Bearer owner", "Content-Type": "application/json" };
const toValue = (v) =>
  v === null ? { nullValue: null }
    : v instanceof Date ? { timestampValue: v.toISOString() }
    : Array.isArray(v) ? { arrayValue: { values: v.map(toValue) } }
    : typeof v === "boolean" ? { booleanValue: v }
    : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
    : typeof v === "object" ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toValue(x)])) } }
    : { stringValue: String(v) };
const fromValue = (v) =>
  "nullValue" in v ? null
    : "stringValue" in v ? v.stringValue
    : "booleanValue" in v ? v.booleanValue
    : "integerValue" in v ? Number(v.integerValue)
    : "doubleValue" in v ? v.doubleValue
    : "timestampValue" in v ? v.timestampValue
    : "arrayValue" in v ? (v.arrayValue.values ?? []).map(fromValue)
    : "mapValue" in v ? Object.fromEntries(Object.entries(v.mapValue.fields ?? {}).map(([k, x]) => [k, fromValue(x)]))
    : undefined;
const seed = async (col, id, data) => {
  const r = await fetch(`${FS}/${col}?documentId=${id}`, { method: "POST", headers: OWNER, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, toValue(v)])) }) });
  if (!r.ok) throw new Error(`시드 실패 ${col}/${id}: ${r.status} ${await r.text()}`);
};
const getDoc = async (path) => {
  const r = await fetch(`${FS}/${path}`, { headers: OWNER });
  if (r.status === 404) return null;
  const j = await r.json();
  return Object.fromEntries(Object.entries(j.fields ?? {}).map(([k, v]) => [k, fromValue(v)]));
};
const patchDoc = async (path, data) => {
  const mask = Object.keys(data).map((k) => `updateMask.fieldPaths=${k}`).join("&");
  const r = await fetch(`${FS}/${path}?${mask}`, { method: "PATCH", headers: OWNER, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, toValue(v)])) }) });
  if (!r.ok) throw new Error(`수정 실패 ${path}: ${r.status} ${await r.text()}`);
};
const queryDocs = async (col, field, value) => {
  const r = await fetch(`${FS}:runQuery`, { method: "POST", headers: OWNER, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: col }], where: { fieldFilter: { field: { fieldPath: field }, op: "EQUAL", value: toValue(value) } } } }) });
  const rows = await r.json();
  return rows.filter((x) => x.document).map((x) => ({ id: x.document.name.split("/").pop(), ...Object.fromEntries(Object.entries(x.document.fields ?? {}).map(([k, v]) => [k, fromValue(v)])) }));
};

/** KST 날짜·시각 */
const kst = (d) => {
  const s = new Date(d.getTime() + 9 * 3_600_000).toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
};

const browser = await chromium.launch();
try {
  await waitForServer();
  console.log("dev 서버 준비 완료 (OpenAI·Web Push 모의 서버 사용)");
  // 첫 컴파일이 느려(Turbopack) 주요 화면을 미리 한 번씩 요청해 둔다
  for (const path of ["/login", "/dashboard", "/calendar", "/notifications", "/poster/x", "/projects/x", "/reviews", "/analytics", "/usage"]) {
    await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(180_000) }).catch(() => {});
  }
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", acceptDownloads: true, timezoneId: "Asia/Seoul" });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on("pageerror", (e) => consoleErrors.push(String(e)));
  const apiErrors = [];
  page.on("response", async (r) => {
    if (r.url().includes("/api/") && r.status() >= 500) apiErrors.push(`${r.status()} ${r.url()} ${await r.text().catch(() => "")}`);
  });
  page.setDefaultTimeout(30000);
  shotPage = page;

  async function signUp(p, email, name) {
    await p.goto(`${BASE}/login`, { timeout: 120_000 });
    await p.getByRole("tab", { name: "회원가입" }).click();
    await p.getByLabel("이름").fill(name);
    await p.getByLabel("이메일").fill(email);
    await p.getByLabel("비밀번호").fill("Passw0rd!23");
    await p.getByRole("button", { name: "회원가입", exact: true }).click();
    await p.waitForURL("**/dashboard", { timeout: 60000 });
  }
  const vis = (testId) => page.locator(`[data-testid="${testId}"]:visible`);
  const confirmAlert = async (label) => {
    const d = page.getByRole("alertdialog");
    await d.waitFor();
    await d.getByRole("button", { name: label, exact: true }).click();
    await d.waitFor({ state: "detached" });
  };
  const dl = async (testId) => {
    const [d] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), vis(testId).click()]);
    const file = `${TMP}/s6-${d.suggestedFilename()}`;
    await d.saveAs(file);
    return { buf: readFileSync(file), name: d.suggestedFilename() };
  };

  let uid = "";
  let orgId = "";
  await step("최고관리자 가입 및 비용 한도 설정", async () => {
    await signUp(page, "ops@test.local", "운영담당");
    await page.getByTestId("user-menu").getByText("최고관리자").waitFor();
    const cur = await api(page, "/api/settings");
    const cost = { ...cur.body.settings.cost, monthlyLimitUsd: 50, blockOnExceed: true };
    const r = await api(page, "/api/settings", { method: "PUT", body: JSON.stringify({ cost }) });
    assert(r.status === 200, `설정 저장 실패 ${r.status} ${r.raw}`);
    const token = await tokenOf(page);
    uid = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).user_id;
    orgId = (await getDoc(`users/${uid}`)).orgId;
    assert(orgId, "조직 ID 없음");
  });

  /* ------------------------- 콘텐츠 캘린더 ------------------------- */
  await step("캘린더: '매주 월요일 웹툰 기획' 반복 일정 등록 → 목록에 반복 전개", async () => {
    await page.goto(`${BASE}/calendar`);
    await vis("calendar-board").waitFor();
    await vis("cal-preset").filter({ hasText: "매주 월요일" }).click();
    const d = page.getByTestId("event-dialog");
    await d.waitFor();
    assert((await d.locator("#ev-title").inputValue()) === "신규 안전보건 웹툰 기획", "프리셋 제목 불일치");
    await d.getByTestId("ev-recurrence-text").waitFor();
    assert((await d.getByTestId("ev-recurrence-text").innerText()).includes("월"), "반복 설명에 월요일 없음");
    await d.getByTestId("ev-save").click();
    await d.waitFor({ state: "detached" });
    await vis("cal-view-list").click();
    const items = vis("cal-list").getByTestId("cal-item").filter({ hasText: "신규 안전보건 웹툰 기획" });
    await items.first().waitFor();
    const n = await items.count();
    assert(n >= 8 && n <= 9, `60일 목록의 매주 반복 ${n}건`);
  });

  await step("캘린더: 반복 일정 중 한 날짜만 제외(다른 반복은 유지)", async () => {
    const items = vis("cal-list").getByTestId("cal-item").filter({ hasText: "신규 안전보건 웹툰 기획" });
    const before = await items.count();
    await items.nth(1).click();
    await page.getByTestId("cal-detail").waitFor();
    await page.getByTestId("cal-skip").click();
    await confirmAlert("제외");
    await page.waitForFunction(
      ([n]) => [...document.querySelectorAll('[data-testid="cal-list"] [data-testid="cal-item"]')].filter((e) => e.offsetParent && e.textContent.includes("신규 안전보건 웹툰 기획")).length === n,
      [before - 1],
    );
    const ev = (await queryDocs("calendarEvents", "orgId", orgId)).find((e) => e.title === "신규 안전보건 웹툰 기획");
    assert(ev && ev.exdates.length === 1 && ev.hasReminders === true, `제외일 저장 실패 ${JSON.stringify(ev?.exdates)}`);
  });

  await step("캘린더: 월·주 보기 전환", async () => {
    await vis("cal-view-month").click();
    await vis("cal-month-grid").waitFor();
    await vis("cal-view-week").click();
    await vis("cal-week").waitFor();
    await page.screenshot({ path: `${SHOTS}/s6-calendar-week.png` });
    await vis("cal-view-month").click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/s6-calendar-month.png` });
  });

  /* ------------------------- 일정 알림 · 크론 ------------------------- */
  await step("크론: CRON_SECRET 없이 401, 사용자 토큰으로도 401", async () => {
    const r1 = await fetch(`${BASE}/api/cron/tick`);
    assert(r1.status === 401, `무인증 크론 ${r1.status}`);
    const r2 = await fetch(`${BASE}/api/cron/tick`, { headers: { Authorization: `Bearer ${await tokenOf(page)}` } });
    assert(r2.status === 401, `사용자 토큰 크론 ${r2.status}`);
  });

  await step("일정 알림: 크론 1회 발송, 다시 실행해도 중복 없음", async () => {
    const now = new Date();
    const at = kst(new Date(now.getTime() + 30 * 60_000));
    await seed("calendarEvents", "remTest1", {
      orgId, ownerId: uid, ownerName: "운영담당", title: "안전점검 회의", type: "review", date: at.date, time: at.time, note: "",
      projectId: null, recurrence: { freq: "none", interval: 1, byWeekday: [], monthlyMode: "date", nth: 1, until: "" }, exdates: [], reminders: [60], hasReminders: true,
      deleted: false, createdAt: new Date(now.getTime() - 2 * 3_600_000), updatedAt: new Date(now.getTime() - 2 * 3_600_000), updatedBy: uid,
    });
    const auth = { Authorization: `Bearer ${CRON_SECRET}` };
    const r1 = await (await fetch(`${BASE}/api/cron/tick`, { headers: auth })).json();
    assert(r1.reminders >= 1, `알림 발송 0건 ${JSON.stringify(r1)}`);
    const r2 = await (await fetch(`${BASE}/api/cron/tick`, { headers: auth })).json();
    assert(r2.reminders === 0, `중복 알림 ${r2.reminders}건`);
    const notes = (await queryDocs("notifications", "uid", uid)).filter((n) => n.title.includes("안전점검 회의"));
    assert(notes.length === 1 && notes[0].kind === "reminder", `알림 ${notes.length}건`);
    const status = await getDoc("systemStatus/cron");
    assert(status?.lastSource === "cron" && status.lastCronAt, "크론 실행 기록 없음");
  });

  await step("알림 벨·알림 센터에 표시, 모두 읽음 처리", async () => {
    await page.goto(`${BASE}/dashboard`);
    await vis("notification-count").waitFor();
    await vis("notification-bell").click();
    await page.getByRole("menu").getByText("안전점검 회의").first().waitFor();
    await page.getByTestId("notification-all").click();
    await page.waitForURL("**/notifications");
    await vis("notification-list").getByText("안전점검 회의").first().waitFor();
    await vis("mark-all-read").click();
    await vis("notification-count").waitFor({ state: "detached" });
    // 화면은 낙관적으로 먼저 갱신되므로 서버 반영을 기다린다
    let unread = [];
    for (let i = 0; i < 20; i++) {
      unread = (await queryDocs("notifications", "uid", uid)).filter((n) => !n.read);
      if (!unread.length) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    assert(unread.length === 0, `읽지 않은 알림 ${unread.length}건 ${unread.map((n) => n.title)}`);
  });

  /* ------------------------- Web Push ------------------------- */
  await step("Web Push: 설정 확인, https 구독만 허용", async () => {
    const cfg = await api(page, "/api/push/config");
    assert(cfg.body.configured === true && cfg.body.publicKey === vapid.publicKey, `푸시 설정 ${cfg.raw}`);
    assert(!cfg.raw.includes(vapid.privateKey), "개인키가 노출됨");
    await vis("push-settings").waitFor();
    await vis("push-status").waitFor();
    const ecdh = createECDH("prime256v1");
    ecdh.generateKeys();
    const keys = { p256dh: ecdh.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url") };
    const bad = await api(page, "/api/push/subscribe", { method: "POST", body: JSON.stringify({ endpoint: `http://127.0.0.1:${PUSH_PORT}/push/plain`, keys }) });
    assert(bad.status === 400, `http 구독 허용 ${bad.status}`);
    for (const path of ["ok", "gone"]) {
      const r = await api(page, "/api/push/subscribe", { method: "POST", body: JSON.stringify({ endpoint: `https://127.0.0.1:${PUSH_PORT}/push/${path}`, keys, device: `e2e-${path}` }) });
      assert(r.status === 200, `구독 실패 ${r.status} ${r.raw}`);
    }
  });

  await step("Web Push: 테스트 발송(암호화·VAPID) → 만료 구독 삭제", async () => {
    const r = await api(page, "/api/push/test", { method: "POST" });
    assert(r.status === 200, `테스트 발송 ${r.status} ${r.raw}`);
    assert(r.body.push.sent === 1 && r.body.push.failed === 1, `발송 결과 ${JSON.stringify(r.body.push)}`);
    const ok = pushLog.find((x) => x.url === "/push/ok");
    assert(ok && ok.encoding === "aes128gcm" && /^vapid t=/.test(ok.auth) && ok.bytes > 0, `푸시 요청 형식 ${JSON.stringify(ok)}`);
    const subs = await queryDocs("pushSubscriptions", "uid", uid);
    assert(subs.length === 1 && subs[0].device === "e2e-ok", `만료 구독이 남음 ${subs.map((s) => s.device)}`);
  });

  /* ------------------------- 예약 작업 ------------------------- */
  const today = kst(new Date()).date;
  const base = { startDate: today, time: "08:00", recurrence: { freq: "weekly", interval: 1, byWeekday: [1], monthlyMode: "date", nth: 1, until: "" }, enabled: true, costCapUsd: 1 };
  await step("예약 작업: 유료 작업은 비용 동의 없이 저장 불가(400)", async () => {
    const r = await api(page, "/api/schedules", { method: "POST", body: JSON.stringify({ ...base, name: "동의 없음", kind: "planner.recommend", params: { criteria: ["seasonal"], count: 5 } }) });
    assert(r.status === 400 && r.body?.error?.code === "CONSENT_REQUIRED", `예상 400 CONSENT_REQUIRED, 실제 ${r.status} ${r.raw}`);
  });

  let posterJobId = "";
  await step("예약 작업: 화면에서 포스터 AI 초안 예약 등록(비용 동의·상한)", async () => {
    await page.goto(`${BASE}/calendar?tab=automation`);
    await vis("automation-panel").waitFor();
    await vis("ops-status").waitFor();
    await vis("schedule-add").click();
    const d = page.getByTestId("schedule-dialog");
    await d.waitFor();
    await d.locator("#sc-name").fill("월요일 안전 포스터 초안");
    await d.locator("#sc-kind").selectOption("content.draft");
    await d.locator("#sc-ctype").selectOption("poster");
    await d.locator("#sc-title").fill("{week} 안전 포스터");
    await d.getByTestId("sc-aidraft").click();
    await d.getByTestId("sc-paid").waitFor();
    await d.getByTestId("sc-save").click();
    await page.getByText("비용 사용에 동의").first().waitFor({ timeout: 5000 }).catch(() => {});
    assert(await d.isVisible(), "동의 없이 저장됨");
    await d.locator("#sc-cap").fill("1");
    await d.getByTestId("sc-consent").check();
    await d.getByTestId("sc-save").click();
    await d.waitFor({ state: "detached" });
    await vis("schedule-row").filter({ hasText: "월요일 안전 포스터 초안" }).waitFor();
  });

  await step("예약 작업: 지금 실행(비용 확인) → 성공, 초안은 '적용 대기'로 저장", async () => {
    const row = vis("schedule-row").filter({ hasText: "월요일 안전 포스터 초안" });
    await row.getByTestId("schedule-run").click();
    await confirmAlert("실행");
    const job = vis("job-row").filter({ hasText: "월요일 안전 포스터 초안" }).first();
    await job.and(page.locator('[data-status="succeeded"]')).waitFor({ timeout: 90000 });
    const jobs = (await queryDocs("jobs", "orgId", orgId)).filter((j) => j.scheduleName === "월요일 안전 포스터 초안");
    assert(jobs.length === 1 && jobs[0].status === "succeeded" && jobs[0].trigger === "manual", `작업 상태 ${JSON.stringify(jobs.map((j) => j.status))}`);
    posterJobId = jobs[0].id;
    const c = await getDoc(`contents/sch_${posterJobId}`);
    assert(c?.pendingProposal?.api === "copy" && c.pendingProposal.data.copy, "적용 대기 초안 없음");
    assert(c.copy === null, "초안이 승인 없이 적용됨");
    const p = await getDoc(`projects/sch_${posterJobId}`);
    assert(p.status === "planning" && p.tags.includes("예약생성"), `프로젝트 상태 ${p.status}`);
    const logs = (await queryDocs("aiUsageLogs", "orgId", orgId)).filter((l) => l.projectId === `sch_${posterJobId}`);
    assert(logs.length === 1, `사용 기록 ${logs.length}건`);
  });

  await step("적용 대기 초안: 사용자가 불러와 [적용]해야 반영", async () => {
    await page.goto(`${BASE}/poster/sch_${posterJobId}`);
    await page.getByTestId("step-copy").click();
    await vis("pending-proposal").waitFor();
    await vis("pending-load").click();
    await vis("copy-proposal").waitFor();
    await vis("apply-copy").click();
    await page.waitForFunction(() => document.querySelector("#pc-title")?.value.length > 0);
    await vis("pending-proposal").waitFor({ state: "detached" });
    let c = null;
    for (let i = 0; i < 20; i++) {
      c = await getDoc(`contents/sch_${posterJobId}`);
      if (c.copy && c.pendingProposal === null) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    assert(c.copy && c.pendingProposal === null, `적용 후 상태 불일치 copy=${Boolean(c.copy)} pending=${Boolean(c.pendingProposal)}`);
  });

  let webtoonProject = "";
  await step("무료 초안 예약(AI 호출 없음) 실행 → 기획 예정 프로젝트 생성", async () => {
    const calls = mockLog.length;
    const r = await api(page, "/api/schedules", { method: "POST", body: JSON.stringify({ ...base, name: "주간 웹툰 기획", kind: "content.draft", params: { contentType: "webtoon", titleTemplate: "{date} 안전보건 웹툰", topic: "지게차" } }) });
    assert(r.status === 200, `등록 실패 ${r.status} ${r.raw}`);
    const run = await api(page, `/api/schedules/${r.body.id}/run`, { method: "POST", body: "{}" });
    assert(run.status === 200 && run.body.status === "succeeded", `실행 ${run.status} ${run.raw}`);
    assert(mockLog.length === calls, "무료 작업에서 AI가 호출됨");
    webtoonProject = `sch_${run.body.jobId}`;
    const p = await getDoc(`projects/${webtoonProject}`);
    assert(p.name === `${today} 안전보건 웹툰` && p.contentType === "webtoon", `프로젝트 ${JSON.stringify(p?.name)}`);
  });

  let failId = "";
  await step("실패 작업: 원인·해결 안내 표시, 실패 알림 → 다시 실행", async () => {
    await seed("legalReferences", "lawManual1", { orgId, ownerId: uid, ownerName: "운영담당", lawName: "산업안전보건기준에 관한 규칙", article: "제42조", title: "추락의 방지", content: "…", deleted: false, tags: [], source: { status: "unverified" }, createdAt: new Date(), updatedAt: new Date(), updatedBy: uid });
    const r = await api(page, "/api/schedules", { method: "POST", body: JSON.stringify({ ...base, name: "법령 개정 확인", kind: "laws.check", params: { lawIds: ["lawManual1"] } }) });
    assert(r.status === 200, `등록 실패 ${r.status} ${r.raw}`);
    const run = await api(page, `/api/schedules/${r.body.id}/run`, { method: "POST", body: "{}" });
    assert(run.status === 200 && run.body.status === "failed", `실패 처리 안 됨 ${run.raw}`);
    failId = run.body.jobId;
    await page.goto(`${BASE}/calendar?tab=automation`);
    const row = vis("job-row").filter({ hasText: "법령 개정 확인" }).first();
    await row.getByTestId("job-error").getByText("국가법령정보센터").waitFor();
    const fail = (await queryDocs("notifications", "uid", uid)).find((n) => n.title.includes("법령 개정 확인"));
    assert(fail, "실패 알림 없음");
    await row.getByTestId("job-retry").click();
    await vis("job-row").filter({ hasText: "법령 개정 확인" }).and(page.locator('[data-status="queued"]')).first().waitFor();
    const dup = await api(page, `/api/schedules/${r.body.id}/run`, { method: "POST", body: "{}" });
    assert(dup.status === 409 && dup.body.error.code === "DUPLICATE_RUNNING", `중복 실행 허용 ${dup.status}`);
    const c = await api(page, `/api/jobs/${failId}/cancel`, { method: "POST" });
    assert(c.status === 200, `취소 실패 ${c.status} ${c.raw}`);
    assert((await getDoc(`jobs/${failId}`)).status === "canceled", "취소 상태 아님");
  });

  await step("예약 시각 도래: 같은 시각은 1건만 생성(중복 방지) → 화면에서 취소", async () => {
    const r = await api(page, "/api/schedules", { method: "POST", body: JSON.stringify({ ...base, name: "공식기관 자료 수집", kind: "intel.collect", params: { sourceIds: [] } }) });
    assert(r.status === 200, `등록 실패 ${r.status} ${r.raw}`);
    const sid = r.body.id;
    const past = new Date(Date.now() - 5 * 60_000);
    past.setSeconds(0, 0);
    await patchDoc(`schedules/${sid}`, { nextRunAt: past });
    const t1 = await api(page, "/api/ops/tick", { method: "POST", body: JSON.stringify({ parts: ["schedules"] }) });
    assert(t1.status === 200 && t1.body.enqueued === 1, `생성 ${t1.raw}`);
    await patchDoc(`schedules/${sid}`, { nextRunAt: past });
    const t2 = await api(page, "/api/ops/tick", { method: "POST", body: JSON.stringify({ parts: ["schedules"] }) });
    assert(t2.status === 200 && t2.body.enqueued === 0, `중복 생성 ${t2.raw}`);
    const jobs = await queryDocs("jobs", "scheduleId", sid);
    assert(jobs.length === 1 && jobs[0].status === "queued" && jobs[0].trigger === "schedule", `작업 ${jobs.length}건`);
    const next = await getDoc(`schedules/${sid}`);
    assert(new Date(next.nextRunAt) > new Date(), "다음 실행 시각이 갱신되지 않음");
    await page.reload();
    const row = vis("job-row").filter({ hasText: "공식기관 자료 수집" }).first();
    await row.getByTestId("job-cancel").click();
    await vis("job-row").filter({ hasText: "공식기관 자료 수집" }).and(page.locator('[data-status="canceled"]')).first().waitFor();
    await page.screenshot({ path: `${SHOTS}/s6-automation.png` });
  });

  /* ------------------------- 검토·승인 ------------------------- */
  await step("검토·승인: 검토 요청 → 수정 요청(의견 필수) → 재요청 → 승인 → 게시 완료", async () => {
    await page.goto(`${BASE}/projects/${webtoonProject}`);
    const panel = vis("workflow-panel");
    await panel.waitFor();
    const wf = async (a, status) => {
      await panel.getByTestId(`wf-${a}`).click();
      let cur = "";
      for (let i = 0; i < 60 && cur !== status; i++) {
        cur = (await getDoc(`projects/${webtoonProject}`)).status;
        if (cur !== status) await new Promise((r) => setTimeout(r, 500));
      }
      assert(cur === status, `${a} 후 상태 ${cur}`);
      // 화면(실시간 구독)에도 반영된 뒤 다음 동작
      await panel.getByTestId(`wf-${a}`).waitFor({ state: "detached" }).catch(() => {});
      await panel.locator("button[disabled]").first().waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
    };
    await wf("requestReview", "reviewPending");
    const noNote = await api(page, `/api/projects/${webtoonProject}/workflow`, { method: "POST", body: JSON.stringify({ action: "requestRevision", note: "" }) });
    assert(noNote.status === 400, `의견 없는 수정 요청 허용 ${noNote.status}`);
    await panel.getByTestId("workflow-note").fill("3컷 대사에 보호구 착용 문구를 추가해 주세요.");
    await wf("requestRevision", "revisionRequested");
    await panel.getByTestId("review-note").getByText("보호구 착용").waitFor();
    await wf("requestReview", "reviewPending");
    await wf("approve", "approved");
    await wf("publish", "published");
    await panel.getByTestId("approval-history").locator("li").nth(4).waitFor();
    const recs = (await queryDocs("approvalRecords", "projectId", webtoonProject)).map((r) => r.action).sort();
    assert(JSON.stringify(recs) === JSON.stringify(["approve", "publish", "requestReview", "requestReview", "requestRevision"].sort()), `이력 ${recs}`);
    const bad = await api(page, `/api/projects/${webtoonProject}/workflow`, { method: "POST", body: JSON.stringify({ action: "approve" }) });
    assert(bad.status === 409 || bad.status === 400, `게시 완료 건 재승인 허용 ${bad.status}`);
  });

  await step("검토 센터: 승인 이력 탭", async () => {
    await page.goto(`${BASE}/reviews?tab=history`);
    await vis("approval-log").getByText(`${today} 안전보건 웹툰`).first().waitFor();
    await vis("tab-queue").click();
    // 게시 완료되어 검토 대기는 비어 있어야 함
    await page.getByText("검토 대기 중인 콘텐츠가 없습니다.").first().waitFor();
  });

  /* ------------------------- 통계 · 비용 ------------------------- */
  await step("통계: 프로젝트 목록 CSV(BOM·머리글)", async () => {
    await page.goto(`${BASE}/analytics`);
    await vis("analytics").waitFor();
    const { buf, name } = await dl("csv-projects");
    void name; // 헤드리스 Chromium은 한글 파일명을 'download'로 보고할 수 있어 내용으로 확인
    const text = buf.toString("utf8");
    assert(text.charCodeAt(0) === 0xfeff, "BOM 없음");
    assert(text.includes("프로젝트명") && text.includes("안전보건 웹툰"), "CSV 내용 누락");
    await page.screenshot({ path: `${SHOTS}/s6-analytics.png` });
  });

  await step("API 사용량: 기능별·월별·CSV, OpenAI 실제 비용(관리자 키) 카드", async () => {
    await page.goto(`${BASE}/usage`);
    await vis("usage-by-feature").waitFor();
    await vis("actual-total").getByText("1.75").waitFor();
    assert(mockLog.some((l) => l.path === "/v1/organization/costs"), "Costs API 미호출");
    const { buf } = await dl("usage-csv");
    const text = buf.toString("utf8");
    assert(text.includes("예상 비용(USD)") && text.includes("mock-text-model"), "사용 기록 CSV 내용 누락");
    await page.screenshot({ path: `${SHOTS}/s6-usage.png` });
  });

  await step("대시보드: 다가오는 일정 카드", async () => {
    await page.goto(`${BASE}/dashboard`);
    await vis("upcoming-events").getByText("신규 안전보건 웹툰 기획").first().waitFor();
  });

  /* ------------------------- 권한 ------------------------- */
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "ko-KR" });
  const viewer = await ctx2.newPage();
  viewer.setDefaultTimeout(30000);
  viewer.on("pageerror", (e) => consoleErrors.push(String(e)));
  shotPage = viewer;
  await step("열람자: 예약 작업·승인·작업 처리 API 403, 자동화 탭 숨김", async () => {
    await signUp(viewer, "viewer6@test.local", "열람자6");
    const s = await api(viewer, "/api/schedules", { method: "POST", body: JSON.stringify({ ...base, name: "x", kind: "intel.collect", params: {} }) });
    assert(s.status === 403, `열람자 예약 등록 ${s.status}`);
    const w = await api(viewer, `/api/projects/${webtoonProject}/workflow`, { method: "POST", body: JSON.stringify({ action: "approve" }) });
    assert(w.status === 403 || w.status === 404, `열람자 워크플로 ${w.status}`);
    const t = await api(viewer, "/api/ops/tick", { method: "POST", body: "{}" });
    assert(t.status === 403, `열람자 작업 처리 ${t.status}`);
    const c = await api(viewer, `/api/jobs/${failId}/retry`, { method: "POST" });
    assert(c.status === 403 || c.status === 404, `열람자 재실행 ${c.status}`);
    await viewer.goto(`${BASE}/calendar`);
    await viewer.locator('[data-testid="calendar-board"]:visible').waitFor();
    assert((await viewer.getByTestId("tab-automation").count()) === 0, "열람자에게 자동화 탭 노출");
    assert((await viewer.locator('[data-testid="cal-add"]:visible').count()) === 0, "열람자에게 일정 추가 노출");
  });

  shotPage = page;
  await step("브라우저 런타임 오류·서버 5xx 없음", async () => {
    assert(consoleErrors.length === 0, consoleErrors.join("\n"));
    assert(apiErrors.length === 0, apiErrors.join("\n"));
  });
} finally {
  await browser.close();
  stopServer();
}

console.log(`\n6단계 결과: ${passed} 통과, ${failures.length} 실패`);
if (failures.length) {
  console.log("실패 항목:", failures.join(", "));
  console.log("\n--- 서버 로그(마지막 80줄) ---\n" + serverLog.split("\n").slice(-80).join("\n"));
  process.exit(1);
}
process.exit(0);
