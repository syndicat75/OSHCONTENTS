/**
 * 1단계 기능 E2E 시나리오 (실제 Firebase 에뮬레이터 + Next.js dev 서버 + Chromium)
 * - 회원가입/로그인, 최고관리자 부트스트랩
 * - 프로젝트 생성·자동저장·버전 저장/복원·즐겨찾기·휴지통/복원·영구삭제
 * - 브랜드 등록(로고 업로드)·기본 지정
 * - 환경설정(서비스명·비용 한도), 사용자 권한 변경
 * - 서버 API 권한 검증(열람자 차단), OpenAI 미설정 안내
 */
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
// playwright는 devDependency 또는 전역 설치본(NODE_PATH)에서 로드
const { chromium } = createRequire(import.meta.url)("playwright");

const PORT = 3100;
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.E2E_SCREENSHOT_DIR || "test-results/e2e";
mkdirSync(SHOTS, { recursive: true });

const env = {
  ...process.env,
  NEXT_PUBLIC_USE_FIREBASE_EMULATOR: "true",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-scs",
  FIREBASE_ADMIN_PROJECT_ID: "demo-scs",
  FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099",
  FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080",
  FIREBASE_STORAGE_EMULATOR_HOST: process.env.FIREBASE_STORAGE_EMULATOR_HOST || "127.0.0.1:9199",
  INITIAL_SUPER_ADMIN_EMAILS: "admin@test.local",
  OPENAI_API_KEY: "",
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
    if (shotPage) await shotPage.screenshot({ path: `${SHOTS}/fail-${failures.length}.png` }).catch(() => {});
    console.log(`  ✘ ${name}\n    ${String(e?.message ?? e).split("\n").slice(0, 6).join("\n    ")}`);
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

// 포트 충돌(이전 실행의 잔여 서버) 방지
try {
  await fetch(`${BASE}/api/health`);
  console.error(`포트 ${PORT}에서 이미 서버가 실행 중입니다. 종료 후 다시 실행하세요.`);
  process.exit(1);
} catch {}
// detached: 종료 시 프로세스 그룹 전체를 정리하기 위함
const server = spawn("node_modules/.bin/next", ["dev", "-p", String(PORT), "-H", "127.0.0.1"], { env, stdio: ["ignore", "pipe", "pipe"], detached: true });
const stopServer = () => {
  try {
    process.kill(-server.pid, "SIGTERM");
  } catch {}
};
process.on("exit", stopServer);
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));

