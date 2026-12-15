/**
 * 3단계(콘텐츠 제작 확장) E2E 시나리오 — Firebase 에뮬레이터 + Next.js dev + Chromium + OpenAI 모의 서버
 * - 원소스 등록(개인정보 점검·익명화) → 원소스로 A3 포스터: AI 문구 → AI 이미지 → 편집기 AI 편집(제안·적용) → 템플릿 저장 → PDF(A3)·PNG(300DPI) 출력
 * - 카드뉴스 8쪽: AI 구성 → 디자인 반영 → 빈 페이지 이미지 일괄 생성 → 페이지별 AI 다시 생성 → PNG ZIP
 * - 저장한 템플릿 재사용, 홈페이지 게시자료(게시글·썸네일·미리보기·ZIP·게시 기록)
 * - 원소스 수정 → 연결 결과물 '변경 확인 필요' → 확인 완료, 원소스로 웹툰 생성
 * - 서버 검증: 열람자 403, 비용 확인 불일치 409, 개인정보 422
 */
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
import { startMockOpenAI } from "./mock-openai.mjs";
const JSZip = require("jszip");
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
  INITIAL_SUPER_ADMIN_EMAILS: "admin@test.local,studio@test.local,design@test.local",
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
    if (shotPage) await shotPage.screenshot({ path: `${SHOTS}/s3-fail-${failures.length}.png` }).catch(() => {});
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

