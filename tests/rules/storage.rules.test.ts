/**
 * Storage Security Rules 테스트 — Firebase 에뮬레이터(firestore, storage) 필요
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, setDoc } from "firebase/firestore";
import { ref, uploadBytes, getBytes } from "firebase/storage";

let env: RulesTestEnvironment;
const ORG = "org-a";
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-scs-rules",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
    storage: { rules: readFileSync("storage.rules", "utf8"), host: "127.0.0.1", port: 9199 },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const a = ctx.firestore();
    await setDoc(doc(a, "users", "admin"), { role: "superAdmin", orgId: ORG });
    await setDoc(doc(a, "users", "manager"), { role: "contentManager", orgId: ORG });
    await setDoc(doc(a, "users", "creator"), { role: "creator", orgId: ORG });
    await setDoc(doc(a, "users", "viewer"), { role: "viewer", orgId: ORG });
    await setDoc(doc(a, "users", "outsider"), { role: "superAdmin", orgId: "org-b" });
    await setDoc(doc(a, "users", "creator2"), { role: "creator", orgId: ORG });
    await setDoc(doc(a, "projects", "p1"), { orgId: ORG, ownerId: "creator" });
  });
});

afterAll(async () => {
  await env?.cleanup();
});

const st = (uid: string | null) => (uid ? env.authenticatedContext(uid).storage() : env.unauthenticatedContext().storage());

describe("Storage", () => {
  it("브랜드 로고: 관리자만 이미지 업로드", async () => {
    await assertSucceeds(uploadBytes(ref(st("manager"), `orgs/${ORG}/brands/b1/logo.png`), png, { contentType: "image/png" }));
    await assertFails(uploadBytes(ref(st("creator"), `orgs/${ORG}/brands/b1/logo2.png`), png, { contentType: "image/png" }));
    await assertFails(uploadBytes(ref(st("manager"), `orgs/${ORG}/brands/b1/evil.html`), png, { contentType: "text/html" }));
    await assertFails(uploadBytes(ref(st("outsider"), `orgs/${ORG}/brands/b1/x.png`), png, { contentType: "image/png" }));
  });
  it("조직 구성원만 읽기", async () => {
    await assertSucceeds(getBytes(ref(st("viewer"), `orgs/${ORG}/brands/b1/logo.png`)));
    await assertFails(getBytes(ref(st("outsider"), `orgs/${ORG}/brands/b1/logo.png`)));
    await assertFails(getBytes(ref(st(null), `orgs/${ORG}/brands/b1/logo.png`)));
  });
  it("서비스 로고: 최고관리자만", async () => {
    await assertSucceeds(uploadBytes(ref(st("admin"), `orgs/${ORG}/settings/logo.png`), png, { contentType: "image/png" }));
    await assertFails(uploadBytes(ref(st("manager"), `orgs/${ORG}/settings/logo.png`), png, { contentType: "image/png" }));
  });
  it("프로젝트 자료: 제작자 이상, 문서·이미지만, 크기 제한", async () => {
    await assertSucceeds(uploadBytes(ref(st("creator"), `orgs/${ORG}/projects/p1/ref.pdf`), png, { contentType: "application/pdf" }));
    await assertFails(uploadBytes(ref(st("viewer"), `orgs/${ORG}/projects/p1/ref.pdf`), png, { contentType: "application/pdf" }));
    // 다른 제작자의 프로젝트 경로·존재하지 않는 프로젝트에는 업로드 불가, 관리자는 가능
    await assertFails(uploadBytes(ref(st("creator2"), `orgs/${ORG}/projects/p1/x.png`), png, { contentType: "image/png" }));
    await assertFails(uploadBytes(ref(st("creator"), `orgs/${ORG}/projects/nope/x.png`), png, { contentType: "image/png" }));
    await assertSucceeds(uploadBytes(ref(st("manager"), `orgs/${ORG}/projects/p1/webtoon/e1/x.png`), png, { contentType: "image/png" }));
    await assertFails(uploadBytes(ref(st("creator"), `orgs/${ORG}/projects/p1/run.sh`), png, { contentType: "application/x-sh" }));
    const big = new Uint8Array(31 * 1024 * 1024);
    await assertFails(uploadBytes(ref(st("creator"), `orgs/${ORG}/projects/p1/big.pdf`), big, { contentType: "application/pdf" }));
  });
  it("정의되지 않은 경로 차단", async () => {
    await assertFails(uploadBytes(ref(st("admin"), `public/x.png`), png, { contentType: "image/png" }));
  });
});

describe("Storage 4단계", () => {
  it("안전보건 자료 첨부: 제작자 이상 문서·이미지, 실행 파일 차단", async () => {
    await assertSucceeds(uploadBytes(ref(st("creator"), `orgs/${ORG}/knowledge/accidentCases/c1/1/report.pdf`), png, { contentType: "application/pdf" }));
    await assertFails(uploadBytes(ref(st("viewer"), `orgs/${ORG}/knowledge/accidentCases/c1/1/report.pdf`), png, { contentType: "application/pdf" }));
    await assertFails(uploadBytes(ref(st("creator"), `orgs/${ORG}/knowledge/accidentCases/c1/1/x.html`), png, { contentType: "text/html" }));
    await assertFails(uploadBytes(ref(st("outsider"), `orgs/${ORG}/knowledge/x/1/a.png`), png, { contentType: "image/png" }));
  });
});
