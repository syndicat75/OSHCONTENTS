/**
 * SAFETY CONTENT STUDIO 로컬 실행기 (개인 PC 설치판)
 *
 * - 로컬 저장소(Firebase 에뮬레이터: 인증·DB·파일)를 이 PC에서만 실행하고, 앱 서버를 127.0.0.1에만 연다.
 * - 데이터는 사용자 폴더에 저장한다(Windows: %LOCALAPPDATA%\SafetyContentStudio\data).
 *   주기적 자동 저장(기본 5분) + 종료 시 저장, 직전 저장본 1개(prev)를 보관한다.
 * - 예약 작업(일정 알림·비용 경고 등)은 앱이 켜져 있는 동안 1시간마다 실행한다.
 * - 외부로 나가는 통신: 사용자가 설정한 AI 서비스(OPENAI_BASE_URL) 호출, 선택 기능(법령 API 등)뿐이다.
 *
 * 사용법:  node launcher.mjs            앱 시작(이미 실행 중이면 브라우저만 연다)
 *          node launcher.mjs --stop     실행 중인 앱을 저장 후 종료
 *          node launcher.mjs --open-data   데이터 폴더 열기
 *          node launcher.mjs --config      설정 파일 열기
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const IS_WIN = process.platform === "win32";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.SCS_ROOT || path.resolve(HERE, "..");
const HOME =
  process.env.SCS_HOME ||
  (IS_WIN && process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, "SafetyContentStudio")
    : path.join(os.homedir(), ".safety-content-studio"));

const P = {
  node: process.env.SCS_NODE || process.execPath,
  javaHome: process.env.SCS_JAVA_HOME || path.join(ROOT, "runtime", "jre"),
  app: path.join(ROOT, "app"),
  emu: path.join(ROOT, "emulators"),
  firebaseCli: path.join(ROOT, "emulators", "node_modules", "firebase-tools", "lib", "bin", "firebase.js"),
  template: path.join(HERE, "config.template.env"),
  config: path.join(HOME, "config.env"),
  secrets: path.join(HOME, "secrets.json"),
  data: path.join(HOME, "data"),
  current: path.join(HOME, "data", "current"),
  prev: path.join(HOME, "data", "prev"),
  tmp: path.join(HOME, "data", "saving"),
  logs: path.join(HOME, "logs"),
  fbConfig: path.join(HOME, "firebase-cli"),
};

// 빌드 시 앱에 고정된 값(에뮬레이터 포트·프로젝트 ID)
const BUILD = readJson(path.join(P.app, "local-build.json"), {
  projectId: "demo-scs-local",
  ports: { auth: 19099, firestore: 18080, storage: 19199, hub: 14400, logging: 14500 },
});
const PROJECT = BUILD.projectId;
const PORTS = BUILD.ports;
const CONTROL_PORT = 39391;

function log(msg) {
  const line = `[${new Date().toLocaleTimeString("ko-KR", { hour12: false })}] ${msg}`;
  console.log(line);
  try {
    fs.appendFileSync(path.join(P.logs, "launcher.log"), line + os.EOL);
  } catch {}
}

function fail(msg, hint) {
  console.error("\n[오류] " + msg);
  if (hint) console.error("해결 방법: " + hint);
  console.error(`자세한 기록: ${P.logs}`);
  if (IS_WIN && !process.env.SCS_NO_PAUSE) spawnSync("cmd", ["/c", "pause"], { stdio: "inherit" });
  process.exit(1);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

/** KEY=VALUE 형식 설정 파일 읽기(# 주석, 앞뒤 따옴표 허용) */
function parseEnvFile(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const i = line.indexOf("=");
    if (i < 1) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    out[key] = val;
  }
  return out;
}

function ensureDirs() {
  for (const d of [HOME, P.data, P.logs, path.join(P.fbConfig, "configstore")]) fs.mkdirSync(d, { recursive: true });
  if (!fs.existsSync(P.config) && fs.existsSync(P.template)) fs.copyFileSync(P.template, P.config);
  // Firebase CLI 사용 통계 전송 끄기
  const store = path.join(P.fbConfig, "configstore", "firebase-tools.json");
  if (!fs.existsSync(store)) fs.writeFileSync(store, JSON.stringify({ usage: false }));
  let secrets = readJson(P.secrets, null);
  if (!secrets?.cronSecret || !secrets?.controlToken) {
    secrets = { cronSecret: randomBytes(24).toString("hex"), controlToken: randomBytes(24).toString("hex") };
    fs.writeFileSync(P.secrets, JSON.stringify(secrets));
  }
  return secrets;
}