const browser = await chromium.launch();
try {
  await waitForServer();
  console.log("dev 서버 준비 완료");
  // 첫 컴파일이 느려(Turbopack, 캐시 없음) 주요 화면을 미리 요청해 둔다
  for (const path of ["/login", "/dashboard", "/projects", "/brands", "/settings", "/analytics"]) {
    await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(180_000) }).catch(() => {});
  }
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR" });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on("pageerror", (e) => consoleErrors.push(String(e)));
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

  await step("미인증 접근 시 로그인 화면으로 이동", async () => {
    await page.goto(`${BASE}/dashboard`, { timeout: 180_000 });
    await page.waitForURL("**/login", { timeout: 120_000 });
  });

  await step("최고관리자 회원가입 → 대시보드", async () => {
    await signUp(page, "admin@test.local", "관리자");
    await page.getByTestId("user-menu").getByText("최고관리자").waitFor();
    await page.getByTestId("user-menu").getByText("관리자", { exact: true }).waitFor();
    await page.getByTestId("stat-cards").waitFor();
    await page.screenshot({ path: `${SHOTS}/01-dashboard-empty.png` });
  });

  let projectUrl = "";
  await step("프로젝트 관리에서 교육자료 프로젝트 생성", async () => {
    // 5단계부터 대시보드 '교육자료' 빠른 제작은 교육자료 제작소로 연결되므로 프로젝트 관리 경로로 생성한다
    assert((await page.getByRole("link", { name: "교육자료", exact: true }).getAttribute("href")) === "/education?new=1", "빠른 제작 링크 이상");
    await page.goto(`${BASE}/projects?new=education`);
    await page.getByRole("dialog").waitFor();
    await page.getByLabel("프로젝트명").fill("믹서트럭 하차 중 추락재해 예방");
    await page.getByLabel("주제").fill("사다리 3점 지지");
    await page.getByLabel("재해 유형").selectOption("fall");
    await page.getByRole("button", { name: "만들기" }).click();
    await page.waitForURL(/\/projects\/[A-Za-z0-9]+$/);
    projectUrl = page.url();
    await page.getByTestId("project-title").getByText("믹서트럭 하차 중 추락재해 예방").waitFor();
  });

  await step("자동 저장", async () => {
    await page.getByLabel("콘텐츠 제목").fill("올라갈 때도 내려올 때도 3점 지지");
    await page.getByTestId("save-state").getByText("자동 저장됨").waitFor({ timeout: 15000 });
    await page.reload();
    const v = await page.getByLabel("콘텐츠 제목").inputValue();
    assert(v === "올라갈 때도 내려올 때도 3점 지지", `새로고침 후 값 불일치: ${v}`);
  });

  await step("버전 저장 → 수정 → 이전 버전 복원", async () => {
    await page.getByTestId("save-version").click();
    await page.getByLabel("버전 메모").fill("초안");
    await page.getByTestId("confirm-save-version").click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await page.getByTestId("version-list").getByText("초안").waitFor();
    await page.getByLabel("콘텐츠 제목").fill("변경된 제목");
    await page.getByTestId("save-state").getByText("자동 저장됨").waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "v1 복원" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "복원" }).click();
    await page.getByTestId("version-list").getByText("v1 복원 전 자동 백업").waitFor();
    await page.waitForFunction(() => document.querySelector("#p-title")?.value === "올라갈 때도 내려올 때도 3점 지지", null, { timeout: 15000 });
    await page.screenshot({ path: `${SHOTS}/02-project-detail.png` });
  });

  await step("검토 및 승인 패널: 검토 요청 → 승인(6단계 워크플로)", async () => {
    const panel = page.locator('[data-testid="workflow-panel"]:visible');
    await panel.getByTestId("wf-requestReview").click();
    await panel.getByTestId("wf-approve").click();
    await panel.getByTestId("approval-history").locator("li").nth(1).waitFor();
    await page.getByText("승인 완료").first().waitFor();
  });

  await step("목록: 검색·즐겨찾기·복제·휴지통·복원·영구삭제", async () => {
    await page.goto(`${BASE}/projects`);
    await page.getByTestId("project-row").first().waitFor();
    await page.getByRole("button", { name: "즐겨찾기", exact: true }).first().click();
    await page.getByRole("tab", { name: /즐겨찾기/ }).click();
    await page.getByTestId("project-row").first().waitFor();
    await page.getByRole("tab", { name: "전체" }).click();
    // 복제
    await page.getByRole("button", { name: "작업 메뉴" }).first().click();
    await page.getByRole("menuitem", { name: "복제하여 새로 만들기" }).click();
    await page.waitForURL(/\/projects\/[A-Za-z0-9]+$/);
    assert(page.url() !== projectUrl, "복제본 URL이 원본과 같습니다");
    await page.goto(`${BASE}/projects`);
    await page.getByPlaceholder("프로젝트명, 제목, 주제, 태그 검색").fill("(복제)");
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="project-row"]').length === 1);
    // 휴지통 이동
    await page.getByRole("button", { name: "작업 메뉴" }).first().click();
    await page.getByRole("menuitem", { name: "휴지통으로 이동" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "이동" }).click();
    await page.getByText("조건에 맞는 프로젝트가 없습니다.").waitFor();
    await page.getByPlaceholder("프로젝트명, 제목, 주제, 태그 검색").fill("");
    await page.getByRole("tab", { name: /휴지통/ }).click();
    await page.getByTestId("project-row").first().waitFor();
    // 복원 후 다시 휴지통 → 영구 삭제
    await page.getByRole("button", { name: "작업 메뉴" }).first().click();
    await page.getByRole("menuitem", { name: "복원" }).click();
    await page.getByText("휴지통이 비어 있습니다.").waitFor();
    await page.getByRole("tab", { name: "전체" }).click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="project-row"]').length === 2);
  });

  await step("영구 삭제 (확인 후)", async () => {
    await page.getByPlaceholder("프로젝트명, 제목, 주제, 태그 검색").fill("(복제)");
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="project-row"]').length === 1);
    await page.getByRole("button", { name: "작업 메뉴" }).first().click();
    await page.getByRole("menuitem", { name: "휴지통으로 이동" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "이동" }).click();
    await page.getByPlaceholder("프로젝트명, 제목, 주제, 태그 검색").fill("");
    await page.getByRole("tab", { name: /휴지통/ }).click();
    await page.getByRole("button", { name: "작업 메뉴" }).first().click();
    await page.getByRole("menuitem", { name: "영구 삭제" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "영구 삭제" }).click();
    await page.getByText("휴지통이 비어 있습니다.").waitFor();
  });

  await step("브랜드 등록(로고 업로드)·기본 지정", async () => {
    const pngPath = `${SHOTS}/logo-fixture.png`;
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAUklEQVR42u3PMREAAAgEIO2f9J3fUAmYH8HMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMwsLxJ/AYXaV/MbAAAAAElFTkSuQmCC",
      "base64",
    );
    writeFileSync(pngPath, png);
    await page.goto(`${BASE}/brands`);
    await page.getByTestId("new-brand").click();
    await page.getByLabel("회사명").fill("한빛레미콘");
    await page.getByLabel("기본 슬로건").fill("안전은 모든 작업의 시작입니다");
    await page.locator("#b-logo").setInputFiles(pngPath);
    await page.getByRole("button", { name: "저장" }).click();
    await page.getByTestId("brand-list").getByText("한빛레미콘").waitFor();
    await page.getByRole("img", { name: "한빛레미콘 로고" }).waitFor({ timeout: 20000 });
    await page.getByTestId("brand-list").getByText("기본").waitFor();
    await page.screenshot({ path: `${SHOTS}/03-brands.png` });
  });

  await step("환경설정: 서비스명 변경이 사이드바에 반영", async () => {
    await page.goto(`${BASE}/settings`);
    await page.getByLabel("한글명").fill("안전보건 콘텐츠 제작소(테스트)");
    await page.getByTestId("save-service").click();
    await page.locator("aside").getByText("안전보건 콘텐츠 제작소(테스트)").waitFor();
  });

  await step("환경설정: 비용 한도 저장", async () => {
    await page.getByRole("tab", { name: "AI 비용 기준" }).click();
    await page.getByLabel("월 비용 한도 (USD)").fill("30");
    await page.getByTestId("save-cost").click();
    await page.getByText("비용 기준을 저장했습니다.").waitFor();
  });

  await step("AI 모델 탭: API Key 미설정 안내", async () => {
    await page.getByRole("tab", { name: "AI 모델" }).click();
    await page.getByText("미설정").first().waitFor();
    await page.getByText("OPENAI_API_KEY 서버 환경변수가 없어").waitFor();
  });

  await step("시스템 상태 탭", async () => {
    await page.getByRole("tab", { name: "시스템 상태" }).click();
    await page.getByText("Firebase 에뮬레이터 모드로 실행 중입니다").waitFor();
  });

  await step("통계 메뉴(6단계 구현) 진입", async () => {
    await page.goto(`${BASE}/analytics`);
    await page.locator('[data-testid="analytics"]:visible').waitFor();
  });

  await step("대시보드 통계 반영", async () => {
    await page.goto(`${BASE}/dashboard`);
    await page.getByText("믹서트럭 하차 중 추락재해 예방").first().waitFor();
    const total = await page.getByTestId("stat-cards").locator("a").first().innerText();
    assert(total.includes("1"), `전체 콘텐츠 수 불일치: ${total}`);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/04-dashboard.png` });
  });

  // ---- 두 번째 사용자(열람자) ----
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "ko-KR" });
  const viewer = await ctx2.newPage();
  viewer.setDefaultTimeout(30000);
  shotPage = viewer;

  await step("신규 가입자는 일반 열람자: 생성 버튼 없음, 읽기 가능", async () => {
    await signUp(viewer, "worker@test.local", "현장담당");
    await viewer.getByTestId("user-menu").getByText("일반 열람자").waitFor();
    await viewer.goto(`${BASE}/projects`);
    await viewer.getByTestId("project-row").first().waitFor();
    assert((await viewer.getByTestId("new-project").count()) === 0, "열람자에게 새 프로젝트 버튼이 보입니다");
  });

  await step("서버 API 권한 검증: 열람자의 설정 변경·사용자 조회 차단", async () => {
    const token = await viewer.evaluate(async () => {
      const db = indexedDB.open("firebaseLocalStorageDb");
      return await new Promise((res) => {
        db.onsuccess = () => {
          const tx = db.result.transaction("firebaseLocalStorage", "readonly");
          const all = tx.objectStore("firebaseLocalStorage").getAll();
          all.onsuccess = () => res(all.result[0]?.value?.stsTokenManager?.accessToken);
        };
      });
    });
    assert(token, "ID 토큰을 가져오지 못했습니다");
    const h = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    const put = await fetch(`${BASE}/api/settings`, { method: "PUT", headers: h, body: JSON.stringify({ serviceNameKo: "해킹" }) });
    assert(put.status === 403, `설정 변경이 차단되지 않음: ${put.status}`);
    const list = await fetch(`${BASE}/api/admin/users`, { headers: h });
    assert(list.status === 403, `사용자 목록이 차단되지 않음: ${list.status}`);
    const test = await fetch(`${BASE}/api/ai/test`, { method: "POST", headers: h, body: JSON.stringify({ confirm: true }) });
    assert(test.status === 403, `AI 테스트가 차단되지 않음: ${test.status}`);
    const noauth = await fetch(`${BASE}/api/ai/status`);
    assert(noauth.status === 401, `미인증 요청이 차단되지 않음: ${noauth.status}`);
  });

  shotPage = page;
  await step("최고관리자가 열람자를 제작자로 변경 → 실시간 반영", async () => {
    await page.goto(`${BASE}/settings`);
    await page.getByRole("tab", { name: "사용자 및 권한" }).click();
    await page.getByLabel("worker@test.local 역할").selectOption("creator");
    await page.getByRole("alertdialog").getByRole("button", { name: "변경" }).click();
    await page.getByText("변경했습니다.").waitFor();
    await viewer.getByTestId("user-menu").getByText("콘텐츠 제작자").waitFor({ timeout: 20000 });
    await viewer.getByTestId("new-project").waitFor();
  });

  await step("제작자는 타인 프로젝트를 수정할 수 없음(열람 전용 표시)", async () => {
    await viewer.goto(projectUrl);
    await viewer.getByText("열람 전용입니다").waitFor();
  });

  await step("OpenAI 미설정 시 AI 호출은 503 + 해결 방법 안내", async () => {
    const token = await page.evaluate(async () => {
      const db = indexedDB.open("firebaseLocalStorageDb");
      return await new Promise((res) => {
        db.onsuccess = () => {
          const all = db.result.transaction("firebaseLocalStorage", "readonly").objectStore("firebaseLocalStorage").getAll();
          all.onsuccess = () => res(all.result[0]?.value?.stsTokenManager?.accessToken);
        };
      });
    });
    const r = await fetch(`${BASE}/api/ai/test`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ confirm: true }) });
    const body = await r.json();
    assert(r.status === 503, `예상 503, 실제 ${r.status}`);
    assert(["MODEL_NOT_CONFIGURED", "OPENAI_NOT_CONFIGURED"].includes(body.error.code), `오류 코드: ${body.error.code}`);
    assert(body.error.hint, "해결 방법(hint)이 없습니다");
  });

  await step("모바일 화면 및 다크 모드", async () => {
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "ko-KR", colorScheme: "dark", deviceScaleFactor: 2 });
    const mp = await m.newPage();
    // 동일 사용자 세션 복사 없이 새 로그인
    await mp.goto(`${BASE}/login`);
    await mp.getByLabel("이메일").fill("admin@test.local");
    await mp.getByLabel("비밀번호").fill("Passw0rd!23");
    await mp.getByRole("button", { name: "로그인", exact: true }).click();
    await mp.waitForURL("**/dashboard");
    await mp.getByTestId("stat-cards").waitFor();
    await mp.waitForTimeout(800);
    await mp.screenshot({ path: `${SHOTS}/05-mobile-dark.png` });
    await mp.getByRole("button", { name: "메뉴 열기" }).click();
    await mp.getByRole("dialog").getByText("콘텐츠 제작 이력").waitFor();
    await mp.screenshot({ path: `${SHOTS}/06-mobile-menu.png` });
    await m.close();
  });

  await step("로그인 후 서버 확인 실패 시 원인·해결 방법 표시(무반응 방지)", async () => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "ko-KR" });
    const p = await c.newPage();
    // 배포 설정 오류(Firestore 미생성)를 흉내: /api/me만 503으로 응답
    await p.route("**/api/me", (r) =>
      r.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "FIRESTORE_NOT_CREATED", message: "Firestore 데이터베이스가 아직 만들어지지 않았습니다.", hint: "Firebase 콘솔에서 생성하세요." } }) }),
    );
    await p.goto(`${BASE}/login`);
    await p.getByLabel("이메일").fill("admin@test.local");
    await p.getByLabel("비밀번호").fill("Passw0rd!23");
    await p.getByRole("button", { name: "로그인", exact: true }).click();
    await p.getByTestId("error-message").getByText("Firestore 데이터베이스가 아직").waitFor();
    await p.getByTestId("error-hint").getByText("Firebase 콘솔에서 생성하세요.").waitFor();
    await p.screenshot({ path: `${SHOTS}/08-login-server-error.png` });
    // 설정이 고쳐지면 [다시 시도]로 정상 진입
    await p.unroute("**/api/me");
    await p.getByRole("button", { name: "다시 시도" }).click();
    await p.waitForURL("**/dashboard");
    await c.close();
  });

  shotPage = page;
  await step("사이드바 접기/펼치기", async () => {
    await page.goto(`${BASE}/dashboard`);
    // 개발 모드에서는 Next.js 개발 표시기가 버튼을 가릴 수 있어 DOM 클릭 이벤트로 실행
    await page.getByRole("button", { name: "사이드바 접기" }).dispatchEvent("click");
    await page.getByRole("button", { name: "사이드바 펼치기" }).waitFor();
    await page.screenshot({ path: `${SHOTS}/07-sidebar-collapsed.png` });
    await page.getByRole("button", { name: "사이드바 펼치기" }).dispatchEvent("click");
    await page.getByRole("button", { name: "사이드바 접기" }).waitFor();
  });

  await step("브라우저 런타임 오류 없음", async () => {
    assert(consoleErrors.length === 0, consoleErrors.join("\n"));
  });
} finally {
  await browser.close();
  stopServer();
}

console.log(`\n결과: ${passed} 통과, ${failures.length} 실패`);
if (failures.length) {
  console.log("실패 항목:", failures.join(", "));
  console.log("\n--- 서버 로그(마지막 60줄) ---\n" + serverLog.split("\n").slice(-60).join("\n"));
  process.exit(1);
}
process.exit(0);
