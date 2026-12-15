/**
 * 로컬 설치판 빌드: 앱(standalone) + 로컬 저장소(Firebase 에뮬레이터) + Node·Java 런타임 + 실행기를 묶고
 * Windows 설치 마법사(Setup.exe)를 만든다.
 *
 *   npm run build:local                      Windows용 Setup.exe (dist/local/)
 *   node scripts/build-local.mjs --target=linux --no-installer   (개발 PC에서 실행 검증용 폴더만)
 *
 * 필요: Node 22+, makensis(NSIS 3), unzip, 인터넷(nodejs.org, github.com 릴리스, npm 레지스트리)
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")).map(([k, v]) => [k, v ?? true]));
const TARGET = args.target || "win32";
const ROOT = process.cwd();
const PKG = JSON.parse(fs.readFileSync("package.json", "utf8"));
const OUT = path.join(ROOT, "dist", "local");
const STAGE = path.join(OUT, `stage-${TARGET}`);
const CACHE = path.join(OUT, "downloads");

// 고정 버전(재현 가능한 빌드)
const NODE_VERSION = "v24.24.0";
const JRE = { tag: "jdk-21.0.13+9", file: "OpenJDK21U-jre_x64_windows_hotspot_21.0.13_9.zip" };
const PROJECT_ID = "demo-scs-local";
const PORTS = { auth: 19099, firestore: 18080, storage: 19199, hub: 14400, logging: 14500 };
const APP_NAME = "Safety Content Studio";

const run = (cmd, argv, opts = {}) => execFileSync(cmd, argv, { stdio: "inherit", ...opts });
const step = (m) => console.log(`\n▶ ${m}`);

function copyDir(src, dst) {
  fs.cpSync(src, dst, { recursive: true, dereference: true });
}

function download(url, file) {
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return file;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  console.log(`  다운로드: ${url}`);
  run("curl", ["-fL", "--retry", "4", "-o", file + ".part", url]);
  fs.renameSync(file + ".part", file);
  return file;
}

// 1) 앱 빌드(로컬 모드 값은 빌드 시 고정)
step("앱 빌드(로컬 전용 모드)");
fs.rmSync(path.join(ROOT, ".next"), { recursive: true, force: true });
run("npx", ["next", "build"], {
  env: {
    ...process.env,
    LOCAL_BUILD: "1",
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_LOCAL_MODE: "true",
    NEXT_PUBLIC_USE_FIREBASE_EMULATOR: "true",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: PROJECT_ID,
    NEXT_PUBLIC_FIREBASE_EMULATOR_HOST: "127.0.0.1",
    NEXT_PUBLIC_FIREBASE_EMULATOR_AUTH_PORT: String(PORTS.auth),
    NEXT_PUBLIC_FIREBASE_EMULATOR_FIRESTORE_PORT: String(PORTS.firestore),
    NEXT_PUBLIC_FIREBASE_EMULATOR_STORAGE_PORT: String(PORTS.storage),
    // 클라우드 설정이 섞여 들어가지 않도록 비움
    NEXT_PUBLIC_FIREBASE_API_KEY: "",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "",
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "",
    NEXT_PUBLIC_FIREBASE_APP_ID: "",
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "",
  },
});

step("설치 폴더 구성");
fs.rmSync(STAGE, { recursive: true, force: true });
const app = path.join(STAGE, "app");
copyDir(path.join(ROOT, ".next", "standalone"), app);
copyDir(path.join(ROOT, ".next", "static"), path.join(app, ".next", "static"));
if (fs.existsSync(path.join(ROOT, "public"))) copyDir(path.join(ROOT, "public"), path.join(app, "public"));
// 빌드 환경의 비밀값 파일이 섞이지 않게 제거
for (const f of fs.readdirSync(app)) if (f.startsWith(".env")) fs.rmSync(path.join(app, f), { force: true });
// 서버 번들이 쓰는 외부 패키지(.next/node_modules/<이름>-<해시>)는 빌드 PC의 절대 경로 링크로 만들어진다.
// 다른 PC에서는 그 경로가 없으므로 앱 폴더 안의 실제 폴더 복사본으로 바꾼다.
{
  const ext = path.join(app, ".next", "node_modules");
  const standalone = path.join(ROOT, ".next", "standalone");
  if (fs.existsSync(ext)) {
    for (const name of fs.readdirSync(ext)) {
      const link = path.join(ext, name);
      if (!fs.lstatSync(link).isSymbolicLink()) continue;
      const rel = path.relative(standalone, path.resolve(ext, fs.readlinkSync(link)));
      const local = path.join(app, rel);
      if (rel.startsWith("..") || !fs.existsSync(local)) throw new Error(`외부 패키지 링크를 앱 폴더에서 찾을 수 없습니다: ${name} → ${rel}`);
      fs.rmSync(link);
      fs.cpSync(local, link, { recursive: true, dereference: true });
    }
  }
}
// 이미지 처리(sharp: 웹툰·캐릭터·콘텐츠 이미지 저장·합성)는 플랫폼별 네이티브 파일이 필요하다.
// Windows 설치판은 빌드 PC(Linux)용 파일을 지우고 Windows용 파일을 넣는다.
if (TARGET === "win32") {
  const imgDir = path.join(app, "node_modules", "@img");
  if (fs.existsSync(imgDir)) for (const d of fs.readdirSync(imgDir)) if (/^sharp-(libvips-)?(linux|linuxmusl|darwin|wasm32)/.test(d)) fs.rmSync(path.join(imgDir, d), { recursive: true, force: true });
  const sharpVer = JSON.parse(fs.readFileSync(path.join(app, "node_modules", "sharp", "package.json"), "utf8")).version;
  const tmpSharp = fs.mkdtempSync(path.join(os.tmpdir(), "scs-sharp-"));
  // 빌드 PC(Linux)에서는 npm install이 플랫폼 불일치로 거부하므로 패키지 파일(tgz)을 받아 푼다
  run("npm", ["pack", "--silent", `@img/sharp-win32-x64@${sharpVer}`], { cwd: tmpSharp });
  const tgz = fs.readdirSync(tmpSharp).find((f) => f.endsWith(".tgz"));
  if (!tgz) throw new Error("Windows용 이미지 처리(sharp) 패키지를 받지 못했습니다.");
  run("tar", ["-xzf", tgz], { cwd: tmpSharp });
  const winPkg = path.join(tmpSharp, "package");
  if (!fs.existsSync(path.join(winPkg, "lib"))) throw new Error("Windows용 이미지 처리(sharp) 파일을 받지 못했습니다.");
  fs.mkdirSync(imgDir, { recursive: true });
  fs.cpSync(winPkg, path.join(imgDir, "sharp-win32-x64"), { recursive: true, dereference: true });
  fs.rmSync(tmpSharp, { recursive: true, force: true });
}
// 이미지 처리 라이브러리가 빠지면 이미지 생성·업로드가 500 오류가 나므로 확인
for (const need of ["node_modules/sharp/package.json", TARGET === "win32" ? "node_modules/@img/sharp-win32-x64/package.json" : null].filter(Boolean)) {
  if (!fs.existsSync(path.join(app, need))) throw new Error(`이미지 처리 파일이 없습니다: ${need}`);
}
// 빌드 결과에 프로젝트 파일(이전 빌드 결과물·테스트 등)이 섞였는지 점검: 섞이면 설치 파일이 수백 MB 커진다
{
  const expected = new Set([".next", "node_modules", "public", "server.js", "package.json"]);
  const extra = fs.readdirSync(app).filter((f) => !expected.has(f));
  if (extra.length) console.warn(`  주의: 앱 폴더에 예상하지 못한 항목: ${extra.join(", ")}`);
  const sizeOf = (p) => { const st = fs.lstatSync(p); return st.isDirectory() ? fs.readdirSync(p).reduce((n, f) => n + sizeOf(path.join(p, f)), 0) : st.size; };
  const mb = sizeOf(app) / 1024 / 1024;
  console.log(`  앱 크기: ${mb.toFixed(0)} MB`);
  if (mb > 300) {
    console.error(`앱 폴더가 ${mb.toFixed(0)} MB로 비정상적으로 큽니다(보통 100 MB 미만). next.config.ts의 outputFileTracingExcludes와 서버 코드의 동적 파일 경로를 확인하세요.`);
    process.exit(1);
  }
}
fs.writeFileSync(path.join(app, "local-build.json"), JSON.stringify({ projectId: PROJECT_ID, ports: PORTS, version: PKG.version, builtAt: new Date().toISOString() }, null, 2));

// 2) 로컬 저장소(Firebase 에뮬레이터 CLI·규칙·에뮬레이터 실행 파일)
step("로컬 저장소(에뮬레이터) 구성");
const emu = path.join(STAGE, "emulators");
fs.mkdirSync(emu, { recursive: true });
for (const f of ["firestore.rules", "storage.rules", "firestore.indexes.json"]) fs.copyFileSync(path.join(ROOT, f), path.join(emu, f));
const fbVersion = JSON.parse(fs.readFileSync(path.join(ROOT, "node_modules", "firebase-tools", "package.json"), "utf8")).version;
fs.writeFileSync(path.join(emu, "package.json"), JSON.stringify({ name: "scs-emulators", private: true, dependencies: { "firebase-tools": fbVersion } }, null, 2));
const npmPlatform = TARGET === "win32" ? ["--os=win32", "--cpu=x64"] : [];
run("npm", ["install", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund", ...npmPlatform], { cwd: emu });
const emuCache = path.join(os.homedir(), ".cache", "firebase", "emulators");
const jars = fs.existsSync(emuCache) ? fs.readdirSync(emuCache).filter((f) => f.endsWith(".jar")) : [];
if (!jars.some((j) => j.startsWith("cloud-firestore-emulator")) || !jars.some((j) => j.startsWith("cloud-storage-rules-runtime"))) {
  throw new Error("에뮬레이터 실행 파일(jar)이 없습니다. 먼저 `npm run test:e2e` 또는 `npx firebase setup:emulators:firestore`를 한 번 실행하세요.");
}
fs.mkdirSync(path.join(emu, "cache"), { recursive: true });
for (const j of jars) fs.copyFileSync(path.join(emuCache, j), path.join(emu, "cache", j));

// 3) 실행기
step("실행기");
const launcher = path.join(STAGE, "launcher");
fs.mkdirSync(launcher, { recursive: true });
for (const f of ["launcher.mjs", "config.template.env"]) fs.copyFileSync(path.join(ROOT, "local", f), path.join(launcher, f));

if (TARGET !== "win32") {
  console.log(`\n완료(실행 검증용 폴더): ${STAGE}\n  실행: SCS_JAVA_HOME=<JDK 경로> node ${path.join(launcher, "launcher.mjs")}`);
  process.exit(0);
}

// 4) Windows 런타임(Node·Java) 포함
step("Windows용 Node.js·Java 런타임");
const runtime = path.join(STAGE, "runtime");
const nodeZip = download(`https://nodejs.org/dist/${NODE_VERSION}/node-${NODE_VERSION}-win-x64.zip`, path.join(CACHE, `node-${NODE_VERSION}-win-x64.zip`));
const tmpNode = fs.mkdtempSync(path.join(os.tmpdir(), "scs-node-"));
run("unzip", ["-q", nodeZip, `node-${NODE_VERSION}-win-x64/node.exe`, `node-${NODE_VERSION}-win-x64/LICENSE`, "-d", tmpNode]);
fs.mkdirSync(path.join(runtime, "node"), { recursive: true });
for (const f of ["node.exe", "LICENSE"]) fs.copyFileSync(path.join(tmpNode, `node-${NODE_VERSION}-win-x64`, f), path.join(runtime, "node", f));
const jreZip = download(`https://github.com/adoptium/temurin21-binaries/releases/download/${encodeURIComponent(JRE.tag)}/${JRE.file}`, path.join(CACHE, JRE.file));
const tmpJre = fs.mkdtempSync(path.join(os.tmpdir(), "scs-jre-"));
run("unzip", ["-q", jreZip, "-d", tmpJre]);
const jreDir = fs.readdirSync(tmpJre).find((d) => d.startsWith("jdk"));
copyDir(path.join(tmpJre, jreDir), path.join(runtime, "jre"));

// 5) 시작·종료 스크립트(바로가기 대상)
fs.writeFileSync(
  path.join(STAGE, "start.cmd"),
  `@echo off\r\nchcp 65001 >nul\r\ntitle ${APP_NAME}\r\n"%~dp0runtime\\node\\node.exe" "%~dp0launcher\\launcher.mjs"\r\n`,
);
fs.writeFileSync(path.join(STAGE, "stop.cmd"), `@echo off\r\nchcp 65001 >nul\r\n"%~dp0runtime\\node\\node.exe" "%~dp0launcher\\launcher.mjs" --stop\r\ntimeout /t 3 >nul\r\n`);
fs.writeFileSync(path.join(STAGE, "open-data.cmd"), `@echo off\r\n"%~dp0runtime\\node\\node.exe" "%~dp0launcher\\launcher.mjs" --open-data\r\n`);
fs.writeFileSync(path.join(STAGE, "open-config.cmd"), `@echo off\r\n"%~dp0runtime\\node\\node.exe" "%~dp0launcher\\launcher.mjs" --config\r\n`);
fs.copyFileSync(path.join(ROOT, "local", "README-LOCAL.txt"), path.join(STAGE, "README.txt"));

if (args["no-installer"]) {
  console.log(`\n완료(설치 폴더): ${STAGE}`);
  process.exit(0);
}

// 6) 설치 마법사(NSIS)
step("설치 마법사(Setup.exe) 생성");
const outExe = path.join(OUT, `SafetyContentStudio-Setup-${PKG.version}.exe`);
run("makensis", ["-V2", "-INPUTCHARSET", "UTF8", `-DSTAGE=${STAGE}`, `-DOUTFILE=${outExe}`, `-DVERSION=${PKG.version}`, path.join(ROOT, "local", "installer.nsi")]);
console.log(`\n완료: ${outExe} (${(fs.statSync(outExe).size / 1024 / 1024).toFixed(0)} MB)`);
