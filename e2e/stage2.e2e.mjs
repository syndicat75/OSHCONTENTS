/**
 * 2단계(웹툰 제작) E2E 시나리오 — Firebase 에뮬레이터 + Next.js dev + Chromium + OpenAI 모의 서버
 * - 캐릭터(참조 이미지 업로드·AI 생성), 배경, 프롬프트 버전 이력
 * - 웹툰 STEP 1~8: 기본정보 → 자료 익명화·동의·AI 분석 → 캐릭터 선택 → AI 스토리·적용 → 콘티 → 컷 이미지 일괄 생성
 *   → 마스크 부분 수정(선택 영역 외부 픽셀 보존 검증) → 버전 복원 → 편집기(레이어·실행취소·자동저장) → PNG/PDF/ZIP/JSON 출력
 * - 서버 검증: 개인정보 잔존 시 차단(422), 비용 확인 불일치(409), 월 한도 초과(402), 열람자 차단(403), 다른 조직 경로 차단
 */
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { startMockOpenAI, COLORS } from "./mock-openai.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const sharp = require("sharp");

const PORT = 3101;
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.E2E_SCREENSHOT_DIR || "test-results/e2e";
mkdirSync(SHOTS, { recursive: true });
const TMP = "test-results/e2e-tmp";
mkdirSync(TMP, { recursive: true });

const env = {
  ...process.env,
  NEXT_PUBLIC_USE_FIREBASE_EMULATOR: "true",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-scs",
  FIREBASE_ADMIN_PROJECT_ID: "demo-scs",
  FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099",
  FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080",
  FIREBASE_STORAGE_EMULATOR_HOST: process.env.FIREBASE_STORAGE_EMULATOR_HOST || "127.0.0.1:9199",
  INITIAL_SUPER_ADMIN_EMAILS: "admin@test.local,studio@test.local",
  OPENAI_API_KEY: "sk-mock-e2e",
  OPENAI_BASE_URL: "http://127.0.0.1:3199/v1",
  OPENAI_TEXT_MODEL: "mock-text-model",
  OPENAI_IMAGE_MODEL: "mock-image-model",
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
    if (shotPage) await shotPage.screenshot({ path: `${SHOTS}/s2-fail-${failures.length}.png` }).catch(() => {});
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
};
process.on("exit", stopServer);
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));

// 테스트용 이미지 파일
const faceFile = `${TMP}/character-front.png`;
writeFileSync(faceFile, await sharp({ create: { width: 512, height: 512, channels: 3, background: { r: 240, g: 200, b: 160 } } }).png().toBuffer());
const bgFile = `${TMP}/background.png`;
writeFileSync(bgFile, await sharp({ create: { width: 800, height: 450, channels: 3, background: { r: 120, g: 120, b: 120 } } }).png().toBuffer());
const sourceFile = `${TMP}/accident-report.txt`;
writeFileSync(sourceFile, "사고경위서\n성명: 홍길동\n연락처 010-9876-5432\n2026년 3월 4일 08:10경 출하장에서 믹서트럭이 후진하던 중 홍길동이 트럭 후방에서 호스를 정리하고 있었다. 김철수 반장이 이를 발견하고 정지시켰다.");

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
async function pixel(buf, x, y) {
  const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return [data[i], data[i + 1], data[i + 2]];
}
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 30);

