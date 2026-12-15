/**
 * 4단계(안전보건 전문 기능) E2E 시나리오 — Firebase 에뮬레이터 + Next.js dev + Chromium + 모의 서버(OpenAI·국가법령정보센터·RSS)
 * - 정보수집센터: 관심 키워드 → RSS 수집(중복 URL·유사 제목 처리) → 허용되지 않은 출처 차단 → URL 등록(중복 확인)
 * - 수집 자료 → 재해사례: 사고경위서 익명화 → AI 추출(제안·적용) → 미확인 표시 → 저장, 검증 완료 지정
 * - 법령: Open API 검색 → 조문 가져오기(검증) → 개정 확인(전후 비교) → 반영(개정 이력) / 직접 등록(미검증 경고)
 * - 안전수칙·업종별 위험요인 등록
 * - 기획실: AI 주제 추천(없는 근거 제거) → 계획서(법령 후보 검증 표시) → 중복 검사(5가지 선택) → 제작 시작(원소스)
 * - AI 콘텐츠 검토: 17개 항목·면책 문구·처리 상태 기록(자동 수정 없음)
 * - 대시보드 4단계 카드, 열람자 권한(403·버튼 숨김)
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
import { startMockOpenAI } from "./mock-openai.mjs";
import { LAW_STATE, startMockLaw, startMockRss } from "./mock-safety.mjs";
const { chromium } = require("playwright");

const PORT = 3102;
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
  INITIAL_SUPER_ADMIN_EMAILS: "safety@test.local",
  OPENAI_API_KEY: "sk-mock-e2e",
  OPENAI_BASE_URL: "http://127.0.0.1:3199/v1",
  OPENAI_TEXT_MODEL: "mock-text-model",
  OPENAI_IMAGE_MODEL: "mock-image-model",
  LAW_API_OC: "mock-oc",
  LAW_API_BASE_URL: "http://127.0.0.1:3198/DRF",
  INTEL_TEST_ALLOW_LOOPBACK: "1",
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
    if (shotPage) await shotPage.screenshot({ path: `${SHOTS}/s4-fail-${failures.length}.png` }).catch(() => {});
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
const { server: lawMock, log: lawLog } = await startMockLaw(3198);
const { server: rssMock } = await startMockRss(3197);
const server = spawn("node_modules/.bin/next", ["dev", "-p", String(PORT), "-H", "127.0.0.1"], { env, stdio: ["ignore", "pipe", "pipe"], detached: true });
const stopServer = () => {
  try {
    process.kill(-server.pid, "SIGTERM");
  } catch {}
  mock.close();
  lawMock.close();
  rssMock.close();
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

const browser = await chromium.launch();
try {
  await waitForServer();
  console.log("dev 서버 준비 완료 (OpenAI·법령·RSS 모의 서버 사용)");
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
    await d.getByTestId("cost-confirm").click();
    await d.waitFor({ state: "detached" });
  }
  const lastCall = (schema) => [...mockLog].reverse().find((l) => l.schema === schema);

  await step("최고관리자 가입 및 비용 한도 설정", async () => {
    await signUp(page, "safety@test.local", "안전담당");
    await page.getByTestId("user-menu").getByText("최고관리자").waitFor();
    const cur = await api(page, "/api/settings");
    const cost = { ...cur.body.settings.cost, monthlyLimitUsd: 50, blockOnExceed: true };
    const r = await api(page, "/api/settings", { method: "PUT", body: JSON.stringify({ cost }) });
    assert(r.status === 200, `설정 저장 실패 ${r.status} ${r.raw}`);
  });

  await step("정보수집센터: 관심 키워드 저장", async () => {
    await page.goto(`${BASE}/intel`);
    await page.getByTestId("tab-keywords").click();
    await page.getByRole("textbox", { name: "관심 키워드" }).fill("레미콘, 끼임");
    await page.getByTestId("save-keywords").click();
    await page.getByText("저장했습니다").first().waitFor();
  });

  await step("RSS 출처 등록 → 지금 수집: 같은 보도 유사 제목은 중복 처리, 키워드 표시", async () => {
    await page.getByTestId("tab-sources").click();
    await page.locator("#src-name").fill("모의 보도자료");
    await page.locator("#src-url").fill("http://127.0.0.1:3197/rss");
    await page.getByTestId("add-source").click();
    await page.getByTestId("info-source").first().waitFor();
    await page.getByTestId("collect-now").first().click();
    await page.getByTestId("source-result").first().getByText(/새 자료 2건/).waitFor({ timeout: 30000 });
    await page.getByTestId("collect-now").first().click();
    await page.getByTestId("source-result").first().getByText(/새 자료 0건 · 중복 3건/).waitFor({ timeout: 30000 });
    await page.getByTestId("tab-items").click();
    await page.getByTestId("collected-item").filter({ hasText: "레미콘 공장 끼임 사망사고 발생" }).first().getByTestId("kw-match").first().waitFor();
  });

  await step("허용되지 않은 출처 자동 수집 차단(SSRF 방지)", async () => {
    await page.getByTestId("tab-sources").click();
    await page.locator("#src-name").fill("외부 사이트");
    await page.locator("#src-url").fill("https://example.com/rss");
    await page.getByTestId("add-source").click();
    const card = page.getByTestId("info-source").filter({ hasText: "외부 사이트" });
    await card.getByTestId("collect-now").click();
    await card.getByTestId("source-result").getByText(/허용되지 않은 출처/).waitFor();
  });

  await step("URL 등록: 출처·게시일 기록, 같은 URL 재등록은 중복 안내", async () => {
    await page.getByTestId("tab-items").click();
    for (let i = 0; i < 2; i++) {
      await page.getByTestId("add-item").click();
      const f = page.getByTestId("add-item-form");
      await page.locator("#it-title").fill("동절기 건설현장 안전 가이드");
      await page.locator("#it-url").fill("https://www.kosha.or.kr/guide/123?utm_source=x");
      await page.locator("#it-pub").fill("2026-12-01");
      await f.getByTestId("submit-item").click();
      if (i === 1) await page.getByText(/이미 등록된/).first().waitFor();
      await f.waitFor({ state: "detached" }).catch(async () => page.keyboard.press("Escape"));
    }
    const n = await page.getByTestId("collected-item").filter({ hasText: "동절기 건설현장 안전 가이드" }).count();
    assert(n === 1, `같은 URL이 ${n}건 등록됨`);
  });

  let caseUrl = "";
  await step("수집 자료 → 재해사례: 사고경위서 익명화 → AI 추출 제안 → 적용(미확인 표시)", async () => {
    await page.getByTestId("collected-item").filter({ hasText: "레미콘 공장 끼임 사망사고 발생" }).first().getByTestId("item-to-case").click();
    await page.waitForURL(/\/accidents\/new\?item=/);
    await page.waitForFunction(() => document.querySelector("#case-title")?.value.includes("끼임"));
    await page.locator("#case-raw").fill("2026년 11월 3일 (주)한빛레미콘 출하장에서 운전원 홍길동(010-1234-5678)이 회전 중인 슈트를 정리하다 손이 끼였다. 운전 정지 절차가 지켜지지 않았다.");
    await page.locator("#case-terms").fill("한빛레미콘, 홍길동");
    await page.getByTestId("case-anonymize").click();
    const anon = await page.getByTestId("case-anon").inputValue();
    assert(!/홍길동|010-1234|한빛/.test(anon), `익명화 실패: ${anon}`);
    assert(await page.getByTestId("case-extract").isDisabled(), "동의 전 전송 가능");
    await page.getByTestId("case-consent").check();
    await page.getByTestId("case-extract").click();
    await confirmCost(page);
    await page.getByTestId("extract-proposal").getByText("미확인(자료에 없음)").first().waitFor();
    const sent = lastCall("accident_case_extract");
    assert(sent && !/홍길동|010-1234|한빛/.test(sent.input), "외부 전송 내용에 개인정보 포함");
    await page.getByTestId("apply-extract").click();
    await page.waitForFunction(() => document.querySelector("#case-workType")?.value === "슈트 청소");
    assert((await page.locator("#case-title").inputValue()).includes("끼임 사망사고"), "기존 제목을 덮어씀(덮어쓰기 미선택)");
    assert((await page.getByTestId("state-extracted").count()) > 3, "AI 추출 항목 표시 없음");
    await page.getByTestId("save-case").click();
    await page.waitForURL(/\/accidents\/[A-Za-z0-9]+$/);
    caseUrl = page.url();
    await page.getByTestId("state-missing").first().waitFor();
    await page.getByTestId("unverified-warning").first().waitFor();
  });

  await step("재해사례 검증 완료 지정 → 목록·수집 자료 상태 반영", async () => {
    await page.getByTestId("mark-verified").click();
    await page.locator("#verify-note").fill("보도자료 원문과 대조");
    await page.getByTestId("verify-confirm").click();
    await page.getByTestId("verification-badge").getByText("검증 완료").first().waitFor();
    await page.goto(`${BASE}/accidents`);
    await page.getByTestId("case-row").filter({ hasText: "끼임" }).first().waitFor();
    await page.goto(`${BASE}/intel`);
    await page.getByLabel("처리 상태 필터").selectOption("converted");
    await page.getByTestId("collected-item").filter({ hasText: "레미콘 공장 끼임 사망사고 발생" }).first().getByText(/등록·활용함/).waitFor();
  });


  await step("법령 Open API: 검색 → 조문 선택 → 가져오기(검증 완료로 저장)", async () => {
    await page.goto(`${BASE}/laws`);
    await page.getByTestId("law-api").waitFor();
    await page.getByLabel("법령명 검색어").fill("산업안전보건기준");
    await page.getByTestId("law-search").click();
    await page.getByTestId("law-hit").first().click();
    await page.getByTestId("law-articles").getByText("제92조").first().waitFor();
    assert((await page.getByTestId("law-articles").getByText("제1편 총칙").count()) === 0, "편·장 제목이 조문으로 표시됨");
    await page.getByTestId("law-articles").locator("label").filter({ hasText: "제92조" }).locator("input").check();
    await page.getByTestId("law-import").click();
    await page.getByTestId("law-row").filter({ hasText: "제92조" }).first().waitFor();
    assert(lawLog.every((l) => l.params.OC === "mock-oc"), "OC 미전송");
    await page.getByTestId("law-row").filter({ hasText: "제92조" }).first().getByRole("link").first().click();
    await page.waitForURL(/\/laws\/[A-Za-z0-9]+$/);

    await page.getByTestId("verification-badge").getByText("검증 완료").first().waitFor();
    await page.getByTestId("law-text").getByText("운전을 정지하여야 한다").waitFor();
  });

  await step("법령 개정 확인: 최신 원문과 비교(전후 표시) → 반영 시 개정 이력 기록", async () => {
    LAW_STATE.version = 2;
    await page.getByTestId("law-check").click();
    await page.getByTestId("law-check-result").waitFor();
    await page.getByTestId("law-check-diff").locator("ins").filter({ hasText: "잠금장치" }).first().waitFor();
    await page.getByTestId("law-check-diff").locator("del").first().waitFor();
    await page.getByTestId("law-check-apply").click();
    await page.getByTestId("law-text").getByText(/잠금장치를 하여야 한다/).waitFor();
    await page.getByTestId("law-revisions").getByTestId("compare-revision").first().waitFor();
  });

  await step("법령 직접 등록: 미검증 경고 표시", async () => {
    await page.goto(`${BASE}/laws`);
    await page.getByTestId("new-law").click();
    await page.locator("#law-name").fill("산업안전보건법");
    await page.locator("#law-article").fill("제38조");
    await page.locator("#law-text").fill("사업주는 기계·기구 등에 의한 위험을 예방하기 위하여 필요한 조치를 하여야 한다.");
    await page.getByTestId("law-form").getByTestId("save-law").click();
    await page.getByTestId("law-row").filter({ hasText: "제38조" }).first().waitFor();
    await page.getByTestId("law-row").filter({ hasText: "제38조" }).first().getByText(/미검증/).waitFor();
  });

  await step("안전수칙·업종별 위험요인 등록", async () => {
    await page.goto(`${BASE}/safety-rules`);
    await page.getByTestId("new-rule").click();
    await page.locator("#rule-title").fill("믹서트럭 슈트 청소");
    await page.locator("#rule-rules").fill("엔진 정지 후 청소\n키 분리 보관");
    await page.getByTestId("rule-form").getByTestId("save-rule").click();
    await page.getByTestId("rule-card").filter({ hasText: "믹서트럭 슈트 청소" }).waitFor();
    await page.goto(`${BASE}/hazards`);
    await page.getByTestId("new-hazard").click();
    await page.locator("#hz-hazard").fill("회전하는 슈트에 손 끼임");
    await page.locator("#hz-likelihood").selectOption("4");
    await page.locator("#hz-severity").selectOption("3");
    await page.locator("#hz-controls").fill("운전 정지\n방호덮개");
    await page.getByTestId("hazard-form").getByTestId("save-hazard").click();
    await page.getByTestId("hazard-row").filter({ hasText: "회전하는 슈트" }).getByText("높음").waitFor();
  });

  let planUrl = "";
  await step("기획실: AI 주제 추천(DB 근거만, 없는 근거 제거) → 주제 선택", async () => {
    await page.goto(`${BASE}/planner`);
    await page.getByTestId("recommend").click();
    await confirmCost(page);
    await page.getByTestId("recommendation").first().waitFor();
    const first = page.getByTestId("recommendation").first();
    await first.getByTestId("basis-link").filter({ hasText: "재해사례" }).waitFor();
    await first.getByTestId("basis-link").filter({ hasText: "법령" }).waitFor();
    assert((await page.getByText("존재하지 않는 사례").count()) === 0, "DB에 없는 근거가 표시됨");
    const sent = lastCall("plan_recommendations");
    assert(sent.input.includes("끼임 사망사고") && sent.input.includes("[계절]"), "추천 입력에 DB 자료·계절 이슈 없음");
    await first.getByTestId("choose-recommendation").click();
    await page.waitForURL(/\/planner\/[A-Za-z0-9]+$/);
    planUrl = page.url();
  });

  await step("AI 제작 계획서: 14개 항목, 법령 후보는 DB 검증/미검증 구분", async () => {
    await page.getByTestId("gen-plan").click();
    await confirmCost(page);
    await page.getByTestId("plan-proposal").waitFor();
    await page.getByTestId("apply-plan").click();
    await page.getByTestId("plan-form").waitFor();
    const fields = await page.getByTestId("plan-form").locator("input, textarea").count();
    assert(fields >= 13, `계획서 입력 항목 ${fields}개`);
    const lc = page.getByTestId("plan-form").getByTestId("law-candidates");
    await lc.getByText("법령 DB 검증").waitFor();
    await lc.getByTestId("law-unverified").waitFor();
    assert(await page.getByTestId("start-production").isDisabled(), "중복 검사 전 제작 시작 가능");
  });

  let topicUrl = "";
  await step("중복 검사(유사 없음) → 제작 시작 → 원소스 생성", async () => {
    await page.getByTestId("check-dup").click();
    await page.getByTestId("dup-none").waitFor();
    await page.getByTestId("start-production").click();
    await page.waitForURL(/\/osmu\/[A-Za-z0-9]+$/);
    topicUrl = page.url();
    await page.waitForFunction(() => document.querySelector("#tp-title")?.value.includes("슈트"));
  });

  await step("같은 주제 재기획 → 중복 검사: 유사 이유 표시, '새로운 주제로 변경'은 시작 차단, '후속편'은 허용", async () => {
    await page.goto(`${BASE}/planner`);
    await page.getByTestId("recommend").click();
    await confirmCost(page);
    await page.getByTestId("recommendation").first().getByTestId("choose-recommendation").click();
    await page.waitForURL(/\/planner\/[A-Za-z0-9]+$/);
    assert(page.url() !== planUrl, "새 기획이 만들어지지 않음");
    await page.getByTestId("gen-plan").click();
    await confirmCost(page);
    await page.getByTestId("apply-plan").click();
    await page.getByTestId("check-dup").click();
    const item = page.getByTestId("dup-item").first();
    await item.waitFor();
    await item.getByText(/제목 유사/).waitFor();
    await page.getByTestId("dup-decision").getByLabel("새로운 주제로 변경").check();
    await page.getByTestId("save-decision").click();
    await page.getByText(/다른 주제를 고르세요/).waitFor();
    assert(await page.getByTestId("start-production").isDisabled(), "새 주제 선택인데 제작 시작 가능");
    await page.getByTestId("dup-decision").getByLabel("기존 콘텐츠의 후속편 제작").check();
    await page.getByTestId("dup-decision").getByLabel("대상 기존 콘텐츠").selectOption({ index: 1 });
    await page.getByTestId("save-decision").click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="start-production"]')?.disabled);
  });

  let projectUrl = "";
  await step("원소스로 포스터 생성 → 프로젝트 화면 AI 검토(17개 항목·면책·이미지 포함)", async () => {
    await page.goto(topicUrl);
    await page.getByTestId("osmu-poster").click();
    await page.waitForURL(/\/poster\?/);
    await page.getByTestId("create-content").click();
    await page.waitForURL(/\/poster\/[A-Za-z0-9]+$/);
    await page.getByTestId("step-copy").click();
    await page.getByTestId("gen-copy").click();
    await confirmCost(page);
    await page.getByTestId("apply-copy").click();
    await page.waitForFunction(() => document.querySelector("#pc-title")?.value.length > 0);
    await page.getByTestId("step-editor").click();
    await page.getByTestId("start-design").click();
    await page.getByTestId("editor-canvas").locator("canvas").first().waitFor();
    await page.getByRole("link", { name: "제작 이력·검토" }).click();
    await page.waitForURL(/\/projects\/[A-Za-z0-9]+$/);
    projectUrl = page.url();
    const panel = page.getByTestId("ai-review");
    await panel.getByTestId("review-disclaimer").waitFor();
    await panel.getByTestId("run-review").click();
    await confirmCost(page);
    await panel.getByTestId("latest-review").waitFor({ timeout: 60000 });
    const sent = lastCall("content_review");
    assert(sent, "검토 요청 없음");
    assert(sent.input.includes("슈트"), "검토 입력에 콘텐츠 내용 없음");
    assert(sent.images >= 1, `디자인 이미지가 검토에 포함되지 않음(${sent.images}장)`);
    await panel.getByTestId("open-review").click();
    await page.waitForURL(/\/reviews\/[A-Za-z0-9]+$/);
    await page.getByTestId("review-items").waitFor();
    await page.getByTestId("review-disclaimer").first().waitFor();
    const n = await page.getByTestId("review-item").count();
    assert(n === 17, `검토 항목 ${n}개`);
    await page.getByTestId("verdict-recommend").first().waitFor();
  });

  await step("검토 항목 처리 상태 기록(콘텐츠는 자동 수정되지 않음)", async () => {
    const sel = page.getByTestId("review-item").filter({ hasText: "한글 오탈자" }).getByTestId("review-decision");
    await sel.selectOption("fixed");
    await page.reload();
    await page.getByTestId("review-item").first().waitFor();
    assert((await page.getByTestId("review-item").filter({ hasText: "한글 오탈자" }).getByTestId("review-decision").inputValue()) === "fixed", "처리 상태가 저장되지 않음");
    await page.goto(`${BASE}/reviews?tab=ai`);
    await page.getByTestId("review-row").first().waitFor();
  });

  await step("대시보드: 최근 재해사례·법령 개정·AI 추천 주제 카드", async () => {
    await page.goto(`${BASE}/dashboard`);
    await page.getByTestId("dash-cases").getByText(/끼임/).first().waitFor();
    await page.getByTestId("dash-laws").getByText(/제92조/).first().waitFor();
    await page.getByTestId("dash-laws").getByText(/개정 반영/).first().waitFor();
    await page.getByTestId("dash-plans").getByText(/슈트/).first().waitFor();
  });

  // ---- 열람자 ----
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "ko-KR" });
  const viewer = await ctx2.newPage();
  viewer.setDefaultTimeout(30000);
  viewer.on("pageerror", (e) => consoleErrors.push(String(e)));
  shotPage = viewer;
  await step("열람자: AI·가져오기·수집 API 403, 등록·검토 버튼 숨김, 읽기 가능", async () => {
    await signUp(viewer, "viewer4@test.local", "열람자4");
    const post = (path, body) => api(viewer, path, { method: "POST", body: JSON.stringify(body) });
    const checks = [
      ["/api/planner/recommend", { criteria: ["seasonal"], userTopic: "", industry: "", count: 3, confirm: true }],
      ["/api/reviews", { projectId: projectUrl.split("/").pop(), images: [], confirm: true }],
      ["/api/accidents/extract", { text: "가".repeat(40), fileName: "", consent: true }],
      ["/api/laws/import", { mst: "100002", articles: ["제91조"], obligation: "mandatory", industries: [], keywords: [] }],
      ["/api/intel/items", { title: "x", url: "https://www.moel.go.kr/z", summary: "", body: "", category: "press", publishedAt: "", effectiveAt: "", org: "moel" }],
    ];
    for (const [path, body] of checks) {
      const r = await post(path, body);
      assert(r.status === 403, `열람자 ${path} 허용: ${r.status} ${r.raw.slice(0, 200)}`);
    }
    await viewer.goto(`${BASE}/accidents`);
    await viewer.getByTestId("case-row").first().waitFor();
    assert((await viewer.getByTestId("new-case").count()) === 0, "열람자에게 재해사례 등록 버튼 노출");
    await viewer.goto(caseUrl);
    await viewer.locator("#case-title").waitFor();
    assert((await viewer.getByTestId("mark-verified").count()) === 0, "열람자에게 검증 버튼 노출");
    assert((await viewer.getByTestId("save-case").count()) === 0, "열람자에게 저장 버튼 노출");
    await viewer.goto(projectUrl);
    await viewer.getByTestId("ai-review").waitFor();
    assert((await viewer.getByTestId("run-review").count()) === 0, "열람자에게 AI 검토 버튼 노출");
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

console.log(`\n4단계 결과: ${passed} 통과, ${failures.length} 실패`);
if (failures.length) {
  console.log("실패 항목:", failures.join(", "));
  console.log("\n--- 서버 로그(마지막 80줄) ---\n" + serverLog.split("\n").slice(-80).join("\n"));
  process.exit(1);
}
process.exit(0);
