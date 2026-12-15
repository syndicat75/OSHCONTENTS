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
});

const character = (ownerId: string, extra: Record<string, unknown> = {}) => ({
  orgId: ORG, ownerId, name: "김안전", type: "worker", referencePrompt: "", images: {}, isOfficial: false, tags: [], deleted: false, ...extra,
});
const episode = (ownerId: string, projectId: string) => ({
  orgId: ORG, ownerId, projectId, step: "basics", basics: {}, deleted: false, characterIds: [], backgroundIds: [],
});
const panel = (ownerId: string, extra: Record<string, unknown> = {}) => ({
  orgId: ORG, ownerId, projectId: "p-creator", episodeId: "e1", order: 0, scene: "", images: [], currentImageId: null, ...extra,
});

describe("2단계: 캐릭터·라이브러리·웹툰", () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const a = ctx.firestore();
      await setDoc(doc(a, "characters", "c-official"), character("manager", { isOfficial: true }));
      await setDoc(doc(a, "prompts", "pr1"), { orgId: ORG, ownerId: "manager", title: "기본", body: "x", tags: [], deleted: false, usageCount: 0 });
      await setDoc(doc(a, "webtoonEpisodes", "e1"), episode("creator", "p-creator"));
      await setDoc(doc(a, "webtoonPanels", "wp1"), panel("creator"));
    });
  });

  it("캐릭터: 제작자 생성, 공식 지정은 관리자만, 타인 수정 불가", async () => {
    await assertSucceeds(setDoc(doc(db("creator"), "characters", "c1"), character("creator")));
    await assertFails(setDoc(doc(db("creator"), "characters", "c2"), character("creator", { isOfficial: true })));
    await assertFails(setDoc(doc(db("creator"), "characters", "c3"), character("creator2")));
    await assertFails(setDoc(doc(db("viewer"), "characters", "c4"), character("viewer")));
    await assertFails(updateDoc(doc(db("creator2"), "characters", "c1"), { name: "변경" }));
    await assertFails(updateDoc(doc(db("creator"), "characters", "c1"), { isOfficial: true }));
    await assertSucceeds(updateDoc(doc(db("manager"), "characters", "c1"), { isOfficial: true }));
    // 공식 캐릭터는 관리자만 수정
    await assertFails(updateDoc(doc(db("creator"), "characters", "c1"), { name: "변경" }));
    await assertFails(deleteDoc(doc(db("creator"), "characters", "c1")));
    await assertFails(getDoc(doc(db("outsider"), "characters", "c-official")));
  });

  it("라이브러리: 소유자·관리자 수정/삭제, 다른 제작자는 사용 횟수 +1만", async () => {
    await assertSucceeds(setDoc(doc(db("creator"), "backgrounds", "bg1"), { orgId: ORG, ownerId: "creator", name: "레미콘 공장", tags: [], deleted: false, usageCount: 0 }));
    await assertFails(setDoc(doc(db("creator"), "backgrounds", "bg2"), { orgId: ORG, ownerId: "creator", name: "", tags: [], deleted: false }));
    await assertFails(updateDoc(doc(db("creator"), "prompts", "pr1"), { body: "변경" }));
    await assertSucceeds(updateDoc(doc(db("creator"), "prompts", "pr1"), { usageCount: 1 }));
    await assertFails(updateDoc(doc(db("creator"), "prompts", "pr1"), { usageCount: 10 }));
    await assertFails(deleteDoc(doc(db("creator2"), "backgrounds", "bg1")));
    await assertSucceeds(deleteDoc(doc(db("creator"), "backgrounds", "bg1")));
    await assertFails(updateDoc(doc(db("viewer"), "prompts", "pr1"), { usageCount: 2 }));
  });

  it("웹툰: 프로젝트 소유자만 생성, 다른 제작자 수정 불가, 검토자 읽기", async () => {
    await assertSucceeds(setDoc(doc(db("creator"), "webtoonEpisodes", "e2"), episode("creator", "p-creator")));
    await assertFails(setDoc(doc(db("creator2"), "webtoonEpisodes", "e3"), episode("creator2", "p-creator")));
    await assertFails(setDoc(doc(db("creator"), "webtoonEpisodes", "e4"), episode("creator", "p-other-org")));
    await assertSucceeds(getDoc(doc(db("reviewer"), "webtoonEpisodes", "e1")));
    await assertFails(updateDoc(doc(db("creator2"), "webtoonEpisodes", "e1"), { step: "story" }));
    await assertFails(updateDoc(doc(db("creator"), "webtoonEpisodes", "e1"), { projectId: "x" }));
    await assertSucceeds(updateDoc(doc(db("manager"), "webtoonEpisodes", "e1"), { step: "story" }));
  });

  it("컷: 웹툰 소유자 기준 생성·수정·삭제, 소유자 위조 차단", async () => {
    await assertSucceeds(setDoc(doc(db("creator"), "webtoonPanels", "wp2"), panel("creator")));
    await assertFails(setDoc(doc(db("creator"), "webtoonPanels", "wp3"), panel("creator2")));
    await assertFails(setDoc(doc(db("creator2"), "webtoonPanels", "wp4"), panel("creator2")));
    // 관리자가 추가해도 소유자는 웹툰 소유자
    await assertSucceeds(setDoc(doc(db("manager"), "webtoonPanels", "wp5"), panel("creator")));
    await assertFails(setDoc(doc(db("manager"), "webtoonPanels", "wp6"), panel("manager")));
    await assertFails(updateDoc(doc(db("creator2"), "webtoonPanels", "wp1"), { scene: "x" }));
    await assertFails(updateDoc(doc(db("creator"), "webtoonPanels", "wp1"), { episodeId: "e2" }));
    await assertSucceeds(updateDoc(doc(db("creator"), "webtoonPanels", "wp1"), { scene: "변경" }));
    await assertFails(deleteDoc(doc(db("reviewer"), "webtoonPanels", "wp1")));
    await assertSucceeds(deleteDoc(doc(db("creator"), "webtoonPanels", "wp1")));
  });
});

