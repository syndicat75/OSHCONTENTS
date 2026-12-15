import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { ApiError } from "../api";
import type { Session } from "../auth";
import { adminDb } from "../firebase-admin";
import { getSettings } from "../settings";
import { collectSource } from "./collect";
import { checkLaw } from "./law-check";
import { runRecommend } from "./recommend";
import { notifyRoles, notifyUser } from "./notify";
import { runContentCopy } from "../content-copy";
import { runContentGenerate } from "../content-generate";
import {
  DEFAULT_CARDNEWS_BASICS,
  DEFAULT_EDUCATION_BASICS,
  DEFAULT_POSTER_BASICS,
  DEFAULT_PUBLISHING_BASICS,
  DEFAULT_QUIZ_BASICS,
  DEFAULT_TBM_BASICS,
} from "@/lib/content/defaults";
import { applyTitleTemplate } from "@/lib/calendar/schema";
import { kstDateOf } from "@/lib/calendar/recurrence";
import { AI_DRAFT_KINDS, estimateScheduleUsd } from "@/lib/ops/estimate";
import { todayIso, type InfoSource, type LegalReference } from "@/lib/domain/safety";
import type { ContentItem } from "@/lib/domain/content";
import type { Job, ScheduleParams } from "@/lib/domain/operations";
import type { Permission } from "@/lib/auth/roles";

export interface HandlerContext {
  job: Job;
  session: Session;
  /** 사용자가 취소를 요청했으면 CANCELED 오류로 중단(단계 사이에서 호출) */
  checkCancel: () => Promise<void>;
}

export interface HandlerResult {
  summary: string;
  links?: { label: string; href: string }[];
  costUsd?: number;
}

/** 작업 종류별로 등록자에게 필요한 권한(실행 시점에 다시 확인) */
export const KIND_PERMISSIONS: Record<string, Permission[]> = {
  "intel.collect": ["knowledge.edit"],
  "laws.check": ["knowledge.edit"],
  "planner.recommend": ["ai.generate"],
  "content.draft": ["project.create"],
};

export function requiredPermissions(kind: string, params: ScheduleParams): Permission[] {
  const base = KIND_PERMISSIONS[kind] ?? [];
  return kind === "content.draft" && params.aiDraft ? [...base, "ai.generate"] : base;
}

const MAX_ITEMS = 30;

async function orgDocs<T>(col: string, orgId: string, ids: string[] | undefined): Promise<(T & { id: string })[]> {
  const db = adminDb();
  if (ids?.length) {
    const snaps = await db.getAll(...ids.slice(0, MAX_ITEMS).map((id) => db.collection(col).doc(id)));
    return snaps.filter((s) => s.exists && s.data()!.orgId === orgId && !s.data()!.deleted).map((s) => ({ id: s.id, ...(s.data() as T) }));
  }
  const snap = await db.collection(col).where("orgId", "==", orgId).limit(300).get();
  return snap.docs.filter((d) => !d.data().deleted).map((d) => ({ id: d.id, ...(d.data() as T) }));
}

