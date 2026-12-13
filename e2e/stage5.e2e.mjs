/**
 * 5단계(교육 콘텐츠) E2E 시나리오 — Firebase 에뮬레이터 + Next.js dev + Chromium + OpenAI 모의 서버
 * - 교육자료: 재해사례 DB 선택 → AI 생성(비용 확인·제안) → 적용(슬라이드 자동 구성) → 법령 DB 대조(미검증 표시)·DB에 없는 사례는 가상 예시
 *   → 슬라이드 편집 → 최종 검토 전 출력 차단 → 최종 검토 → PPTX(편집 가능한 글상자·표·발표자 노트)·DOCX 5종·PDF
 * - 교육자료 문제로 퀴즈 만들기(AI 호출 없음) → 문제지·정답지 PDF
 * - TBM 5분: AI 작성 → A4 양식(참여자 확인란) → A4 PDF·DOCX
 * - 퀴즈 AI 출제 → DOCX
 * - 전자책: 표지 → 챕터(교육자료·재해사례 불러오기, 새 글 페이지) → AI 머리말 → 미리보기(자동 목차·쪽 번호) → PDF(A5)·EPUB
 * - 원소스에서 교육자료·TBM·퀴즈·전자책 만들기 진입, 서버 검증: 비용 확인 누락 400, 개인정보 422, 열람자 403
 */
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
import { startMockOpenAI } from "./mock-openai.mjs";
const JSZip = require("jszip");
const { chromium } = require("playwright");