/* ---------------- 3단계: 포스터·카드뉴스·게시자료, 템플릿, 원소스 ---------------- */
const content = (ownerId: string, projectId: string, kind = "poster", extra: Record<string, unknown> = {}) => ({
  orgId: ORG, ownerId, ownerName: ownerId, projectId, kind, step: "basics", title: "포스터", basics: {}, copy: null, copyMeta: null,
  pages: [], images: [], reviewChecked: false, published: null, deleted: false, updatedBy: ownerId, ...extra,
});
const template = (ownerId: string, extra: Record<string, unknown> = {}) => ({
  orgId: ORG, ownerId, ownerName: ownerId, kind: "poster", name: "우리 포스터", description: "", doc: { width: 100, height: 100, background: "#fff", layers: [] },
  tags: [], usageCount: 0, deleted: false, ...extra,
});
const topic = (ownerId: string, extra: Record<string, unknown> = {}) => ({
  orgId: ORG, ownerId, ownerName: ownerId, title: "믹서트럭 추락", topic: "3점 지지", industry: "", accidentType: "", workType: "", summary: "",
  hazards: [], causes: [], preventions: [], rules: [], keyMessage: "", laws: [], notes: "", version: 1, history: [], tags: [], deleted: false, ...extra,
});

describe("3단계: 콘텐츠·템플릿·원소스", () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const a = ctx.firestore();
      await setDoc(doc(a, "projects", "p-poster"), project("creator", { contentType: "poster", sourceRef: { kind: "topic", id: "t1", title: "x", version: 1 } }));
      await setDoc(doc(a, "projects", "p-card"), project("creator", { contentType: "cardnews" }));
      await setDoc(doc(a, "contents", "ct1"), content("creator", "p-poster"));
      await setDoc(doc(a, "designTemplates", "tp1"), template("creator"));
      await setDoc(doc(a, "topics", "t1"), topic("creator"));
    });
  });

  it("콘텐츠: 프로젝트 소유자만, 유형 일치, projectId·kind 변경 불가", async () => {
    await assertSucceeds(setDoc(doc(db("creator"), "contents", "c2"), content("creator", "p-poster")));
    // 프로젝트 유형과 콘텐츠 유형 불일치
    await assertFails(setDoc(doc(db("creator"), "contents", "c3"), content("creator", "p-card", "poster")));
    await assertSucceeds(setDoc(doc(db("creator"), "contents", "c4"), content("creator", "p-card", "cardnews")));
    // 남의 프로젝트에 연결, 다른 조직 프로젝트 연결, 소유자 위조
    await assertFails(setDoc(doc(db("creator2"), "contents", "c5"), content("creator2", "p-poster")));
    await assertFails(setDoc(doc(db("creator"), "contents", "c6"), content("creator", "p-other-org")));
    await assertFails(setDoc(doc(db("creator"), "contents", "c7"), content("creator2", "p-poster")));
    await assertFails(setDoc(doc(db("viewer"), "contents", "c8"), content("viewer", "p-poster")));
    // 수정
    await assertSucceeds(updateDoc(doc(db("creator"), "contents", "ct1"), { step: "copy" }));
    await assertFails(updateDoc(doc(db("creator2"), "contents", "ct1"), { step: "copy" }));
    await assertSucceeds(updateDoc(doc(db("manager"), "contents", "ct1"), { reviewChecked: true }));
    await assertFails(updateDoc(doc(db("creator"), "contents", "ct1"), { kind: "cardnews" }));
    await assertFails(updateDoc(doc(db("creator"), "contents", "ct1"), { projectId: "p-card" }));
    await assertFails(updateDoc(doc(db("creator"), "contents", "ct1"), { pages: Array(61).fill({}) }));
    // 읽기·삭제
    await assertSucceeds(getDoc(doc(db("reviewer"), "contents", "ct1")));
    await assertFails(getDoc(doc(db("outsider"), "contents", "ct1")));
    await assertFails(deleteDoc(doc(db("creator"), "contents", "ct1")));
    await assertSucceeds(deleteDoc(doc(db("manager"), "contents", "ct1")));
  });

  it("디자인 템플릿: 작성자·관리자 수정/삭제, 다른 제작자는 사용 횟수 +1만", async () => {
    await assertSucceeds(setDoc(doc(db("creator2"), "designTemplates", "tp2"), template("creator2")));
    await assertFails(setDoc(doc(db("creator2"), "designTemplates", "tp3"), template("creator2", { usageCount: 5 })));
    await assertFails(setDoc(doc(db("creator2"), "designTemplates", "tp4"), template("creator2", { kind: "ppt" })));
    await assertFails(setDoc(doc(db("viewer"), "designTemplates", "tp5"), template("viewer")));
    await assertFails(updateDoc(doc(db("creator2"), "designTemplates", "tp1"), { name: "변경" }));
    await assertSucceeds(updateDoc(doc(db("creator2"), "designTemplates", "tp1"), { usageCount: 1 }));
    await assertFails(updateDoc(doc(db("creator2"), "designTemplates", "tp1"), { usageCount: 9 }));
    await assertSucceeds(updateDoc(doc(db("creator"), "designTemplates", "tp1"), { name: "새 이름" }));
    await assertFails(updateDoc(doc(db("creator"), "designTemplates", "tp1"), { kind: "cardnews" }));
    await assertFails(deleteDoc(doc(db("creator2"), "designTemplates", "tp1")));
    await assertSucceeds(deleteDoc(doc(db("creator"), "designTemplates", "tp1")));
  });

  it("원소스: v1로만 생성, 버전은 유지 또는 +1만, 삭제는 관리자", async () => {
    await assertSucceeds(setDoc(doc(db("creator"), "topics", "t2"), topic("creator")));
    await assertFails(setDoc(doc(db("creator"), "topics", "t3"), topic("creator", { version: 5 })));
    await assertFails(setDoc(doc(db("creator"), "topics", "t4"), topic("creator", { title: "" })));
    await assertSucceeds(updateDoc(doc(db("creator"), "topics", "t1"), { summary: "개요", version: 2 }));
    await assertFails(updateDoc(doc(db("creator"), "topics", "t1"), { version: 4 }));
    await assertFails(updateDoc(doc(db("creator"), "topics", "t1"), { version: 1 }));
    await assertFails(updateDoc(doc(db("creator2"), "topics", "t1"), { summary: "x" }));
    await assertSucceeds(updateDoc(doc(db("manager"), "topics", "t1"), { summary: "관리자 수정" }));
    await assertSucceeds(getDoc(doc(db("viewer"), "topics", "t1")));
    await assertFails(deleteDoc(doc(db("creator"), "topics", "t1")));
    await assertSucceeds(deleteDoc(doc(db("manager"), "topics", "t1")));
  });

  it("원소스 연결 결과물: 소유자가 변경 확인(버전 갱신), 다른 제작자는 불가", async () => {
    await assertSucceeds(updateDoc(doc(db("creator"), "projects", "p-poster"), { "sourceRef.version": 2 }));
    await assertFails(updateDoc(doc(db("creator2"), "projects", "p-poster"), { "sourceRef.version": 3 }));
  });
});