/* ---------- 정보 자동 수집 ---------- */
async function runCollect({ job, session, checkCancel }: HandlerContext): Promise<HandlerResult> {
  const sources = (await orgDocs<InfoSource>("infoSources", session.orgId, job.params.sourceIds))
    .filter((s) => s.kind === "rss" && s.enabled)
    .slice(0, MAX_ITEMS);
  if (!sources.length) throw new ApiError(400, "NOT_FOUND", "수집할 RSS 출처가 없습니다.", "정보수집센터 → 수집 출처에서 RSS 출처를 등록하고 '사용'으로 설정하세요.");
  let added = 0;
  let duplicates = 0;
  const failures: string[] = [];
  for (const src of sources) {
    await checkCancel();
    try {
      const r = await collectSource(session, src.id);
      added += r.added;
      duplicates += r.duplicates;
    } catch (e) {
      failures.push(`${src.name}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200));
    }
  }
  if (failures.length === sources.length) {
    throw new ApiError(502, "COLLECT_FAILED", `모든 출처 수집에 실패했습니다. ${failures[0]}`, "출처 URL·허용 도메인(INTEL_ALLOWED_HOSTS)·네트워크 상태를 확인하세요.");
  }
  const summary = `출처 ${sources.length}곳 · 새 자료 ${added}건 · 중복 ${duplicates}건${failures.length ? ` · 실패 ${failures.length}곳(${failures.join(" / ")})` : ""}`;
  if (added > 0) {
    await notifyUser(session.uid, { orgId: session.orgId, kind: "job", title: `새 안전보건 자료 ${added}건 수집`, body: summary, href: "/intel" });
  }
  return { summary, links: [{ label: "정보수집센터", href: "/intel" }] };
}

/* ---------- 법령 개정 확인(알림만, 원문 자동 변경 없음) ---------- */
async function runLawCheck({ job, session, checkCancel }: HandlerContext): Promise<HandlerResult> {
  const laws = (await orgDocs<LegalReference>("legalReferences", session.orgId, job.params.lawIds))
    .filter((l) => l.api?.lawId || l.api?.mst)
    .slice(0, MAX_ITEMS);
  if (!laws.length) throw new ApiError(400, "NOT_FOUND", "개정 여부를 확인할 법령이 없습니다.", "법령 DB에서 [국가법령정보센터에서 가져오기]로 등록한 법령만 자동 확인할 수 있습니다.");
  const changed: string[] = [];
  const failures: string[] = [];
  for (const law of laws) {
    await checkCancel();
    try {
      const r = await checkLaw(session, law.id, false);
      if (r.changed) {
        changed.push(`${r.lawName} ${r.article}${r.missing ? "(조문 없음)" : ""}`);
        // 원문은 그대로 두고 '재확인 필요'로만 표시 → 사용자가 [개정 확인]에서 반영 여부 결정
        if (law.source?.status !== "needsRecheck") {
          await adminDb().collection("legalReferences").doc(law.id).update({
            "source.status": "needsRecheck",
            "source.verifyNote": `${todayIso()} 예약 확인: 현행 원문과 다름(시행 ${r.effectiveAt || r.lawEffectiveAt}). [개정 확인]에서 반영 여부를 결정하세요.`,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }
    } catch (e) {
      if (e instanceof ApiError && (e.code === "LAW_API_NOT_CONFIGURED" || e.code === "LAW_API_REJECTED")) throw e;
      failures.push(`${law.lawName} ${law.article}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200));
    }
  }
  if (failures.length === laws.length) throw new ApiError(502, "LAW_CHECK_FAILED", `모든 법령 확인에 실패했습니다. ${failures[0]}`, "잠시 후 다시 시도하세요.");
  const summary = `법령 ${laws.length}건 확인 · 변경 ${changed.length}건${changed.length ? `(${changed.join(", ")})` : ""}${failures.length ? ` · 실패 ${failures.length}건` : ""}`;
  if (changed.length) {
    await notifyRoles(session.orgId, ["superAdmin", "contentManager"], {
      kind: "law",
      title: `법령 개정 확인 필요 ${changed.length}건`,
      body: `${changed.slice(0, 5).join(", ")} — 원문은 자동으로 바꾸지 않았습니다. 법령 DB에서 확인 후 반영하세요.`,
      href: "/laws",
    }, `law_${job.id}`);
    if (session.role !== "superAdmin" && session.role !== "contentManager") {
      await notifyUser(session.uid, { orgId: session.orgId, kind: "law", title: `법령 개정 확인 필요 ${changed.length}건`, body: summary, href: "/laws" });
    }
  }
  return { summary, links: [{ label: "법령 DB", href: "/laws" }] };
}

/* ---------- 정기 콘텐츠 주제 추천(AI, 유료) ---------- */
async function runPlannerRecommend({ job, session, checkCancel }: HandlerContext): Promise<HandlerResult> {
  await checkCancel();
  const r = await runRecommend(session, {
    criteria: job.params.criteria ?? ["seasonal"],
    userTopic: job.params.userTopic ?? "",
    industry: job.params.industry ?? "",
    count: job.params.count ?? 5,
    force: true,
  });
  const db = adminDb();
  const batch = db.batch();
  const ids: string[] = [];
  for (const rec of r.recommendations) {
    const ref = db.collection("contentPlans").doc();
    ids.push(ref.id);
    batch.set(ref, {
      status: "draft",
      criteria: rec.criteria,
      userTopic: job.params.userTopic ?? "",
      industry: rec.industry,
      accidentType: rec.accidentType,
      recommendation: rec,
      plan: null,
      planMeta: null,
      duplicates: [],
      duplicateCheckedAt: "",
      duplicateDecision: null,
      topicId: null,
      origin: { scheduleId: job.scheduleId, jobId: job.id, model: r.model },
      orgId: session.orgId,
      ownerId: session.uid,
      ownerName: session.profile.displayName,
      deleted: false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: session.uid,
    });
  }
  await batch.commit();
  const summary = `AI 추천 주제 ${ids.length}건을 기획실 초안으로 저장${r.removedBasis ? ` (확인되지 않은 근거 ${r.removedBasis}건 제거)` : ""}`;
  await notifyUser(session.uid, {
    orgId: session.orgId,
    kind: "job",
    title: `정기 콘텐츠 주제 추천 ${ids.length}건`,
    body: `${r.recommendations.map((x) => x.title).slice(0, 3).join(" · ")} — AI 추천은 검토 후 사용하세요.`,
    href: "/planner",
  });
  return { summary, links: [{ label: "AI 콘텐츠 기획실", href: "/planner" }], costUsd: r.costUsd };
}