function openPath(target) {
  if (process.env.SCS_NO_BROWSER) return;
  if (IS_WIN) spawn("cmd", ["/c", "start", '""', target], { detached: true, stdio: "ignore", windowsVerbatimArguments: true }).unref();
  else spawn(process.platform === "darwin" ? "open" : "xdg-open", [target], { detached: true, stdio: "ignore" }).unref();
}

function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.once("listening", () => s.close(() => resolve(true)));
    s.listen(port, "127.0.0.1");
  });
}

function httpGet(url, timeoutMs = 3000, headers = {}) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs, headers }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", () => resolve({ status: 0, body: "" }));
    req.on("timeout", () => {
      req.destroy();
      resolve({ status: 0, body: "" });
    });
  });
}

function httpPost(url, headers = {}) {
  return new Promise((resolve) => {
    const req = http.request(url, { method: "POST", headers, timeout: 120000 }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode ?? 0));
    });
    req.on("error", () => resolve(0));
    req.end();
  });
}

async function waitFor(label, fn, timeoutMs) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 700));
  }
  return false;
}

/** 에뮬레이터용 firebase.json(포트 고정) 생성 */
function writeEmulatorConfig() {
  const cfg = {
    firestore: { rules: "firestore.rules", indexes: "firestore.indexes.json" },
    storage: { rules: "storage.rules" },
    emulators: {
      auth: { port: PORTS.auth, host: "127.0.0.1" },
      firestore: { port: PORTS.firestore, host: "127.0.0.1", websocketPort: PORTS.firestore + 1 },
      storage: { port: PORTS.storage, host: "127.0.0.1" },
      hub: { port: PORTS.hub, host: "127.0.0.1" },
      logging: { port: PORTS.logging, host: "127.0.0.1" },
      ui: { enabled: false },
      singleProjectMode: true,
    },
  };
  fs.writeFileSync(path.join(P.emu, "firebase.json"), JSON.stringify(cfg, null, 2));
}

function emulatorEnv() {
  const javaBin = path.join(P.javaHome, "bin");
  const env = {
    ...process.env,
    FIREBASE_EMULATORS_PATH: path.join(P.emu, "cache"),
    XDG_CONFIG_HOME: P.fbConfig,
    NO_UPDATE_NOTIFIER: "1",
    FIREBASE_CLI_DISABLE_UPDATE_CHECK: "true",
    CI: "true",
  };
  if (fs.existsSync(javaBin)) {
    env.JAVA_HOME = P.javaHome;
    const key = Object.keys(env).find((k) => k.toLowerCase() === "path") || "PATH";
    env[key] = javaBin + path.delimiter + (env[key] || "");
  }
  return env;
}

const children = [];
function startChild(name, args, opts) {
  const out = fs.openSync(path.join(P.logs, `${name}.log`), "a");
  const child = spawn(P.node, args, { ...opts, stdio: ["ignore", out, out], detached: !IS_WIN, windowsHide: true });
  child.on("exit", (code) => {
    if (!shuttingDown) {
      log(`${name} 프로세스가 종료되었습니다(코드 ${code}). 앱을 종료합니다.`);
      void shutdown(1);
    }
  });
  children.push(child);
  return child;
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  try {
    if (IS_WIN) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-child.pid, "SIGTERM");
  } catch {}
}