describe("4단계: 안전보건 정보·기획·검토", () => {
  const src = (status = "unverified") => ({ org: "moel", orgName: "고용노동부", url: "https://www.moel.go.kr/x", publishedAt: "", effectiveAt: "", collectedAt: "2026-12-01", lastVerifiedAt: "", status, verifiedBy: "", verifyNote: "" });
  const caseDoc = (ownerId: string, extra: Record<string, unknown> = {}) => ({
    orgId: ORG, ownerId, title: "끼임 사고", overview: "개요", anonymized: true, attachments: [], fieldStates: {}, tags: [], deleted: false, source: src(), ...extra,
  });
  const law = (ownerId: string, extra: Record<string, unknown> = {}) => ({
    orgId: ORG, ownerId, lawName: "산업안전보건법", article: "제38조", text: "원문", obligation: "mandatory", revisions: [], tags: [], deleted: false, source: src(), ...extra,
  });
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const a = ctx.firestore();
      await setDoc(doc(a, "accidentCases", "c1"), caseDoc("creator"));
      await setDoc(doc(a, "legalReferences", "l1"), law("creator", { source: src("verified") }));
      await setDoc(doc(a, "collectedItems", "i1"), { orgId: ORG, title: "보도자료", url: "https://www.moel.go.kr/1", status: "new", convertedTo: null });
      await setDoc(doc(a, "infoSources", "s1"), { orgId: ORG, ownerId: "creator", kind: "rss", name: "노동부", url: "https://www.moel.go.kr/rss", deleted: false, lastResult: null, lastCollectedAt: null });
      await setDoc(doc(a, "reviewRecords", "r1"), { orgId: ORG, projectId: "p-creator", overall: "check", items: [], decisions: {} });
      await setDoc(doc(a, "contentPlans", "pl1"), { orgId: ORG, ownerId: "creator", status: "draft", deleted: false });
    });
  });

  it("재해사례: 제작자 생성·읽기, 뷰어·외부 조직 차단, 제목·출처 필수", async () => {
    await assertSucceeds(setDoc(doc(db("creator2"), "accidentCases", "c2"), caseDoc("creator2")));
    await assertFails(setDoc(doc(db("viewer"), "accidentCases", "c3"), caseDoc("viewer")));
    await assertFails(setDoc(doc(db("creator"), "accidentCases", "c4"), caseDoc("creator", { title: "" })));
    await assertFails(setDoc(doc(db("creator"), "accidentCases", "c5"), caseDoc("creator", { source: { ...src(), status: "fake" } })));
    await assertSucceeds(getDoc(doc(db("viewer"), "accidentCases", "c1")));
    await assertFails(getDoc(doc(db("outsider"), "accidentCases", "c1")));
    await assertFails(updateDoc(doc(db("creator2"), "accidentCases", "c1"), { title: "변경" }));
  });

  it("검증 완료 지정은 검토 권한만: 제작자는 불가, 검토자는 출처·검증 정보만 변경", async () => {
    await assertFails(setDoc(doc(db("creator"), "accidentCases", "c6"), caseDoc("creator", { source: src("verified") })));
    await assertFails(updateDoc(doc(db("creator"), "accidentCases", "c1"), { source: src("verified") }));
    await assertSucceeds(updateDoc(doc(db("reviewer"), "accidentCases", "c1"), { source: src("verified"), updatedBy: "reviewer" }));
    await assertFails(updateDoc(doc(db("reviewer"), "accidentCases", "c1"), { title: "검토자가 내용 변경" }));
    await assertSucceeds(updateDoc(doc(db("manager"), "accidentCases", "c1"), { title: "관리자 수정", source: src("verified") }));
  });

  it("검증된 법령을 제작자가 수정하면 재확인 필요로 낮춰야 저장", async () => {
    await assertFails(updateDoc(doc(db("creator"), "legalReferences", "l1"), { text: "변경된 원문" }));
    await assertSucceeds(updateDoc(doc(db("creator"), "legalReferences", "l1"), { text: "변경된 원문", source: src("needsRecheck") }));
    await assertFails(updateDoc(doc(db("creator"), "legalReferences", "l1"), { obligation: "maybe", source: src("needsRecheck") }));
    await assertFails(deleteDoc(doc(db("creator"), "legalReferences", "l1")));
    await assertSucceeds(deleteDoc(doc(db("manager"), "legalReferences", "l1")));
  });

  it("수집 자료: 클라이언트 생성 금지, 처리 상태만 변경", async () => {
    await assertFails(setDoc(doc(db("admin"), "collectedItems", "i2"), { orgId: ORG, title: "x", status: "new" }));
    await assertSucceeds(updateDoc(doc(db("creator"), "collectedItems", "i1"), { status: "reviewed", updatedBy: "creator" }));
    await assertFails(updateDoc(doc(db("creator"), "collectedItems", "i1"), { title: "위조" }));
    await assertFails(updateDoc(doc(db("viewer"), "collectedItems", "i1"), { status: "ignored" }));
  });

  it("정보 출처: 수집 결과는 서버만 기록, 키워드는 50개 이하", async () => {
    await assertSucceeds(updateDoc(doc(db("creator"), "infoSources", "s1"), { name: "고용노동부 보도자료" }));
    await assertFails(updateDoc(doc(db("creator"), "infoSources", "s1"), { lastResult: { added: 99 } }));
    await assertSucceeds(setDoc(doc(db("creator"), "intelProfiles", ORG), { orgId: ORG, keywords: ["레미콘"] }));
    await assertFails(setDoc(doc(db("creator"), "intelProfiles", ORG), { orgId: ORG, keywords: Array.from({ length: 51 }, (_, i) => `k${i}`) }));
    await assertFails(setDoc(doc(db("viewer"), "intelProfiles", ORG), { orgId: ORG, keywords: [] }));
  });

  it("기획: 소유자·관리자만 수정, 검토 기록은 서버만 생성하고 처리 결정만 기록", async () => {
    await assertSucceeds(updateDoc(doc(db("creator"), "contentPlans", "pl1"), { status: "planned" }));
    await assertFails(updateDoc(doc(db("creator2"), "contentPlans", "pl1"), { status: "planned" }));
    await assertFails(updateDoc(doc(db("creator"), "contentPlans", "pl1"), { status: "done" }));
    await assertFails(setDoc(doc(db("admin"), "reviewRecords", "r2"), { orgId: ORG, overall: "ok", items: [], decisions: {} }));
    await assertSucceeds(updateDoc(doc(db("reviewer"), "reviewRecords", "r1"), { decisions: { privacy: { value: "fixed" } } }));
    await assertFails(updateDoc(doc(db("creator"), "reviewRecords", "r1"), { overall: "ok" }));
    await assertFails(updateDoc(doc(db("viewer"), "reviewRecords", "r1"), { decisions: {} }));
  });
});