const browser = await chromium.launch();
try {
  await waitForServer();
  console.log("dev 서버 준비 완료 (OpenAI 모의 서버 사용)");
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", acceptDownloads: true });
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
    await p.goto(`${BASE}/login`);
    await p.getByRole("tab", { name: "회원가입" }).click();
    await p.getByLabel("이름").fill(name);
    await p.getByLabel("이메일").fill(email);
    await p.getByLabel("비밀번호").fill("Passw0rd!23");
    await p.getByRole("button", { name: "회원가입", exact: true }).click();
    await p.waitForURL("**/dashboard", { timeout: 60000 });
  }
  async function confirmCost(p) {
    const d = p.getByTestId("cost-dialog");
    await d.waitFor();
    await d.getByTestId("cost-total").waitFor();
    const total = await d.getByTestId("cost-total").innerText();
    await d.getByTestId("cost-confirm").click();
    await d.waitFor({ state: "detached" });
    return total;
  }

  await step("최고관리자 가입 및 비용 한도 초기화", async () => {
    await signUp(page, "studio@test.local", "웹툰담당");
    await page.getByTestId("user-menu").getByText("최고관리자").waitFor();
    const cur = await api(page, "/api/settings");
    const cost = { ...cur.body.settings.cost, monthlyLimitUsd: 50, blockOnExceed: true };
    const r = await api(page, "/api/settings", { method: "PUT", body: JSON.stringify({ cost }) });
    assert(r.status === 200, `설정 저장 실패 ${r.status} ${r.raw}`);
  });

  await step("캐릭터 등록 + 정면 참조 이미지 업로드", async () => {
    await page.goto(`${BASE}/characters`);
    await page.getByTestId("new-character").click();
    await page.getByLabel("이름").fill("김안전");
    await page.getByLabel("역할·직책").fill("출하 반장");
    await page.getByLabel("고정 외형 설명(이미지 생성용)").fill("Korean man in his 40s, short black hair, white hard hat");
    await page.getByTestId("save-character").click();
    await page.getByTestId("char-upload-front").setInputFiles(faceFile);
    await page.getByRole("dialog").getByAltText("김안전 정면").waitFor({ timeout: 20000 });
    await page.getByRole("button", { name: "닫기" }).first().click();
    await page.getByTestId("character-list").getByText("김안전").waitFor();
  });

  await step("캐릭터 측면 이미지 AI 생성(비용 확인 → 정면 참조 사용)", async () => {
    await page.getByTestId("character-list").getByRole("button", { name: "편집" }).first().click();
    const before = mockLog.length;
    await page.getByTestId("char-gen-side").click();
    await confirmCost(page);
    await page.getByRole("dialog").getByAltText("김안전 측면").waitFor({ timeout: 30000 });
    const call = mockLog.slice(before).find((l) => l.path.startsWith("/v1/images"));
    assert(call?.path === "/v1/images/edits" && call.images === 1, `정면 이미지를 참조하지 않음: ${JSON.stringify(call)}`);
    await page.screenshot({ path: `${SHOTS}/s2-01-character.png` });
    await page.keyboard.press("Escape");
    assert((await page.getByTestId("character-list").locator("img").count()) > 0, "캐릭터 목록에 참조 이미지 썸네일 없음");
  });

  await step("배경 라이브러리 등록", async () => {
    await page.goto(`${BASE}/backgrounds`);
    await page.getByTestId("new-asset").click();
    await page.locator("#asset-file").setInputFiles(bgFile);
    await page.getByLabel("이름").fill("레미콘 공장");
    await page.getByLabel("설명").fill("batching plant loading bay with mixer trucks");
    await page.getByTestId("save-asset").click();
    await page.getByTestId("asset-list").getByText("레미콘 공장", { exact: true }).waitFor();
  });

  await step("프롬프트 라이브러리: 수정 시 버전 증가·이력 보관", async () => {
    await page.goto(`${BASE}/prompts`);
    await page.getByTestId("new-prompt").click();
    await page.getByLabel("제목").fill("안전모 강조");
    await page.getByLabel("내용").fill("All workers wear white hard hats.");
    await page.getByTestId("save-prompt").click();
    await page.getByTestId("prompt-list").getByText("v1").waitFor();
    await page.getByTestId("prompt-list").getByRole("button", { name: "편집" }).click();
    await page.getByLabel("내용").fill("All workers wear white hard hats and reflective vests.");
    await page.getByTestId("save-prompt").click();
    await page.getByTestId("prompt-list").getByText("v2").waitFor();
    await page.getByTestId("prompt-history").click();
    await page.getByRole("dialog").getByText("All workers wear white hard hats.", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
  });

  let studioUrl = "";
  await step("새 웹툰 생성(STEP 1) → 제작 이력에도 등록", async () => {
    await page.goto(`${BASE}/dashboard`);
    await page.getByRole("link", { name: "웹툰", exact: true }).click();
    await page.getByRole("dialog").waitFor();
    await page.locator("#wb-title").fill("믹서트럭 후진, 3초의 방심");
    await page.locator("#wb-topic").fill("믹서트럭 후진 시 유도자 배치");
    await page.locator("#wb-count").fill("3");
    await page.getByRole("dialog").getByText("실제 재해 사례 기반").click();
    await page.getByTestId("create-webtoon").click();
    await page.waitForURL(/\/webtoon\/[A-Za-z0-9]+$/);
    studioUrl = page.url();
    await page.getByTestId("webtoon-title").getByText("믹서트럭 후진, 3초의 방심").waitFor();
  });

  await step("STEP 2: 파일 텍스트 추출 → 자동 익명화 → 동의 → AI 분석", async () => {
    await page.getByTestId("step-sources").click();
    await page.getByTestId("source-files").setInputFiles(sourceFile);
    await page.waitForFunction(() => document.querySelector("#src-raw")?.value.includes("홍길동"));
    await page.locator("#src-terms").fill("출하장");
    await page.getByTestId("run-anonymize").click();
    const anon = await page.getByTestId("anon-text").inputValue();
    assert(!/홍길동|김철수|010-9876-5432/.test(anon), `익명화되지 않음: ${anon}`);
    await page.getByTestId("findings").getByText("전화번호").first().waitFor();
    assert(await page.getByTestId("analyze").isDisabled(), "동의 전 분석 버튼이 활성화됨");
    await page.getByTestId("consent").check();
    await page.getByTestId("analyze").click();
    await confirmCost(page);
    await page.getByTestId("analysis").getByText("유도자 미배치").waitFor();
    await page.getByTestId("analysis").getByText("자료에서 확인되지 않은 내용").waitFor();
    const sent = mockLog.filter((l) => l.schema === "source_analysis").pop();
    assert(sent && !/홍길동|010-9876/.test(sent.input), "외부로 전송된 내용에 개인정보가 포함됨");
  });

  const episodeId = () => studioUrl.split("/").pop();
  await step("서버 검증: 개인정보가 남은 자료는 전송 차단(422), 동의 없으면 400", async () => {
    const r = await api(page, `/api/webtoon/${episodeId()}/analyze`, { method: "POST", body: JSON.stringify({ text: "연락처 010-1111-2222 인 근로자가 다쳤습니다. 자세한 내용은 다음과 같습니다.", consent: true }) });
    assert(r.status === 422 && r.body.error.code === "PII_DETECTED", `예상 422 PII_DETECTED, 실제 ${r.status} ${r.raw}`);
    const r2 = await api(page, `/api/webtoon/${episodeId()}/analyze`, { method: "POST", body: JSON.stringify({ text: "충분히 긴 일반 텍스트입니다. 개인정보가 없습니다.", consent: false }) });
    assert(r2.status === 400, `동의 없는 요청 허용됨: ${r2.status}`);
  });

  await step("STEP 3: 등장 캐릭터·배경 선택", async () => {
    await page.getByTestId("step-characters").click();
    await page.getByTestId("pick-characters").getByText("김안전").click();
    await page.getByRole("button", { name: /레미콘 공장/ }).click();
    await page.getByTestId("save-characters").click();
    await page.getByText("등장 캐릭터·배경을 저장했습니다.").waitFor();
  });

  await step("STEP 4: AI 스토리 생성(제안) → 적용 → 콘티로 보내기", async () => {
    await page.getByTestId("step-story").click();
    await page.getByTestId("gen-story").click();
    await confirmCost(page);
    await page.getByTestId("story-proposal").waitFor();
    const sent = mockLog.filter((l) => l.schema === "webtoon_story").pop();
    assert(sent.input.includes("김안전") && sent.input.includes("유도자 미배치"), "스토리 입력에 캐릭터·자료 분석이 포함되지 않음");
    await page.getByTestId("apply-story").click();
    await page.getByTestId("story-editor").waitFor();
    await page.getByTestId("story-verified").check();
    await page.getByTestId("save-story").click();
    await page.getByText("스토리를 저장했습니다.").waitFor();
    await page.getByTestId("send-storyboard").click();
    await page.getByTestId("storyboard").waitFor();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="panel-card"]').length === 3);
  });

  await step("STEP 5: 콘티 자동 프롬프트(캐릭터 고정 설명·배경 포함)·자동 저장", async () => {
    const prompt = await page.getByLabel("이미지 프롬프트").first().inputValue();
    assert(prompt.includes("Korean man in his 40s") && prompt.includes("레미콘 공장") && prompt.includes("Do not draw any text"), `프롬프트 구성 누락: ${prompt}`);
    await page.getByLabel("장면").first().fill("이른 아침 출하장, 믹서트럭이 천천히 후진한다");
    await page.getByTestId("panel-save-state").first().getByText("저장됨").waitFor({ timeout: 15000 });
    const p2 = await page.getByLabel("이미지 프롬프트").first().inputValue();
    assert(p2.includes("이른 아침 출하장"), "장면 변경이 프롬프트에 반영되지 않음");
    await page.screenshot({ path: `${SHOTS}/s2-02-storyboard.png` });
  });

  await step("STEP 6: 미생성 컷 일괄 생성(1회 확인, 참조 이미지 사용)", async () => {
    await page.getByTestId("step-images").click();
    const before = mockLog.length;
    await page.getByTestId("gen-missing").click();
    const total = await confirmCost(page);
    assert(total.includes("$"), `예상 비용 표시 없음: ${total}`);
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="panel-image"]').length === 3, null, { timeout: 90000 });
    const calls = mockLog.slice(before).filter((l) => l.path.startsWith("/v1/images"));
    assert(calls.length === 3, `이미지 호출 수 ${calls.length}`);
    assert(calls.every((c) => c.path === "/v1/images/edits" && c.images === 2 && c.size === "1024x1536"), `참조(캐릭터+배경) 미사용: ${JSON.stringify(calls)}`);
  });

  await step("STEP 6: 마스크 부분 수정 → 선택 영역 외부 픽셀 보존", async () => {
    await page.getByTestId("edit-mask").first().click();
    const canvas = page.getByTestId("mask-canvas");
    await canvas.waitFor();
    await page.waitForTimeout(500);
    const box = await canvas.boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx - 30, cy);
    await page.mouse.down();
    for (let i = 0; i <= 10; i++) await page.mouse.move(cx - 30 + i * 6, cy + (i % 2) * 4);
    await page.mouse.up();
    await page.getByLabel("수정 내용").fill("안전모를 노란색으로");
    await page.getByTestId("mask-submit").click();
    await confirmCost(page);
    await page.getByText("부분 수정 결과를 새 버전으로 추가했습니다.").waitFor({ timeout: 60000 });
    const edit = mockLog.filter((l) => l.path === "/v1/images/edits" && l.hasMask).pop();
    assert(edit, "마스크가 전송되지 않음");
    // 결과 이미지 다운로드 후 픽셀 검증: 중앙(칠한 영역)=수정색, 모서리=원본색
    const src = await page.getByTestId("panel-image").first().getAttribute("src");
    const path = decodeURIComponent(new URL(src).pathname.split("/o/")[1]);
    const token = await tokenOf(page);
    const r = await fetch(`${BASE}/api/storage/file?path=${encodeURIComponent(path)}`, { headers: { Authorization: `Bearer ${token}` } });
    assert(r.ok, `프록시 다운로드 실패 ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    const meta = await sharp(buf).metadata();
    const center = await pixel(buf, Math.round(meta.width / 2), Math.round(meta.height / 2));
    const corner = await pixel(buf, 5, 5);
    assert(near(center, COLORS.edit), `선택 영역이 수정되지 않음: ${center}`);
    assert(near(corner, COLORS.reference), `선택 영역 밖이 보존되지 않음: ${corner}`);
    await page.screenshot({ path: `${SHOTS}/s2-03-images.png` });
  });

  await step("STEP 6: 이전 버전으로 복원", async () => {
    const card = page.getByTestId("image-card").first();
    const before = await card.getByTestId("panel-image").getAttribute("src");
    await card.getByRole("button", { name: "v1" }).click();
    await page.waitForFunction((b) => document.querySelector('[data-testid="panel-image"]')?.getAttribute("src") !== b, before);
  });

  await step("서버 검증: 비용 확인 불일치 409, 다른 조직 경로 403", async () => {
    const panelSrc = await page.getByTestId("panel-image").nth(1).getAttribute("src");
    assert(panelSrc, "이미지 없음");
    // 컷 ID는 저장 경로(orgs/{org}/projects/{p}/webtoon/{ep}/{panel}/파일)에서 추출
    const ep = await api(page, `/api/storage/file?path=${encodeURIComponent("orgs/other-org/x.png")}`);
    assert(ep.status === 403, `다른 조직 경로 허용됨: ${ep.status}`);
    const pid = decodeURIComponent(new URL(panelSrc).pathname.split("/o/")[1]).split("/")[6];
    const r = await api(page, `/api/webtoon/panels/${pid}/image`, { method: "POST", body: JSON.stringify({ mode: "generate", quality: "high", confirmedEstimateUsd: 0, force: true }) });
    assert(r.status === 409 && r.body.error.code === "COST_CONFIRMATION_REQUIRED", `예상 409, 실제 ${r.status} ${r.raw}`);
  });

  await step("STEP 7: 자동 배치 → 말풍선 추가·실행취소·다시실행·잠금 → 자동 저장 유지", async () => {
    await page.getByTestId("step-editor").click();
    await page.getByTestId("start-editor").click();
    await page.getByTestId("editor-canvas").locator("canvas").first().waitFor();
    const count = async () => page.getByTestId("layer-list").locator(":scope > div").count();
    const c0 = await count();
    assert(c0 >= 7, `자동 배치 레이어 수 부족: ${c0}`); // 제목+3컷+내레이션+말풍선 3+안내문
    await page.getByTestId("add-bubble").click();
    assert((await count()) === c0 + 1, "말풍선 추가 안 됨");
    await page.getByTestId("layer-text").fill("안전모 착용!");
    await page.getByTestId("undo").click();
    await page.getByTestId("undo").click();
    assert((await count()) === c0, "실행 취소 안 됨");
    await page.getByTestId("redo").click();
    assert((await count()) === c0 + 1, "다시 실행 안 됨");
    await page.getByTestId("lock-bubble").first().click();
    await page.getByTestId("editor-save-state").getByText("저장됨").waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/s2-04-editor.png` });
    await page.reload();
    await page.getByTestId("layer-list").waitFor();
    assert((await count()) === c0 + 1, "새로고침 후 편집 내용 유실");
  });

  await step("STEP 8: 검토 확인 전 다운로드 차단 → PNG·PDF·컷 ZIP·JSON 출력", async () => {
    await page.getByTestId("step-export").click();
    await page.getByTestId("export-preview").locator("canvas").first().waitFor();
    assert(await page.getByTestId("export-png").isDisabled(), "검토 확인 전 다운로드 가능");
    await page.getByTestId("review-check").check();
    await page.waitForFunction(() => !document.querySelector('[data-testid="export-png"]')?.disabled, null, { timeout: 30000 });
    const dl = async (testId) => {
      const [d] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByTestId(testId).click()]);
      const file = `${TMP}/${d.suggestedFilename()}`;
      await d.saveAs(file);
      return readFileSync(file);
    };
    const pngBuf = await dl("export-png");
    const meta = await sharp(pngBuf).metadata();
    assert(meta.width === 1600 && meta.height > 3000, `PNG 크기 이상: ${meta.width}x${meta.height}`);
    const center = await pixel(pngBuf, 800, Math.round(meta.height * 0.25));
    assert(!near(center, [255, 255, 255]), "PNG에 컷 이미지가 렌더링되지 않음(빈 캔버스)");
    const pdf = await dl("export-pdf");
    assert(pdf.subarray(0, 4).toString() === "%PDF", "PDF 형식 아님");
    const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    assert(pages >= 3, `PDF 페이지 수 이상: ${pages}`);
    const zip = await dl("export-panels");
    assert(zip.subarray(0, 2).toString() === "PK", "ZIP 형식 아님");
    const json = JSON.parse((await dl("export-json")).toString("utf8"));
    assert(json.panels.length === 3 && json.story.title, "JSON 내용 누락");
    assert(!JSON.stringify(json).includes("홍길동"), "출력 JSON에 원문 개인정보 포함");
    await page.screenshot({ path: `${SHOTS}/s2-05-export.png` });
  });

  await step("AI 사용량 기록: 텍스트·이미지 생성·수정 집계", async () => {
    const r = await api(page, "/api/ai/status");
    assert(r.status === 200 && r.body.calls >= 7 && r.body.spentUsd > 0, `사용량 집계 이상: ${r.raw}`);
    await page.goto(`${BASE}/usage`);
    await page.getByText("webtoon.panelImage").first().waitFor();
  });

  await step("Chat Completions 방식: 환경설정에서 전환 → 3가지 JSON 출력 방식으로 자료 분석 → 원래대로", async () => {
    await page.goto(`${BASE}/settings`);
    await page.getByRole("tab", { name: "AI 모델" }).click();
    await page.getByTestId("ai-api-mode").selectOption("chat");
    await page.getByRole("button", { name: "저장" }).first().click();
    await page.getByText("AI 모델 설정을 저장했습니다.").waitFor();
    await page.getByTestId("ai-api-mode-applied").getByText("Chat Completions").waitFor();
    const cur = await api(page, "/api/settings");
    const text = "출하장에서 믹서트럭이 후진하던 중 근로자A가 트럭 뒤에서 호스를 정리하다 협착될 뻔했다. 유도자는 배치되지 않았다.";
    for (const mode of ["json_schema", "json_object", "prompt"]) {
      const put = await api(page, "/api/settings", { method: "PUT", body: JSON.stringify({ ai: { ...cur.body.settings.ai, apiMode: "chat", chatJsonMode: mode } }) });
      assert(put.status === 200, `설정 저장 실패: ${put.raw}`);
      const before = mockLog.length;
      const r = await api(page, `/api/webtoon/${episodeId()}/analyze`, { method: "POST", body: JSON.stringify({ text, consent: true, force: true }) });
      assert(r.status === 200, `${mode}: 분석 실패 ${r.status} ${r.raw}`);
      const sent = mockLog.slice(before).find((l) => l.path === "/v1/chat/completions");
      assert(sent && sent.schema === "source_analysis", `${mode}: /chat/completions로 호출되지 않음 ${JSON.stringify(mockLog.slice(before).map((l) => l.path))}`);
      assert(sent.format === (mode === "prompt" ? "none" : mode), `${mode}: 응답 형식 ${sent.format}`);
      assert(sent.maxTokens > 0, "max_tokens 누락");
    }
    const st = await api(page, "/api/ai/status");
    assert(st.body.api.apiMode === "chat", `적용 방식 ${st.raw}`);
    const reset = await api(page, "/api/settings", { method: "PUT", body: JSON.stringify({ ai: { ...cur.body.settings.ai, apiMode: "", chatJsonMode: "" } }) });
    assert(reset.status === 200, "설정 복원 실패");
    const before = mockLog.length;
    await api(page, `/api/webtoon/${episodeId()}/analyze`, { method: "POST", body: JSON.stringify({ text, consent: true, force: true }) });
    assert(mockLog.slice(before).some((l) => l.path === "/v1/responses"), "기본값(Responses)으로 돌아가지 않음");
  });

  await step("월 한도 초과 시 이미지 생성 차단(402) 및 확인창 실행 비활성화", async () => {
    const cur = await api(page, "/api/settings");
    const cost = { ...cur.body.settings.cost, monthlyLimitUsd: 0.01 };
    assert((await api(page, "/api/settings", { method: "PUT", body: JSON.stringify({ cost }) })).status === 200, "한도 변경 실패");
    await page.goto(studioUrl);
    await page.getByTestId("step-images").click();
    await page.getByTestId("gen-one").first().click();
    await page.getByTestId("cost-dialog").getByText("월 한도를 초과합니다").waitFor();
    assert(await page.getByTestId("cost-confirm").isDisabled(), "한도 초과인데 실행 버튼 활성화");
    await page.keyboard.press("Escape");
    const src = await page.getByTestId("panel-image").first().getAttribute("src");
    const pid = decodeURIComponent(new URL(src).pathname.split("/o/")[1]).split("/")[6];
    const est = await api(page, "/api/ai/estimate", { method: "POST", body: JSON.stringify({ kind: "image", count: 1, quality: "medium", size: "1024x1536" }) });
    const r = await api(page, `/api/webtoon/panels/${pid}/image`, { method: "POST", body: JSON.stringify({ mode: "generate", quality: "medium", confirmedEstimateUsd: est.body.unitUsd, force: true }) });
    assert(r.status === 402 && r.body.error.code === "BUDGET_EXCEEDED", `예상 402, 실제 ${r.status}`);
    cost.monthlyLimitUsd = 50;
    await api(page, "/api/settings", { method: "PUT", body: JSON.stringify({ cost }) });
  });

  // ---- 열람자 ----
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "ko-KR" });
  const viewer = await ctx2.newPage();
  viewer.setDefaultTimeout(30000);
  viewer.on("pageerror", (e) => consoleErrors.push(String(e)));
  shotPage = viewer;
  await step("열람자: 웹툰 읽기 전용, AI·이미지 API 403", async () => {
    await signUp(viewer, "viewer2@test.local", "열람자");
    await viewer.goto(studioUrl);
    await viewer.getByText("읽기 전용").waitFor();
    await viewer.getByTestId("step-images").click();
    assert((await viewer.getByTestId("gen-missing").count()) === 0, "열람자에게 생성 버튼 노출");
    const r = await api(viewer, `/api/webtoon/${episodeId()}/story`, { method: "POST", body: JSON.stringify({ mode: "create", confirm: true }) });
    assert(r.status === 403, `열람자 스토리 생성 허용됨: ${r.status}`);
    const e = await api(viewer, "/api/ai/estimate", { method: "POST", body: JSON.stringify({ kind: "image", count: 1, quality: "low", size: "1024x1024" }) });
    assert(e.status === 403, `열람자 비용 조회 허용됨: ${e.status}`);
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

console.log(`\n2단계 결과: ${passed} 통과, ${failures.length} 실패`);
if (failures.length) {
  console.log("실패 항목:", failures.join(", "));
  console.log("\n--- 서버 로그(마지막 80줄) ---\n" + serverLog.split("\n").slice(-80).join("\n"));
  process.exit(1);
}
process.exit(0);