let saving = null;
/** 현재 데이터를 임시 폴더로 내보낸 뒤 교체(저장 중 오류가 나도 이전 저장본은 보존) */
function saveData(reason) {
  if (saving) return saving;
  saving = (async () => {
    fs.rmSync(P.tmp, { recursive: true, force: true });
    const r = spawnSync(P.node, [P.firebaseCli, "emulators:export", P.tmp, "--force", "--project", PROJECT], {
      cwd: P.emu,
      env: emulatorEnv(),
      encoding: "utf8",
      timeout: 180000,
      windowsHide: true,
    });
    if (r.status !== 0 || !fs.existsSync(path.join(P.tmp, "firebase-export-metadata.json"))) {
      log(`데이터 저장 실패(${reason}). 이전 저장본은 그대로 남아 있습니다.`);
      fs.appendFileSync(path.join(P.logs, "save-errors.log"), `${new Date().toISOString()} ${r.stderr || r.stdout || r.error}\n`);
      return false;
    }
    fs.rmSync(P.prev, { recursive: true, force: true });
    if (fs.existsSync(P.current)) fs.renameSync(P.current, P.prev);
    fs.renameSync(P.tmp, P.current);
    log(`데이터 저장 완료(${reason})`);
    return true;
  })().finally(() => {
    saving = null;
  });
  return saving;
}

let shuttingDown = false;
let controlServer = null;
async function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  log("종료 중: 데이터를 저장합니다. 창을 닫지 말고 잠시 기다려 주세요…");
  if (emulatorsReady) await saveData("종료").catch(() => false);
  for (const c of children.reverse()) killTree(c);
  controlServer?.close();
  log("종료되었습니다.");
  process.exit(code);
}

let emulatorsReady = false;