/* ---------------- 5단계: 교육자료·TBM·퀴즈·전자책 ---------------- */
describe("5단계: 교육 콘텐츠", () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const a = ctx.firestore();
      for (const k of ["education", "tbm", "quiz", "ebook"]) await setDoc(doc(a, "projects", `p-${k}`), project("creator", { contentType: k }));
    });
  });

  it("교육자료·TBM·퀴즈·전자책 콘텐츠는 같은 유형의 프로젝트에만 연결", async () => {
    for (const k of ["education", "tbm", "quiz", "ebook"]) {
      await assertSucceeds(setDoc(doc(db("creator"), "contents", `c-${k}`), content("creator", `p-${k}`, k)));
      await assertFails(setDoc(doc(db("creator2"), "contents", `c2-${k}`), content("creator2", `p-${k}`, k)));
    }
    await assertFails(setDoc(doc(db("creator"), "contents", "c-x"), content("creator", "p-education", "tbm")));
    await assertFails(setDoc(doc(db("creator"), "contents", "c-y"), content("creator", "p-quiz", "worksheet")));
    // 교육 슬라이드는 60장까지
    await assertSucceeds(updateDoc(doc(db("creator"), "contents", "c-education"), { pages: Array(60).fill({}) }));
    await assertFails(updateDoc(doc(db("creator"), "contents", "c-education"), { pages: Array(61).fill({}) }));
    await assertFails(updateDoc(doc(db("viewer"), "contents", "c-tbm"), { step: "sheet" }));
  });

  it("퀴즈 프로젝트 생성 허용, 교육·TBM·전자책 템플릿 저장", async () => {
    await assertSucceeds(setDoc(doc(db("creator"), "projects", "p-quiz2"), project("creator", { contentType: "quiz" })));
    for (const k of ["education", "tbm", "ebook"]) await assertSucceeds(setDoc(doc(db("creator"), "designTemplates", `tp-${k}`), template("creator", { kind: k })));
    await assertFails(setDoc(doc(db("creator"), "designTemplates", "tp-quiz"), template("creator", { kind: "quiz" })));
  });
});

