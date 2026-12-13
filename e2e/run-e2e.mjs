/**
 * E2E 테스트 실행기: Firebase 에뮬레이터(auth·firestore·storage)를 띄운 뒤 stage1.e2e.mjs를 실행한다.
 * 실행: npm run test:e2e   (Java 21+ 필요, 최초 실행 시 에뮬레이터 다운로드)
 */
import { spawnSync } from "node:child_process";

const r = spawnSync(
  "npx",
  ["firebase", "emulators:exec", "--project", "demo-scs", "--only", "auth,firestore,storage", "node e2e/stage1.e2e.mjs"],
  { stdio: "inherit", shell: false },
);
process.exit(r.status ?? 1);