/* ---------- 콘텐츠 초안 예약 생성 ---------- */
function draftBasics(kind: string, title: string, p: ScheduleParams) {
  const common = { title, industry: p.industry ?? "", accidentType: p.accidentType ?? "" };
  switch (kind) {
    case "poster":
      return { ...DEFAULT_POSTER_BASICS, ...common, topic: p.topic ?? "" };
    case "cardnews":
      return { ...DEFAULT_CARDNEWS_BASICS, ...common, topic: p.topic ?? "" };
    case "education":
      return { ...DEFAULT_EDUCATION_BASICS, ...common, topic: p.topic ?? "" };
    case "tbm":
      return { ...DEFAULT_TBM_BASICS, ...common, workName: p.topic ?? "" };
    case "quiz":
      return { ...DEFAULT_QUIZ_BASICS, ...common, topic: p.topic ?? "" };
    case "publishing":
      return { ...DEFAULT_PUBLISHING_BASICS, title };
    default:
      return null;
  }
}

async function runContentDraft({ job, session, checkCancel }: HandlerContext): Promise<HandlerResult> {
  const p = job.params;
  const kind = p.contentType ?? "";
  const date = kstDateOf(new Date(job.slot));
  const title = applyTitleTemplate(p.titleTemplate || "{date} 안전보건 콘텐츠", date);
  const db = adminDb();
  // 재시도 시 프로젝트를 중복 생성하지 않도록 작업 ID 기반 문서 ID 사용
  const projectRef = db.collection("projects").doc(`sch_${job.id}`.slice(0, 120));
  const contentRef = db.collection("contents").doc(`sch_${job.id}`.slice(0, 120));
  const basics = draftBasics(kind, title, p);
  const existing = await projectRef.get();
  if (!existing.exists) {
    const batch = db.batch();
    batch.set(projectRef, {
      name: title,
      title,
      contentType: kind,
      topic: p.topic ?? "",
      industry: p.industry ?? "",
      accidentType: p.accidentType ?? "",
      description: `예약 작업 '${job.scheduleName}'에서 자동 생성한 초안입니다.`,
      status: "planning",
      tags: ["예약생성"],
      brandId: null,
      assigneeName: session.profile.displayName,
      reviewerName: "",
      approverName: "",
      publishedUrl: "",
      dueDate: null,
      publishedAt: null,
      orgId: session.orgId,
      ownerId: session.uid,
      ownerName: session.profile.displayName,
      favorite: false,
      reviewNote: "",
      sourceRef: null,
      versionCount: 0,
      deleted: false,
      deletedAt: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: session.uid,
    });
    if (basics) {
      batch.set(contentRef, {
        orgId: session.orgId,
        ownerId: session.uid,
        ownerName: session.profile.displayName,
        projectId: projectRef.id,
        kind,
        step: "basics",
        title,
        basics,
        copy: null,
        copyMeta: null,
        pages: [],
        images: [],
        reviewChecked: false,
        published: null,
        pendingProposal: null,
        deleted: false,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: session.uid,
      });
    }
    await batch.commit();
  }
  const href = basics ? `/${kind}/${contentRef.id}` : `/projects/${projectRef.id}`;
  let costUsd = 0;
  let aiNote = "";
  if (p.aiDraft && basics && (AI_DRAFT_KINDS as readonly string[]).includes(kind)) {
    await checkCancel();
    const snap = await contentRef.get();
    const c = { id: snap.id, ...snap.data() } as ContentItem;
    if (!c.pendingProposal) {
      const api = kind === "poster" || kind === "cardnews" ? "copy" : "generate";
      const r =
        api === "copy"
          ? await runContentCopy(session, c, { mode: "create", confirm: true })
          : await runContentGenerate(session, c, { mode: "create", confirm: true });
      const { model, cached, ...data } = r as Record<string, unknown> & { model: string; cached: boolean };
      void cached;
      await contentRef.update({
        pendingProposal: { source: "schedule", jobId: job.id, scheduleName: job.scheduleName, api, data, model, createdAt: new Date().toISOString() },
        updatedAt: FieldValue.serverTimestamp(),
      });
      const settings = await getSettings(session.orgId);
      costUsd = cached ? 0 : estimateScheduleUsd("content.draft", p, settings.cost.pricing);
      aiNote = " · AI 초안 생성(적용 대기)";
    }
  }
  const summary = `'${title}' 초안 생성${aiNote}`;
  await notifyUser(session.uid, {
    orgId: session.orgId,
    kind: "job",
    title: `예약 콘텐츠 초안: ${title}`,
    body: p.aiDraft ? "AI 초안은 아직 적용되지 않았습니다. 내용을 확인한 뒤 [적용]하세요." : "제작 화면에서 내용을 작성하세요.",
    href,
  });
  return { summary, links: [{ label: "초안 열기", href }], costUsd };
}

export const HANDLERS: Record<string, (ctx: HandlerContext) => Promise<HandlerResult>> = {
  "intel.collect": runCollect,
  "laws.check": runLawCheck,
  "planner.recommend": runPlannerRecommend,
  "content.draft": runContentDraft,
};