const calEvent = (ownerId: string, extra: Record<string, unknown> = {}) => ({
  orgId: ORG, ownerId, ownerName: ownerId, title: "신규 안전보건 웹툰 기획", type: "planning", date: "2026-12-07", time: "",
  note: "", projectId: null,
  recurrence: { freq: "weekly", interval: 1, byWeekday: [1], monthlyMode: "date", nth: 1, until: "" },
  exdates: [], reminders: [1440], hasReminders: true, deleted: false, updatedBy: ownerId, ...extra,
});

describe("6단계: 운영 자동화", () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const a = ctx.firestore();
      await setDoc(doc(a, "calendarEvents", "ev1"), calEvent("creator"));
      await setDoc(doc(a, "schedules", "s1"), { orgId: ORG, ownerId: "creator", kind: "intel.collect", enabled: true });
      await setDoc(doc(a, "jobs", "j1"), { orgId: ORG, ownerId: "creator", status: "queued" });
      await setDoc(doc(a, "approvalRecords", "ar1"), { orgId: ORG, projectId: "p-creator", action: "approve", uid: "manager" });
      await setDoc(doc(a, "notifications", "n1"), { orgId: ORG, uid: "creator", title: "알림", read: false });
      await setDoc(doc(a, "pushSubscriptions", "ps1"), { orgId: ORG, uid: "creator", endpoint: "https://push.example/x" });
    });
  });

  it("캘린더 일정: 제작자 등록, 본인·관리자만 수정, 검증 실패 거부", async () => {
    await assertSucceeds(getDoc(doc(db("viewer"), "calendarEvents", "ev1")));
    await assertFails(getDoc(doc(db("outsider"), "calendarEvents", "ev1")));
    await assertSucceeds(setDoc(doc(db("creator"), "calendarEvents", "ev2"), calEvent("creator")));
    await assertFails(setDoc(doc(db("viewer"), "calendarEvents", "ev3"), calEvent("viewer")));
    await assertFails(setDoc(doc(db("reviewer"), "calendarEvents", "ev3"), calEvent("reviewer")));
    // 날짜·유형·시간·알림 플래그 검증
    await assertFails(setDoc(doc(db("creator"), "calendarEvents", "ev4"), calEvent("creator", { date: "2026/12/07" })));
    await assertFails(setDoc(doc(db("creator"), "calendarEvents", "ev4"), calEvent("creator", { type: "party" })));
    await assertFails(setDoc(doc(db("creator"), "calendarEvents", "ev4"), calEvent("creator", { time: "25:00" })));
    await assertFails(setDoc(doc(db("creator"), "calendarEvents", "ev4"), calEvent("creator", { hasReminders: false })));
    await assertFails(setDoc(doc(db("creator"), "calendarEvents", "ev4"), calEvent("creator", { recurrence: { freq: "hourly", interval: 1, byWeekday: [] } })));
    await assertSucceeds(updateDoc(doc(db("creator"), "calendarEvents", "ev1"), { title: "변경", updatedBy: "creator" }));
    await assertFails(updateDoc(doc(db("creator2"), "calendarEvents", "ev1"), { title: "남의 일정", updatedBy: "creator2" }));
    await assertSucceeds(updateDoc(doc(db("manager"), "calendarEvents", "ev1"), { deleted: true, updatedBy: "manager" }));
    await assertFails(updateDoc(doc(db("creator"), "calendarEvents", "ev1"), { ownerId: "creator2", updatedBy: "creator" }));
    await assertFails(deleteDoc(doc(db("creator"), "calendarEvents", "ev1")));
  });

  it("예약 작업·작업 큐: 제작자 이상 열람, 클라이언트 쓰기 금지", async () => {
    await assertSucceeds(getDoc(doc(db("creator"), "schedules", "s1")));
    await assertSucceeds(getDoc(doc(db("manager"), "jobs", "j1")));
    await assertFails(getDoc(doc(db("viewer"), "jobs", "j1")));
    await assertFails(getDoc(doc(db("outsider"), "schedules", "s1")));
    await assertFails(setDoc(doc(db("admin"), "schedules", "s2"), { orgId: ORG, ownerId: "admin", kind: "intel.collect" }));
    await assertFails(updateDoc(doc(db("admin"), "jobs", "j1"), { status: "canceled" }));
  });

  it("승인 이력: 서버만 기록, 구성원 열람", async () => {
    await assertSucceeds(getDoc(doc(db("viewer"), "approvalRecords", "ar1")));
    await assertFails(setDoc(doc(db("manager"), "approvalRecords", "ar2"), { orgId: ORG, projectId: "p-creator", action: "approve", uid: "manager" }));
    await assertFails(updateDoc(doc(db("admin"), "approvalRecords", "ar1"), { action: "reopen" }));
  });

  it("알림: 본인만 열람, 읽음 표시만 변경", async () => {
    await assertSucceeds(getDoc(doc(db("creator"), "notifications", "n1")));
    await assertFails(getDoc(doc(db("admin"), "notifications", "n1")));
    await assertSucceeds(updateDoc(doc(db("creator"), "notifications", "n1"), { read: true, readAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db("creator"), "notifications", "n1"), { title: "위조" }));
    await assertFails(setDoc(doc(db("creator"), "notifications", "n2"), { orgId: ORG, uid: "creator", title: "x", read: false }));
    await assertSucceeds(getDocs(query(collection(db("creator"), "notifications"), where("uid", "==", "creator"))));
  });

  it("Web Push 구독 정보는 클라이언트 접근 금지", async () => {
    await assertFails(getDoc(doc(db("creator"), "pushSubscriptions", "ps1")));
    await assertFails(setDoc(doc(db("creator"), "pushSubscriptions", "ps2"), { orgId: ORG, uid: "creator" }));
  });
});