async function start() {
  const secrets = ensureDirs();

  // 이미 실행 중이면 브라우저만 연다
  const ping = await httpGet(`http://127.0.0.1:${CONTROL_PORT}/ping`, 1500);
  if (ping.status === 200 && ping.body.startsWith("scs:")) {
    const appPort = ping.body.split(":")[1];
    console.log("이미 실행 중입니다. 브라우저를 엽니다.");
    openPath(`http://127.0.0.1:${appPort}`);
    return;
  }

  const cfg = parseEnvFile(P.config);
  const APP_PORT = Number(cfg.APP_PORT || 3939);

  console.log("==============================================");
  console.log(" SAFETY CONTENT STUDIO (로컬 전용)");
  console.log("==============================================");
  console.log(` 데이터 폴더: ${P.data}`);
  console.log(` 설정 파일  : ${P.config}`);
  console.log(" 이 창을 닫으면 앱이 종료됩니다(종료 전 자동 저장).");
  console.log("----------------------------------------------");

  for (const f of [P.firebaseCli, path.join(P.app, "server.js")]) {
    if (!fs.existsSync(f)) fail(`설치 파일이 손상되었습니다: ${f}`, "프로그램을 다시 설치하세요.");
  }
  for (const [name, port] of [["앱", APP_PORT], ["인증 저장소", PORTS.auth], ["DB 저장소", PORTS.firestore], ["파일 저장소", PORTS.storage], ["저장소 관리", PORTS.hub], ["관리 채널", CONTROL_PORT]]) {
    if (!(await portFree(port))) {
      fail(`${name} 포트 ${port}를 다른 프로그램이 사용 중입니다.`, name === "앱" ? `설정 파일의 APP_PORT를 다른 번호(예: 3940)로 바꾸세요.` : "이 프로그램이 이미 켜져 있지 않은지 확인하고, PC를 다시 시작한 뒤 실행하세요.");
    }
  }

  // 관리 채널: 종료 요청(--stop), 실행 여부 확인
  controlServer = http.createServer((req, res) => {
    if (req.url === "/ping") return res.end(`scs:${APP_PORT}`);
    if (req.method === "POST" && req.url === "/stop" && req.headers.authorization === `Bearer ${secrets.controlToken}`) {
      res.end("ok");
      void shutdown(0);
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  controlServer.listen(CONTROL_PORT, "127.0.0.1");

  // 1) 로컬 저장소 시작
  writeEmulatorConfig();
  const importArgs = fs.existsSync(path.join(P.current, "firebase-export-metadata.json")) ? ["--import", P.current] : [];
  log(importArgs.length ? "저장된 데이터를 불러오는 중…" : "처음 실행: 새 데이터 저장소를 만듭니다.");
  startChild("emulators", [P.firebaseCli, "emulators:start", "--project", PROJECT, "--only", "auth,firestore,storage", ...importArgs], {
    cwd: P.emu,
    env: emulatorEnv(),
  });
  emulatorsReady = await waitFor(
    "저장소",
    async () =>
      (await httpGet(`http://127.0.0.1:${PORTS.firestore}/`)).status === 200 &&
      (await httpGet(`http://127.0.0.1:${PORTS.auth}/`)).status > 0 &&
      (await httpGet(`http://127.0.0.1:${PORTS.storage}/`)).status > 0,
    180000,
  );
  if (!emulatorsReady) {
    await shutdown(1);
    return;
  }
  log("로컬 저장소 준비 완료");

  // 2) 앱 서버 시작(이 PC에서만 접속 가능: 127.0.0.1)
  const appEnv = {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(APP_PORT),
    HOSTNAME: "127.0.0.1",
    NEXT_TELEMETRY_DISABLED: "1",
    LOCAL_MODE: "1",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: PROJECT,
    FIREBASE_ADMIN_PROJECT_ID: PROJECT,
    FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${PORTS.auth}`,
    FIRESTORE_EMULATOR_HOST: `127.0.0.1:${PORTS.firestore}`,
    FIREBASE_STORAGE_EMULATOR_HOST: `127.0.0.1:${PORTS.storage}`,
    CRON_SECRET: secrets.cronSecret,
    // 앱 화면 [환경설정 → AI 모델 → AI 서비스 연결]이 저장할 설정 파일 위치
    SCS_CONFIG_FILE: P.config,
  };
  // 사용자 설정(AI 서비스 주소·키·모델 등). 앱 내부 연결값은 덮어쓰지 못하게 한다.
  const PROTECTED = new Set(Object.keys(appEnv).filter((k) => k !== "NODE_ENV"));
  for (const [k, v] of Object.entries(cfg)) if (!PROTECTED.has(k) && k !== "APP_PORT" && v !== "") appEnv[k] = v;

  startChild("app", [path.join(P.app, "server.js")], { cwd: P.app, env: appEnv });
  const appUp = await waitFor("앱", async () => (await httpGet(`http://127.0.0.1:${APP_PORT}/api/health`)).status === 200, 120000);
  if (!appUp) {
    log("앱 서버가 시작되지 않았습니다.");
    await shutdown(1);
    return;
  }
  const url = `http://127.0.0.1:${APP_PORT}`;
  log(`준비 완료: ${url}  (브라우저가 열리지 않으면 이 주소를 직접 여세요)`);
  if (!cfg.OPENAI_API_KEY) log("안내: AI 기능을 쓰려면 앱의 [환경설정 → AI 모델 → AI 서비스 연결]에서 주소와 API 키를 입력하세요.");
  openPath(url);

  // 3) 자동 저장·예약 작업
  const autosaveMin = Math.max(1, Number(cfg.AUTOSAVE_MINUTES || 5));
  setInterval(() => void saveData("자동"), autosaveMin * 60000).unref();
  const tick = async () => {
    const r = await httpGet(`${url}/api/cron/tick`, 120000, { authorization: `Bearer ${secrets.cronSecret}` });
    if (r.status !== 200) log(`예약 작업 실행 실패(HTTP ${r.status})`);
  };
  setTimeout(() => void tick(), 60000).unref();
  setInterval(() => void tick(), 60 * 60000).unref();
}

async function stopRunning() {
  const secrets = readJson(P.secrets, null);
  const ping = await httpGet(`http://127.0.0.1:${CONTROL_PORT}/ping`, 1500);
  if (ping.status !== 200 || !secrets) {
    console.log("실행 중인 앱이 없습니다.");
    return;
  }
  console.log("앱을 저장 후 종료합니다…");
  await httpPost(`http://127.0.0.1:${CONTROL_PORT}/stop`, { authorization: `Bearer ${secrets.controlToken}` });
  await waitFor("종료", async () => (await httpGet(`http://127.0.0.1:${CONTROL_PORT}/ping`, 1000)).status !== 200, 120000);
  console.log("종료되었습니다.");
}

const arg = process.argv[2];
if (arg === "--stop") await stopRunning();
else if (arg === "--open-data") {
  ensureDirs();
  openPath(P.data);
} else if (arg === "--config") {
  ensureDirs();
  if (IS_WIN) spawn("notepad", [P.config], { detached: true, stdio: "ignore" }).unref();
  else openPath(P.config);
} else {
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) process.on(sig, () => void shutdown(0));
  await start();
}
