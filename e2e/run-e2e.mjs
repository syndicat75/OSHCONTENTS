/**
 * E2E 테스트 실행기: Firebase 에뮬레이터(auth·firestore·storage)를 띄운 뒤 시나리오를 실행한다.
 * 실행: npm run test:e2e            (1~6단계)
 *       E2E_ONLY=stage2 npm run test:e2e
 * Java 21+ 필요, 최초 실행 시 에뮬레이터 다운로드. 2단계는 OpenAI 모의 서버(e2e/mock-openai.mjs)를 사용하므로 과금되지 않는다.
 */
import { spawnSync } from "node:child_process";

const only = process.env.E2E_ONLY;
const stages = only ? [only] : ["stage1", "stage2", "stage3", "stage4", "stage5", "stage6"];
const cmd = stages.map((s) => `node e2e/${s}.e2e.mjs`).join(" && ");
const r = spawnSync("npx", ["firebase", "emulators:exec", "--project", "demo-scs", "--only", "auth,firestore,storage", cmd], { stdio: "inherit", shell: false });
process.exit(r.status ?? 1);