const pdfPageSize = (buf) => {
  const m = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(buf.toString("latin1"));
  return m ? [Number(m[1]), Number(m[2])] : null;
};
const pdfPages = (buf) => (buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;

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
    await d.getByTestId("cost-confirm").click();
    await d.waitFor({ state: "detached" });
  }
  const dl = async (testId) => {
    const [d] = await Promise.all([page.waitForEvent("download", { timeout: 90000 }), page.getByTestId(testId).click()]);
    const file = `${TMP}/s3-${d.suggestedFilename()}`;
    await d.saveAs(file);
    return { buf: readFileSync(file), name: d.suggestedFilename() };
  };
  const saved = () => page.getByTestId("editor-save-state").getByText("저장됨").waitFor({ timeout: 20000 });
  const idFromUrl = () => new URL(page.url()).pathname.split("/").pop();

  await step("최고관리자 가입 및 비용 한도 설정", async () => {
    await signUp(page, "design@test.local", "디자인담당");
    await page.getByTestId("user-menu").getByText("최고관리자").waitFor();
    const cur = await api(page, "/api/settings");
    const cost = { ...cur.body.settings.cost, monthlyLimitUsd: 50, blockOnExceed: true };
    const r = await api(page, "/api/settings", { method: "PUT", body: JSON.stringify({ cost }) });
    assert(r.status === 200, `설정 저장 실패 ${r.status} ${r.raw}`);
  });

  let topicUrl = "";
  await step("원소스 등록: 개인정보 점검 → 익명화 후 저장(v1)", async () => {
    await page.goto(`${BASE}/osmu`);
    await page.getByTestId("new-topic").click();
    await page.locator("#tp-title").fill("믹서트럭 하차 중 추락");
    await page.locator("#tp-topic").fill("믹서트럭 상부 작업 후 하차 시 3점 지지");
    await page.locator("#tp-summary").fill("발판에서 미끄러져 추락. 담당 연락처 010-2222-3333");
    await page.locator("#tp-rules").fill("3점 지지\n젖은 발판 사용 금지");
    await page.getByTestId("create-topic").click();
    await page.getByTestId("pii-dialog").waitFor();
    assert((await page.getByTestId("pii-keep").count()) === 0, "고위험 개인정보인데 '그대로 저장' 허용");
    await page.getByTestId("pii-anonymize").click();
    await page.waitForURL(/\/osmu\/[A-Za-z0-9]+$/);
    topicUrl = page.url();
    await page.getByTestId("topic-history").getByText("v1").waitFor();
    const summary = await page.locator("#tp-summary").inputValue();
    assert(!summary.includes("010-2222-3333") && summary.includes("[전화번호]"), `익명화되지 않음: ${summary}`);
  });

  let posterUrl = "";
  let posterId = "";
  await step("원소스로 A3 포스터 만들기(원소스 연결 표시)", async () => {
    await page.getByTestId("osmu-poster").click();
    await page.waitForURL(/\/poster\?/);
    await page.getByTestId("create-content").waitFor();
    await page.waitForFunction(() => document.querySelector("#ps-title")?.value === "믹서트럭 하차 중 추락");
    assert((await page.locator("#ps-paper").inputValue()) === "A3", "A3 규격이 선택되지 않음");
    await page.getByTestId("create-content").click();
    await page.waitForURL(/\/poster\/[A-Za-z0-9]+$/);
    posterUrl = page.url();
    posterId = idFromUrl();
    await page.getByTestId("source-banner").getByText("믹서트럭 하차 중 추락").waitFor();
    assert((await page.getByTestId("source-outdated").count()) === 0, "새 결과물인데 변경 확인 필요 표시");
  });

  await step("포스터 AI 문구: 비용 확인 → 제안 → 적용", async () => {
    await page.getByTestId("step-copy").click();
    await page.getByTestId("gen-copy").click();
    await confirmCost(page);
    await page.getByTestId("copy-proposal").getByText("잠깐의 확인이 생명을 지킵니다").waitFor();
    assert((await page.locator("#pc-title").inputValue()) === "", "제안이 적용 전에 반영됨");
    await page.getByTestId("apply-copy").click();
    await page.waitForFunction(() => document.querySelector("#pc-title")?.value === "올라갈 때도 내려올 때도 3점 지지");
  });

  await step("포스터 대표 이미지 AI 생성 → 템플릿에 배치", async () => {
    await page.getByTestId("step-image").click();
    const before = mockLog.length;
    await page.getByTestId("gen-image").click();
    await confirmCost(page);
    await page.getByTestId("poster-preview").locator("canvas").first().waitFor();
    await page.getByTestId("image-versions").locator("img").first().waitFor();
    const call = mockLog.slice(before).find((l) => l.path.startsWith("/v1/images"));
    assert(call && call.size === "1024x1536" && call.prompt.includes("concrete mixer"), `이미지 요청 이상: ${JSON.stringify(call)}`);
  });

  await step("편집기: 3단 구성 + AI 편집 패널(제안 → 적용) + 자동 저장", async () => {
    await page.getByTestId("step-editor").click();
    await page.getByTestId("editor-tools").waitFor();
    await page.getByTestId("editor-canvas").locator("canvas").first().waitFor();
    await page.getByTestId("layer-list").getByText("슬로건").first().waitFor();
    await page.getByTestId("ai-instruction").fill("슬로건을 더 짧고 강하게, 수칙은 3개로");
    await page.getByTestId("ai-edit-run").click();
    await confirmCost(page);
    await page.getByTestId("ai-proposal").getByText("AI가 고친 슬로건").waitFor();
    await page.getByTestId("ai-apply").click();
    await saved();
    await page.getByTestId("layer-list").getByText("슬로건").first().click();
    await page.waitForFunction(() => document.querySelector('[data-testid="layer-text"]')?.value === "AI가 고친 슬로건");
    await page.screenshot({ path: `${SHOTS}/s3-01-poster-editor.png` });
  });

  await step("편집 내용을 우리 회사 템플릿으로 저장", async () => {
    await page.getByTestId("save-template").click();
    await page.locator("#tpl-name").fill("우리 A3 포스터");
    await page.getByTestId("save-template-submit").click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
  });

  await step("포스터 출력: 검토 전 차단 → A3 PDF · 300DPI PNG", async () => {
    await page.reload();
    await page.getByTestId("step-export").click();
    await page.getByTestId("export-preview").locator("canvas").first().waitFor();
    assert(await page.getByTestId("export-pdf").isDisabled(), "검토 전 출력 가능");
    await page.getByTestId("review-check").check();
    await page.waitForFunction(() => !document.querySelector('[data-testid="export-pdf"]')?.disabled);
    const pdf = (await dl("export-pdf")).buf;
    assert(pdf.subarray(0, 4).toString() === "%PDF", "PDF 형식 아님");
    const size = pdfPageSize(pdf);
    assert(size && Math.abs(size[0] - 841.89) < 2 && Math.abs(size[1] - 1190.55) < 2, `A3 크기가 아님: ${size}`);
    const png = (await dl("export-png")).buf;
    const meta = await sharp(png).metadata();
    assert(meta.width === 3508 && meta.height === 4960, `300DPI A3 픽셀 아님: ${meta.width}x${meta.height}`);
    // 대표 이미지(파란색)가 렌더링됨
    const { data, info } = await sharp(png).resize(60, 80, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
    let blue = 0;
    for (let i = 0; i < data.length; i += info.channels) if (data[i + 2] > 200 && data[i] < 60 && data[i + 1] < 60) blue++;
    assert(blue > 100, `대표 이미지가 출력에 없음(파란 픽셀 ${blue})`);
    await page.screenshot({ path: `${SHOTS}/s3-02-poster-export.png` });
  });

  await step("원소스로 카드뉴스(기본 8쪽) → AI 구성 → 디자인 반영", async () => {
    await page.goto(topicUrl);
    await page.getByTestId("osmu-cardnews").click();
    await page.waitForFunction(() => document.querySelector("#cn-title")?.value === "믹서트럭 하차 중 추락");
    assert((await page.getByTestId("card-roles").locator("select").count()) === 8, "기본 8쪽 구성이 아님");
    await page.getByTestId("create-content").click();
    await page.waitForURL(/\/cardnews\/[A-Za-z0-9]+$/);
    await page.getByTestId("step-copy").click();
    await page.getByTestId("gen-copy").click();
    await confirmCost(page);
    await page.getByTestId("copy-proposal").getByText("8. [마무리 메시지]").waitFor();
    await page.getByTestId("apply-copy").click();
    await page.getByRole("textbox", { name: "1쪽 제목" }).waitFor();
    await page.waitForFunction(() => document.querySelector('[aria-label="1쪽 제목"]')?.value === "1쪽 제목");
    await page.getByTestId("compose-pages").click();
    await page.getByTestId("page-list").waitFor();
    assert((await page.getByTestId("page-list").locator("button").count()) === 8, "8쪽 디자인이 만들어지지 않음");
  });

  await step("카드뉴스: 빈 페이지 이미지 일괄 생성(1회 비용 확인)", async () => {
    const btn = page.getByTestId("gen-all-images");
    const label = await btn.innerText();
    const n = Number(/\((\d+)\)/.exec(label)?.[1] ?? 0);
    assert(n > 0, `이미지 자리가 없음: ${label}`);
    const before = mockLog.filter((l) => l.path.startsWith("/v1/images")).length;
    await btn.click();
    await confirmCost(page);
    await page.waitForFunction(() => /\(0\)/.test(document.querySelector('[data-testid="gen-all-images"]')?.textContent ?? ""), null, { timeout: 90000 });
    const after = mockLog.filter((l) => l.path.startsWith("/v1/images")).length;
    assert(after - before === n, `생성 수 불일치: ${after - before} / ${n}`);
  });

  await step("카드뉴스: 3쪽만 AI 다시 생성 → 제안 적용", async () => {
    await page.getByTestId("page-thumb-2").click();
    await page.getByTestId("regen-page").click();
    await confirmCost(page);
    await page.getByTestId("regen-proposal").getByText("다시 쓴 페이지 제목").waitFor();
    const call = mockLog.filter((l) => l.schema === "cardnews_page").at(-1);
    assert(String(call?.input).includes("3번째 페이지"), "3쪽 재생성 요청이 아님");
    await page.getByTestId("apply-regen").click();
    await saved();
    await page.screenshot({ path: `${SHOTS}/s3-03-cardnews-editor.png` });
  });

  await step("카드뉴스 출력: 8장 PNG ZIP · PDF 8쪽", async () => {
    await page.reload();
    await page.getByTestId("step-export").click();
    await page.getByTestId("review-check").check();
    await page.waitForFunction(() => !document.querySelector('[data-testid="export-png"]')?.disabled);
    const zipBuf = (await dl("export-png")).buf;
    const zip = await JSZip.loadAsync(zipBuf);
    const pngs = Object.keys(zip.files).filter((f) => f.endsWith(".png"));
    assert(pngs.length === 8, `ZIP 안 PNG ${pngs.length}장`);
    const first = await sharp(await zip.file(pngs.sort()[0]).async("nodebuffer")).metadata();
    assert(first.width === 2160 && first.height === 2700, `카드 크기 이상 ${first.width}x${first.height}`);
    const pdf = (await dl("export-pdf")).buf;
    assert(pdfPages(pdf) === 8, `PDF 쪽수 ${pdfPages(pdf)}`);
  });

  await step("디자인 템플릿: 저장한 템플릿 목록 → 이 템플릿으로 새 포스터", async () => {
    await page.goto(`${BASE}/templates`);
    await page.getByTestId("builtin-tpl-poster-classic").locator("canvas").first().waitFor();
    const card = page.getByTestId("user-template").filter({ hasText: "우리 A3 포스터" });
    await card.waitFor();
    await card.getByRole("link", { name: "이 템플릿으로 만들기" }).click();
    await page.waitForURL(/\/poster\?new=1&template=tpl/);
    await page.waitForFunction(() => document.querySelector("#ps-tpl")?.value.startsWith("tpl:"));
    await page.locator("#ps-title").fill("템플릿 재사용 포스터");
    await page.locator("#ps-topic").fill("3점 지지");
    await page.getByTestId("create-content").click();
    await page.waitForURL(/\/poster\/[A-Za-z0-9]+$/);
    await page.getByTestId("step-editor").click();
    await page.getByTestId("start-design").click();
    await page.getByTestId("layer-list").getByText("슬로건").first().waitFor();
    await saved();
  });

  await step("홈페이지 게시자료: 원본(포스터) → AI 게시글 → 썸네일 → 미리보기 → ZIP", async () => {
    await page.goto(`${BASE}/publishing?new=1&source=poster:${posterId}`);
    await page.locator("#pb-title").fill("[안전보건] 믹서트럭 하차 3점 지지");
    await page.getByTestId("create-content").click();
    await page.waitForURL(/\/publishing\/[A-Za-z0-9]+$/);
    await page.getByTestId("step-post").click();
    await page.getByTestId("gen-copy").click();
    await confirmCost(page);
    await page.getByTestId("copy-proposal").waitFor();
    await page.getByTestId("apply-copy").click();
    await page.waitForFunction(() => document.querySelector("#pp-title")?.value.includes("3점 지지가 생명"));
    await page.getByTestId("post-laws").getByText("미검증").waitFor();
    const call = mockLog.filter((l) => l.schema === "publishing_post").at(-1);
    assert(String(call.input).includes("(1개)"), "게시 이미지 계획이 전달되지 않음");
    await page.getByTestId("step-thumbnail").click();
    await page.getByTestId("add-thumb").click();
    await page.getByTestId("thumb-list").locator("canvas").first().waitFor();
    await saved();
    await page.getByTestId("step-package").click();
    await page.getByTestId("prepare-package").click();
    const frame = page.frameLocator('[data-testid="post-preview"]');
    await frame.getByText("3점 지지가 생명을 지킵니다").first().waitFor({ timeout: 60000 });
    assert(await page.getByTestId("download-zip").isDisabled(), "검토 전 ZIP 다운로드 가능");
    await page.getByTestId("review-check").check();
    await page.waitForFunction(() => !document.querySelector('[data-testid="download-zip"]')?.disabled);
    const zip = await JSZip.loadAsync((await dl("download-zip")).buf);
    const names = Object.keys(zip.files);
    for (const f of ["post.html", "post.txt", "seo.txt", "laws_and_preventions.txt", "README.txt", "images/01.jpg"]) assert(names.includes(f), `ZIP에 ${f} 없음: ${names}`);
    assert(names.some((n) => n.startsWith("images/thumbnail_1200x630")), `썸네일 없음: ${names}`);
    const html = await zip.file("post.html").async("string");
    assert(html.includes('src="images/01.jpg"') && html.includes('alt="이미지 1 설명"') && !html.includes("<script"), "post.html 내용 이상");
    const laws = await zip.file("laws_and_preventions.txt").async("string");
    assert(laws.includes("미검증"), "법령 미검증 표시 없음");
    await page.screenshot({ path: `${SHOTS}/s3-04-publishing.png` });
  });

  await step("게시 완료 기록(자동 게시 없음, 확인 후 기록)", async () => {
    await page.getByTestId("published-url").fill("https://example.com/board/123");
    await page.getByTestId("record-published").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "기록" }).click();
    await page.getByTestId("published-info").waitFor();
  });

  await step("원소스 수정 → v2 → 연결 결과물 '변경 확인 필요'(자동 변경 없음)", async () => {
    await page.goto(topicUrl);
    await page.getByTestId("linked-list").getByTestId("linked-item").nth(1).waitFor();
    await page.locator("#tp-preventions").fill("발판 미끄럼 방지 테이프 부착");
    await page.locator("#tp-note").fill("재발방지대책 보완");
    await page.getByTestId("save-topic").click();
    await page.getByTestId("topic-history").getByText("재발방지대책 보완").waitFor();
    await page.getByTestId("linked-outdated").nth(1).waitFor();
    await page.goto(posterUrl);
    await page.getByTestId("source-outdated").getByText("재발방지대책").waitFor();
    await page.getByTestId("step-copy").click();
    assert((await page.locator("#pc-title").inputValue()) === "올라갈 때도 내려올 때도 3점 지지", "결과물이 자동으로 바뀜");
    await page.getByTestId("ack-source").click();
    await page.getByTestId("source-outdated").waitFor({ state: "detached" });
    await page.goto(topicUrl);
    // 포스터는 확인 완료, 카드뉴스만 남음 → 목록에서 확인 완료
    await page.getByTestId("linked-list").getByTestId("linked-item").nth(1).waitFor();
    assert((await page.getByTestId("linked-outdated").count()) === 1, "확인 완료한 포스터가 여전히 변경 확인 필요");
    await page.getByTestId("linked-ack").click();
    await page.getByTestId("linked-outdated").waitFor({ state: "detached" });
  });

  await step("원소스로 사고 발생편 웹툰 생성(자료·분석 미리 채움)", async () => {
    await page.goto(topicUrl);
    await page.getByTestId("osmu-webtoon-case").click();
    await page.waitForURL(/\/webtoon\/[A-Za-z0-9]+$/);
    await page.getByTestId("webtoon-title").getByText("사고 발생편").waitFor();
    await page.getByTestId("source-banner").waitFor();
    await page.getByTestId("step-sources").click();
    await page.getByText("3점 지지").first().waitFor();
  });

  await step("서버 검증: 비용 확인 불일치 409, 개인정보 422", async () => {
    const cid = new URL(posterUrl).pathname.split("/").pop();
    const r1 = await api(page, `/api/contents/${cid}/image`, { method: "POST", body: JSON.stringify({ target: "main", prompt: "x", quality: "high", useReferences: false, confirmedEstimateUsd: 0.000001, force: true }) });
    assert(r1.status === 409 && r1.body.error.code === "COST_CONFIRMATION_REQUIRED", `예상 409, 실제 ${r1.status} ${r1.raw}`);
    const r2 = await api(page, `/api/contents/${cid}/copy`, { method: "POST", body: JSON.stringify({ mode: "revise", instruction: "담당자 연락처 010-5555-6666 넣어줘", confirm: true, force: true }) });
    assert(r2.status === 422 && r2.body.error.code === "PII_DETECTED", `예상 422, 실제 ${r2.status} ${r2.raw}`);
  });

  // ---- 다른 사용자 ----
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "ko-KR" });
  const viewer = await ctx2.newPage();
  viewer.setDefaultTimeout(30000);
  viewer.on("pageerror", (e) => consoleErrors.push(String(e)));
  shotPage = viewer;
  await step("열람자: 포스터 읽기 전용(편집·AI 버튼 없음), AI API 403", async () => {
    await signUp(viewer, "viewer3@test.local", "열람자3");
    const cid = new URL(posterUrl).pathname.split("/").pop();
    const r = await api(viewer, `/api/contents/${cid}/copy`, { method: "POST", body: JSON.stringify({ mode: "create", confirm: true }) });
    assert(r.status === 403, `열람자 AI 생성 허용: ${r.status}`);
    const r2 = await api(viewer, `/api/contents/${cid}/image`, { method: "POST", body: JSON.stringify({ target: "main", prompt: "x", quality: "low", useReferences: false, confirmedEstimateUsd: 0.01 }) });
    assert(r2.status === 403, `열람자 이미지 생성 허용: ${r2.status}`);
    await viewer.goto(posterUrl);
    await viewer.getByText("읽기 전용").waitFor();
    await viewer.getByTestId("step-copy").click();
    assert((await viewer.getByTestId("gen-copy").count()) === 0, "열람자에게 AI 버튼 노출");
    await viewer.goto(`${BASE}/osmu`);
    assert((await viewer.getByTestId("new-topic").count()) === 0, "열람자에게 원소스 등록 버튼 노출");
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

console.log(`\n3단계 결과: ${passed} 통과, ${failures.length} 실패`);
if (failures.length) {
  console.log("실패 항목:", failures.join(", "));
  console.log("\n--- 서버 로그(마지막 80줄) ---\n" + serverLog.split("\n").slice(-80).join("\n"));
  process.exit(1);
}
process.exit(0);
