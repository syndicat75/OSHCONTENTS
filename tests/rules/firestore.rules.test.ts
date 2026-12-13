/**
 * Firestore Security Rules 테스트 — Firebase 에뮬레이터 필요
 * 실행: npm run test:rules
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs, serverTimestamp, addDoc } from "firebase/firestore";

let env: RulesTestEnvironment;
const ORG = "org-a";
const OTHER = "org-b";

const users = {
  admin: { role: "superAdmin", orgId: ORG },
  manager: { role: "contentManager", orgId: ORG },
  creator: { role: "creator", orgId: ORG },
  creator2: { role: "creator", orgId: ORG },
  reviewer: { role: "reviewer", orgId: ORG },
  viewer: { role: "viewer", orgId: ORG },
  outsider: { role: "superAdmin", orgId: OTHER },
  disabled: { role: "contentManager", orgId: ORG, disabled: true },
} as const;

const project = (ownerId: string, extra: Record<string, unknown> = {}) => ({
  orgId: ORG,
  ownerId,
  ownerName: ownerId,
  name: "추락 예방 웹툰",
  title: "",
  contentType: "webtoon",
  topic: "",
  industry: "",
  accidentType: "",
  description: "",
  status: "planned",
  tags: [],
  favorite: false,
  brandId: null,
  deleted: false,
  versionCount: 0,
  updatedBy: ownerId,
  ...extra,
});

const db = (uid: keyof typeof users | null) =>
  uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore();

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-scs-rules",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const a = ctx.firestore();
    for (const [uid, u] of Object.entries(users)) {
      await setDoc(doc(a, "users", uid), { email: `${uid}@test.local`, displayName: uid, ...u });
    }
    await setDoc(doc(a, "settings", ORG), { serviceNameKo: "x" });
    await setDoc(doc(a, "projects", "p-creator"), project("creator"));
    await setDoc(doc(a, "projects", "p-other-org"), { ...project("outsider"), orgId: OTHER });
    await setDoc(doc(a, "brandProfiles", "b1"), { orgId: ORG, companyName: "A사", primaryColor: "#112233", secondaryColor: "#445566", isDefault: false });
    await setDoc(doc(a, "aiUsageLogs", "l1"), { orgId: ORG, estimatedCostUsd: 0.1 });
    await setDoc(doc(a, "auditLogs", "a1"), { orgId: ORG, action: "x" });
  });
});

describe("users", () => {
  it("본인 프로필 읽기 허용, 타인 프로필은 최고관리자만", async () => {
    await assertSucceeds(getDoc(doc(db("creator"), "users", "creator")));
    await assertFails(getDoc(doc(db("creator"), "users", "viewer")));
    await assertSucceeds(getDoc(doc(db("admin"), "users", "viewer")));
    await assertFails(getDoc(doc(db("outsider"), "users", "viewer")));
  });
  it("클라이언트가 자신의 역할을 변경할 수 없다", async () => {
    await assertFails(updateDoc(doc(db("viewer"), "users", "viewer"), { role: "superAdmin" }));
    await assertFails(updateDoc(doc(db("admin"), "users", "viewer"), { role: "creator" }));
    await assertSucceeds(updateDoc(doc(db("viewer"), "users", "viewer"), { displayName: "새이름" }));
  });
  it("클라이언트가 프로필을 직접 생성할 수 없다", async () => {
    await assertFails(setDoc(doc(env.authenticatedContext("newbie").firestore(), "users", "newbie"), { role: "superAdmin", orgId: ORG }));
  });
});

describe("settings", () => {
  it("구성원 읽기, 클라이언트 쓰기 금지(최고관리자 포함)", async () => {
    await assertSucceeds(getDoc(doc(db("viewer"), "settings", ORG)));
    await assertFails(getDoc(doc(db("outsider"), "settings", ORG)));
    await assertFails(setDoc(doc(db("admin"), "settings", ORG), { serviceNameKo: "y" }));
  });
});

describe("projects", () => {
  it("미인증·타 조직·비활성 사용자 읽기 차단", async () => {
    await assertFails(getDoc(doc(db(null), "projects", "p-creator")));
    await assertFails(getDoc(doc(db("outsider"), "projects", "p-creator")));
    await assertFails(getDoc(doc(db("disabled"), "projects", "p-creator")));
    await assertSucceeds(getDoc(doc(db("viewer"), "projects", "p-creator")));
  });
  it("조직 필터가 있는 목록 쿼리만 허용", async () => {
    await assertSucceeds(getDocs(query(collection(db("viewer"), "projects"), where("orgId", "==", ORG))));
    await assertFails(getDocs(query(collection(db("viewer"), "projects"), where("orgId", "==", OTHER))));
    await assertFails(getDocs(collection(db("viewer"), "projects")));
  });
  it("생성: 제작자 이상, 본인 소유·본인 조직만", async () => {
    const data = { ...project("creator"), createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    await assertSucceeds(addDoc(collection(db("creator"), "projects"), data));
    await assertFails(addDoc(collection(db("viewer"), "projects"), { ...project("viewer") }));
    await assertFails(addDoc(collection(db("reviewer"), "projects"), { ...project("reviewer") }));
    await assertFails(addDoc(collection(db("creator"), "projects"), { ...project("creator2") }));
    await assertFails(addDoc(collection(db("creator"), "projects"), { ...project("creator"), orgId: OTHER }));
    await assertFails(addDoc(collection(db("creator"), "projects"), { ...project("creator"), status: "approved" }));
    await assertFails(addDoc(collection(db("creator"), "projects"), { ...project("creator"), status: "hacked" }));
  });
  it("수정: 소유 제작자 가능, 다른 제작자 불가, 관리자 가능", async () => {
    await assertSucceeds(updateDoc(doc(db("creator"), "projects", "p-creator"), { name: "수정", updatedBy: "creator" }));
    await assertFails(updateDoc(doc(db("creator2"), "projects", "p-creator"), { name: "수정", updatedBy: "creator2" }));
    await assertSucceeds(updateDoc(doc(db("manager"), "projects", "p-creator"), { name: "관리자 수정", updatedBy: "manager" }));
    await assertFails(updateDoc(doc(db("viewer"), "projects", "p-creator"), { name: "x", updatedBy: "viewer" }));
  });
  it("updatedBy 위조 및 불변 필드 변경 차단", async () => {
    await assertFails(updateDoc(doc(db("creator"), "projects", "p-creator"), { name: "x", updatedBy: "manager" }));
    await assertFails(updateDoc(doc(db("manager"), "projects", "p-creator"), { ownerId: "manager", updatedBy: "manager" }));
    await assertFails(updateDoc(doc(db("manager"), "projects", "p-creator"), { orgId: OTHER, updatedBy: "manager" }));
  });
  it("제작자는 승인·게시 상태로 변경 불가, 관리자는 가능", async () => {
    await assertFails(updateDoc(doc(db("creator"), "projects", "p-creator"), { status: "approved", updatedBy: "creator" }));
    await assertSucceeds(updateDoc(doc(db("creator"), "projects", "p-creator"), { status: "reviewPending", updatedBy: "creator" }));
    await assertSucceeds(updateDoc(doc(db("manager"), "projects", "p-creator"), { status: "approved", updatedBy: "manager" }));
  });
  it("검토자는 상태(검토대기/수정요청)·검토의견만 변경", async () => {
    await assertSucceeds(
      updateDoc(doc(db("reviewer"), "projects", "p-creator"), { status: "revisionRequested", reviewNote: "턱끈 확인", updatedBy: "reviewer", updatedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(doc(db("reviewer"), "projects", "p-creator"), { status: "approved", updatedBy: "reviewer" }));
    await assertFails(updateDoc(doc(db("reviewer"), "projects", "p-creator"), { name: "변경", updatedBy: "reviewer" }));
  });
  it("영구 삭제는 관리자만", async () => {
    await assertFails(deleteDoc(doc(db("creator"), "projects", "p-creator")));
    await assertSucceeds(deleteDoc(doc(db("manager"), "projects", "p-creator")));
  });
});

describe("projectVersions", () => {
  const version = (by: string) => ({ orgId: ORG, projectId: "p-creator", versionNo: 1, note: "", snapshot: { name: "a" }, createdBy: by, createdByName: by });
  it("소유자·관리자만 버전 생성, 버전 수정 불가", async () => {
    await assertSucceeds(setDoc(doc(db("creator"), "projectVersions", "v1"), version("creator")));
    await assertFails(setDoc(doc(db("creator2"), "projectVersions", "v2"), version("creator2")));
    await assertSucceeds(setDoc(doc(db("manager"), "projectVersions", "v3"), version("manager")));
    await assertFails(updateDoc(doc(db("manager"), "projectVersions", "v1"), { note: "변조" }));
    await assertFails(deleteDoc(doc(db("creator"), "projectVersions", "v1")));
  });
});

describe("brandProfiles", () => {
  const brand = { orgId: ORG, companyName: "B사", primaryColor: "#000000", secondaryColor: "#FFFFFF", isDefault: false };
  it("관리자만 생성·수정, 구성원 읽기", async () => {
    await assertSucceeds(getDoc(doc(db("viewer"), "brandProfiles", "b1")));
    await assertFails(setDoc(doc(db("creator"), "brandProfiles", "b2"), brand));
    await assertSucceeds(setDoc(doc(db("manager"), "brandProfiles", "b2"), brand));
    await assertFails(setDoc(doc(db("manager"), "brandProfiles", "b3"), { ...brand, primaryColor: "red" }));
    await assertFails(updateDoc(doc(db("manager"), "brandProfiles", "b1"), { orgId: OTHER }));
  });
});

describe("서버 전용 컬렉션", () => {
  it("AI 사용량: 관리자 읽기만, 쓰기 금지", async () => {
    await assertSucceeds(getDoc(doc(db("manager"), "aiUsageLogs", "l1")));
    await assertFails(getDoc(doc(db("creator"), "aiUsageLogs", "l1")));
    await assertFails(setDoc(doc(db("admin"), "aiUsageLogs", "l2"), { orgId: ORG, estimatedCostUsd: 0 }));
  });
  it("감사 로그: 최고관리자만 읽기, 쓰기·삭제 금지", async () => {
    await assertSucceeds(getDoc(doc(db("admin"), "auditLogs", "a1")));
    await assertFails(getDoc(doc(db("manager"), "auditLogs", "a1")));
    await assertFails(deleteDoc(doc(db("admin"), "auditLogs", "a1")));
  });
  it("정의되지 않은 컬렉션 차단", async () => {
    await assertFails(setDoc(doc(db("admin"), "random", "x"), { a: 1 }));
  });
  it("자산 컬렉션 공통 규칙(캐릭터)", async () => {
    await assertSucceeds(setDoc(doc(db("creator"), "characters", "c1"), { orgId: ORG, ownerId: "creator", name: "김안전" }));
    await assertFails(setDoc(doc(db("viewer"), "characters", "c2"), { orgId: ORG, ownerId: "viewer" }));
    await assertFails(updateDoc(doc(db("creator2"), "characters", "c1"), { name: "변경" }));
  });
});