const PORT = 3105;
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
  INITIAL_SUPER_ADMIN_EMAILS: "admin@test.local,studio@test.local,design@test.local,safety@test.local,edu@test.local",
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
    if (shotPage) await shotPage.screenshot({ path: `${SHOTS}/s5-fail-${failures.length}.png` }).catch(() => {});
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
    const [d] = await Promise.all([page.waitForEvent("download", { timeout: 90000 }), page.locator(`[data-testid="${testId}"]:visible`).click()]);
    const file = `${TMP}/s5-${d.suggestedFilename()}`;
    await d.saveAs(file);
    return { buf: readFileSync(file), name: d.suggestedFilename() };
  };

  // 이전 화면이 숨김 상태로 남아 있을 수 있어(라우트 보존) 보이는 요소만 고른다
  const vis = (testId) => page.locator(`[data-testid="${testId}"]:visible`);
  const idFromUrl = () => new URL(page.url()).pathname.split("/").pop();
  const confirmBtn = async (testId) => {
    await page.getByTestId(testId).click();
    await confirmCost(page);
  };
  const zipText = async (buf, name) => {
    const z = await JSZip.loadAsync(buf);
    const f = z.file(name);
    return f ? f.async("string") : null;
  };

  await step("최고관리자 가입 및 비용 한도 설정", async () => {
    await signUp(page, "edu@test.local", "교육담당");
    await page.getByTestId("user-menu").getByText("최고관리자").waitFor();
    const cur = await api(page, "/api/settings");
    const cost = { ...cur.body.settings.cost, monthlyLimitUsd: 50, blockOnExceed: true };
    const r = await api(page, "/api/settings", { method: "PUT", body: JSON.stringify({ cost }) });
    assert(r.status === 200, `설정 저장 실패 ${r.status} ${r.raw}`);
  });

  // 재해사례·법령 DB 준비(에뮬레이터 관리자 권한으로 직접 등록 — 등록 화면은 4단계 E2E에서 검증)
  const FS = `http://${env.FIRESTORE_EMULATOR_HOST}/v1/projects/demo-scs/databases/(default)/documents`;
  const toValue = (v) =>
    v === null ? { nullValue: null }
      : Array.isArray(v) ? { arrayValue: { values: v.map(toValue) } }
      : typeof v === "boolean" ? { booleanValue: v }
      : typeof v === "number" ? { integerValue: String(v) }
      : typeof v === "object" ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toValue(x)])) } }
      : { stringValue: String(v) };
  const seed = async (col, id, data) => {
    const r = await fetch(`${FS}/${col}?documentId=${id}`, { method: "POST", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, toValue(v)])) }) });
    if (!r.ok) throw new Error(`시드 실패 ${col}/${id}: ${r.status} ${await r.text()}`);
  };
  let orgId = "";
  await step("재해사례(검증)·법령 조문(검증) DB 준비", async () => {
    const token = await tokenOf(page);
    const uid = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).user_id;
    const u = await (await fetch(`${FS}/users/${uid}`, { headers: { Authorization: "Bearer owner" } })).json();
    orgId = u.fields.orgId.stringValue;
    const base = { orgId, ownerId: uid, ownerName: "교육담당", tags: [], deleted: false, updatedBy: uid };
    await seed("accidentCases", "caseFork1", {
      ...base, title: "물류창고 지게차 후진 충돌", occurredAt: "2025-03-02", location: "물류창고", industry: "", accidentType: "", workType: "지게차 운반",
      overview: "지게차가 후진하던 중 뒤편 통로를 지나던 작업자와 충돌하였다.", result: "골절", directCauses: ["유도자 미배치"], indirectCauses: [], rootCauses: [], humanFactors: [], materialFactors: [], managementFactors: [],
      hazards: ["후진 사각지대"], preventions: ["유도자 배치", "보행 통로 분리"], laws: [], fieldStates: {}, anonymized: true, attachments: [], extraction: null,
      source: { kind: "manual", orgName: "안전보건공단", url: "https://example.org/case", publishedAt: "2025-04-01", collectedAt: "2025-04-02", effectiveAt: "", status: "verified", verifiedBy: "교육담당", verifiedAt: "2025-04-03", note: "" },
    });
    await seed("legalReferences", "law172", {
      ...base, lawName: "산업안전보건기준에 관한 규칙", lawType: "고용노동부령", article: "제172조", articleTitle: "접촉의 방지", text: "사업주는 차량계 하역운반기계등을 사용하여 작업을 하는 경우에 ...", summary: "접촉 방지",
      obligation: "mandatory", industries: [], keywords: ["지게차"], api: null, revisions: [],
      source: { kind: "manual", orgName: "국가법령정보센터", url: "https://www.law.go.kr", publishedAt: "", collectedAt: "2025-01-02", effectiveAt: "2025-01-01", status: "verified", verifiedBy: "교육담당", verifiedAt: "2025-01-03", note: "" },
    });
  });

  let eduId = "";
  await step("교육자료 만들기: 기본정보 + 재해사례 DB 선택", async () => {
    await page.goto(`${BASE}/education?new=1`);
    await page.getByTestId("create-content").waitFor();
    await page.locator("#edu-title").fill("지게차 안전작업");
    await page.locator("#edu-aud").first().fill("물류센터 지게차 운전원");
    await page.locator("#edu-topic").fill("지게차 후진 시 보행자 충돌 예방");
    await page.locator("#edu-min").fill("30");
    await page.getByTestId("edu-cases").getByRole("button", { name: /물류창고 지게차 후진 충돌/ }).click();
    await page.getByTestId("create-content").click();
    await page.waitForURL(/\/education\/[A-Za-z0-9]+$/);
    eduId = idFromUrl();
    await page.getByTestId("basics-next").click();
    await page.getByTestId("gen-material").waitFor();
  });

  await step("AI 교육자료: 비용 확인 → 제안(적용 전 저장 안 됨) → 적용 시 슬라이드 자동 구성", async () => {
    const before = mockLog.length;
    await confirmBtn("gen-material");
    await page.getByTestId("material-proposal").waitFor();
    const call = mockLog.slice(before).find((l) => l.schema === "education_material");
    assert(call && call.input.includes("caseId=caseFork1") && call.input.includes("제172조"), "DB 근거(사례·법령)가 AI 입력에 없음");
    assert((await page.getByTestId("page-list").count()) === 0, "적용 전에 슬라이드 생성");
    await page.getByTestId("apply-material").click();
    await page.getByTestId("time-coverage").waitFor();
    await page.getByTestId("mat-tab-hazards").click();
    await page.getByTestId("risk-score").first().getByText("16").waitFor();
  });

  await step("법령 DB 대조·사례 검증: 검증 조문만 '검증', 없는 사례는 [가상 예시]", async () => {
    await page.getByTestId("mat-tab-facts").click();
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="cases-editor"] input, [data-testid="cases-editor"] textarea')].some((x) => x.value === "[가상 예시] 지어낸 사례"));
    assert(!(await page.evaluate(() => [...document.querySelectorAll('[data-testid="cases-editor"] input')].some((x) => x.value === "지어낸 사례"))), "가상 예시 표시 없음");
    const r = await api(page, `/api/contents/${eduId}/generate`, { method: "POST", body: JSON.stringify({ mode: "create" }) });
    assert(r.status === 400, `비용 확인 없이 생성 허용: ${r.status}`);
    await page.getByTestId("step-review").click();
    const text = await page.getByTestId("review-findings").innerText();
    assert(/법령 2건 중 미검증 1건: 가짜법 제999조/.test(text), `법령 검증 표시 이상: ${text}`);
    assert(/가상 예시 1건/.test(text), `사례 표시 이상: ${text}`);
  });

  await step("슬라이드 편집: 11장, 강사 설명은 별도 저장", async () => {
    await page.getByTestId("step-slides").click();
    await page.getByTestId("page-thumb-10").waitFor();
    await page.getByTestId("page-thumb-1").click();
    await page.getByTestId("slide-notes").fill("후진 전 반드시 유도자 신호를 확인하도록 강조합니다.");
    await page.getByTestId("save-notes").click();
    await page.getByText("강사 설명을 저장했습니다").first().waitFor();
    await page.screenshot({ path: `${SHOTS}/s5-01-edu-slides.png` });
  });

  await step("최종 검토 전 출력 차단 → 최종 검토 완료", async () => {
    await page.getByTestId("step-export").click();
    assert(await page.getByTestId("export-pptx").isDisabled(), "최종 검토 전 PPTX 허용");
    await page.getByTestId("step-review").click();
    assert(await page.getByTestId("final-review-submit").isDisabled(), "항목 미확인인데 완료 가능");
    for (const k of ["legalHours", "laws", "cases", "ppe", "site"]) await page.getByTestId(`final-${k}`).check();
    await page.getByTestId("final-review-submit").click();
    await page.getByTestId("export-pptx").waitFor();
    await page.waitForFunction(() => !document.querySelector('[data-testid="export-pptx"]')?.disabled);
  });

  await step("PPTX: 11장·편집 가능한 글상자·표·발표자 노트·Noto Sans KR", async () => {
    const { buf, name } = await dl("export-pptx");
    // 헤드리스 Chromium은 한글 파일명을 'download'로 보고하므로 이름 대신 내용으로 확인
    assert(buf.subarray(0, 2).toString() === "PK", `ZIP(PPTX) 형식 아님: ${name}`);
    assert((await zipText(buf, "[Content_Types].xml")).includes("presentationml"), "PowerPoint 파일이 아님");
    const z = await JSZip.loadAsync(buf);
    const slides = Object.keys(z.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
    assert(slides.length === 11, `슬라이드 수 ${slides.length}`);
    const all = (await Promise.all(slides.map((f) => z.file(f).async("string")))).join("\n");
    assert(all.includes("<a:tbl>"), "표가 PowerPoint 표로 만들어지지 않음");
    assert(all.includes("Noto Sans KR"), "글꼴 지정 없음");
    assert(all.includes("지게차 주요 위험"), "슬라이드 글이 편집 가능한 텍스트가 아님");
    const notes = (await Promise.all(Object.keys(z.files).filter((f) => /notesSlide\d+\.xml$/.test(f)).map((f) => z.file(f).async("string")))).join("\n");
    assert(notes.includes("유도자 신호를 확인"), "강사 설명이 발표자 노트에 없음");
  });

  await step("DOCX 5종(교안·강사용·배포용·평가문제·실습토론)과 슬라이드 PDF", async () => {
    const expect = { plan: "학습 목표", inst: "강사", hand: "지게차 안전수칙", test: "정답", act: "우리 현장 사각지대" };
    for (const [k, word] of Object.entries(expect)) {
      const { buf } = await dl(`export-docx-${k}`);
      const xml = await zipText(buf, "word/document.xml");
      assert(xml && xml.includes(word), `${k} 문서에 '${word}' 없음`);
    }
    const pdf = (await dl("export-pdf")).buf;
    assert(pdf.subarray(0, 4).toString() === "%PDF" && pdfPages(pdf) === 11, `PDF 쪽수 ${pdfPages(pdf)}`);
  });

  await step("교육자료 문제로 퀴즈 만들기(AI 호출 없음) → 문제지·정답지 PDF", async () => {
    const before = mockLog.length;
    await page.getByTestId("to-quiz").click();
    await page.waitForURL(/\/quiz\/[A-Za-z0-9]+$/);
    await page.getByTestId("compose-quiz").click();
    await vis("review-check").waitFor();
    assert(mockLog.length === before, "퀴즈 가져오기에 AI 호출");
    await vis("review-check").check();
    const pdf = (await dl("export-pdf")).buf;
    const size = pdfPageSize(pdf);
    assert(pdfPages(pdf) === 2 && size && Math.abs(size[0] - 595.28) < 2, `문제지·정답지 PDF 이상: ${pdfPages(pdf)}쪽 ${size}`);
  });

  await step("TBM 5분: AI 작성 → A4 양식(참여자 확인란) → A4 PDF·DOCX", async () => {
    await page.goto(`${BASE}/tbm?new=1`);
    await page.locator("#tbm-title").fill("3층 배관 교체 TBM");
    await page.locator("#tbm-work").fill("고소작업대 배관 교체");
    await page.locator("#tbm-content").fill("천장 4m 배관 절단·교체");
    await page.getByTestId("create-content").click();
    await page.waitForURL(/\/tbm\/[A-Za-z0-9]+$/);
    await page.getByTestId("basics-next").click();
    await confirmBtn("gen-tbm");
    await page.getByTestId("tbm-proposal").getByText("걸고 올라가고").waitFor();
    await page.getByTestId("apply-tbm").click();
    await page.waitForFunction(() => document.querySelector('[data-testid="tbm-keyMessage"]')?.value === "걸고 올라가고, 걸고 일한다");
    await page.getByTestId("compose-tbm").click();
    await page.getByTestId("editor-canvas").locator("canvas").first().waitFor();
    await page.getByTestId("layer-list").getByText(/서명|확인/).first().waitFor();
    await page.screenshot({ path: `${SHOTS}/s5-02-tbm.png` });
    await page.getByTestId("step-export").click();
    await vis("review-check").check();
    const pdf = (await dl("export-pdf")).buf;
    const size = pdfPageSize(pdf);
    assert(size && Math.abs(size[0] - 595.28) < 2 && Math.abs(size[1] - 841.89) < 2 && pdfPages(pdf) === 1, `A4 1쪽 아님: ${size} ${pdfPages(pdf)}`);
    const xml = await zipText((await dl("export-docx-tbm")).buf, "word/document.xml");
    assert(xml.includes("참여자") && xml.includes("걸고 올라가고"), "TBM DOCX 내용 이상");
  });

  await step("퀴즈 AI 출제: 제안 → 적용 → 문제지 → DOCX(정답 분리)", async () => {
    await page.goto(`${BASE}/quiz?new=1`);
    await page.locator("#quiz-title").fill("추락 예방 퀴즈");
    await page.locator("#quiz-topic").fill("고소작업 추락 예방");
    await page.getByTestId("create-content").click();
    await page.waitForURL(/\/quiz\/[A-Za-z0-9]+$/);
    await page.getByTestId("basics-next").click();
    await confirmBtn("gen-quiz");
    await page.getByTestId("quiz-proposal").getByText("안전대 체결 위치").waitFor();
    await page.getByTestId("apply-quiz").click();
    await page.getByTestId("compose-quiz").click();
    await vis("review-check").check();
    const xml = await zipText((await dl("export-docx-quiz")).buf, "word/document.xml");
    assert(xml.includes("안전대 체결 위치") && xml.includes("정답"), "퀴즈 DOCX 내용 이상");
  });

  await step("전자책: 책 정보 → 표지 → 챕터(교육자료·재해사례·새 글) → AI 머리말 → 출처", async () => {
    await page.goto(`${BASE}/ebook?new=1`);
    await page.locator("#eb-title").fill("2026 지게차 안전 모음집");
    await page.locator("#eb-author").fill("안전보건팀");
    await page.locator("#eb-pub").fill("테스트물류(주)");
    await page.getByTestId("create-content").click();
    await page.waitForURL(/\/ebook\/[A-Za-z0-9]+$/);
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await page.getByTestId("basics-next").click();
    await page.getByTestId("compose-cover").click();
    await page.getByTestId("editor-canvas").locator("canvas").first().waitFor();
    await page.getByTestId("cover-next").click();
    await page.getByTestId("add-chapter").click();
    await page.getByTestId("chapter-title").fill("지게차 교육");
    const picker = page.getByTestId("source-picker");
    await picker.getByLabel("불러올 종류").selectOption("education");
    await picker.getByTestId("source-select").locator("option", { hasText: "지게차 안전작업" }).waitFor({ state: "attached" });
    await picker.getByTestId("source-select").selectOption({ label: (await picker.getByTestId("source-select").locator("option", { hasText: "지게차 안전작업" }).innerText()).trim() });
    await picker.getByTestId("add-source").click();
    await picker.getByLabel("불러올 종류").selectOption("accidentCase");
    await picker.getByTestId("source-select").locator("option", { hasText: "물류창고 지게차 후진 충돌" }).waitFor({ state: "attached" });
    await picker.getByTestId("source-select").selectOption({ label: (await picker.getByTestId("source-select").locator("option", { hasText: "물류창고 지게차 후진 충돌" }).innerText()).trim() });
    await picker.getByTestId("add-source").click();
    await page.getByTestId("add-text-page").click();
    await page.getByTestId("item-text").last().fill("현장에서 가장 많이 묻는 질문을 정리했습니다.\n\n후진할 때는 반드시 유도자를 둡니다.");
    assert((await page.getByTestId("ebook-item").count()) === 3, "항목 수 이상");
    await page.getByTestId("add-ref").click();
    await page.getByTestId("ref-text").fill("산업안전보건기준에 관한 규칙 제172조");
    await confirmBtn("gen-preface");
    await page.getByTestId("preface-proposal").getByText("한데 모은 것입니다").waitFor();
    await page.getByTestId("apply-preface").click();
    await page.waitForFunction(() => document.querySelector('[data-testid="ebook-preface"]')?.value.includes("한데 모은"));
    await page.getByTestId("chapters-next").click();
  });

  let ebookPages = 0;
  await step("전자책 미리보기: 자동 목차·쪽 번호, 이미지 중심(슬라이드를 그림으로 수록)", async () => {
    await page.getByTestId("build-preview").click();
    await page.getByTestId("ebook-thumbs").locator("img").first().waitFor({ timeout: 120000 });
    const t = await page.getByTestId("ebook-page-count").innerText();
    ebookPages = Number(/총 (\d+)쪽/.exec(t)?.[1] ?? 0);
    assert(ebookPages >= 8, `쪽 수가 너무 적음: ${t}`);
    assert(/목차 3항목/.test(t), `목차 항목 이상: ${t}`);
    assert((await page.getByTestId("ebook-missing").count()) === 0, "불러오기 실패 항목 있음");
    await page.screenshot({ path: `${SHOTS}/s5-03-ebook.png` });
  });

  await step("전자책 PDF(A5·쪽 수 일치)·EPUB(구조·목차·출처)", async () => {
    assert(await page.getByTestId("export-ebook-pdf").isDisabled(), "검토 전 저장 허용");
    await vis("review-check").check();
    const pdf = (await dl("export-ebook-pdf")).buf;
    const size = pdfPageSize(pdf);
    assert(size && Math.abs(size[0] - 419.53) < 2 && Math.abs(size[1] - 595.28) < 2, `A5 아님: ${size}`);
    assert(pdfPages(pdf) === ebookPages, `PDF ${pdfPages(pdf)}쪽 ≠ 미리보기 ${ebookPages}쪽`);
    const epub = (await dl("export-ebook-epub")).buf;
    assert(epub.subarray(30, 38).toString() === "mimetype", "EPUB 첫 항목이 mimetype 아님");
    const z = await JSZip.loadAsync(epub);
    const files = Object.keys(z.files);
    const nav = await z.file(files.find((f) => f.endsWith("nav.xhtml"))).async("string");
    assert(nav.includes("지게차 교육") && nav.includes("머리말") && nav.includes("판권"), "EPUB 목차 이상");
    assert(files.filter((f) => /images\/\d+\.jpg$/.test(f)).length >= 11, "EPUB 그림 수 부족");
    const refs = await z.file(files.find((f) => f.endsWith("references.xhtml"))).async("string");
    assert(refs.includes("안전보건공단") && refs.includes("제172조"), "출처 페이지 이상");
  });

  await step("원소스에서 교육자료·TBM·퀴즈·전자책 만들기 진입(주제 자동 입력)", async () => {
    await page.goto(`${BASE}/osmu`);
    await page.getByTestId("new-topic").click();
    await page.locator("#tp-title").fill("고소작업 추락 예방");
    await page.locator("#tp-topic").fill("안전대 체결");
    await page.getByTestId("create-topic").click();
    await page.waitForURL(/\/osmu\/[A-Za-z0-9]+$/);
    await page.getByTestId("osmu-education").click();
    await page.waitForURL(/\/education\?/);
    await page.waitForFunction(() => document.querySelector("#edu-title")?.value === "고소작업 추락 예방");
    await page.goBack();
    await page.getByTestId("osmu-tbm").click();
    await page.waitForFunction(() => document.querySelector("#tbm-title")?.value === "고소작업 추락 예방 TBM");
  });

  await step("개인정보가 포함된 수정 지시는 서버에서 422", async () => {
    const r = await api(page, `/api/contents/${eduId}/generate`, { method: "POST", body: JSON.stringify({ mode: "revise", instruction: "담당자 연락처 010-5555-6666 추가", current: { x: 1 }, confirm: true, force: true }) });
    assert(r.status === 422 || r.status === 400, `예상 422, 실제 ${r.status} ${r.raw}`);
    const r2 = await api(page, `/api/contents/${eduId}/generate`, { method: "POST", body: JSON.stringify({ mode: "create", instruction: "", confirm: true, force: true, current: null }) });
    assert(r2.status === 200, `정상 생성 실패 ${r2.status}`);
  });

  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "ko-KR" });
  const viewer = await ctx2.newPage();
  viewer.setDefaultTimeout(30000);
  viewer.on("pageerror", (e) => consoleErrors.push(String(e)));
  shotPage = viewer;
  await step("열람자: 교육자료 읽기 전용, AI 생성 API 403", async () => {
    await signUp(viewer, "viewer5@test.local", "열람자5");
    const r = await api(viewer, `/api/contents/${eduId}/generate`, { method: "POST", body: JSON.stringify({ mode: "create", confirm: true, force: true }) });
    assert(r.status === 403, `열람자 AI 생성 허용: ${r.status}`);
    await viewer.goto(`${BASE}/education/${eduId}`);
    await viewer.getByText("읽기 전용").waitFor();
    await viewer.getByTestId("step-material").click();
    assert((await viewer.getByTestId("gen-material").count()) === 0, "열람자에게 AI 버튼 노출");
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

console.log(`\n5단계 결과: ${passed} 통과, ${failures.length} 실패`);
if (failures.length) {
  console.log("실패 항목:", failures.join(", "));
  console.log("\n--- 서버 로그(마지막 80줄) ---\n" + serverLog.split("\n").slice(-80).join("\n"));
  process.exit(1);
}
process.exit(0);
