"use client";

import * as React from "react";
import { addDoc, arrayUnion, collection, doc, getDocs, onSnapshot, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { firebase } from "@/lib/firebase/client";
import { createProject, EMPTY_PROJECT_INPUT, trashProject } from "./projects";
import type { Project, StoredFile, UserProfile } from "@/lib/domain/types";
import {
  rolesForCount,
  type CardnewsBasics,
  type ContentImage,
  type ContentItem,
  type ContentKind,
  type PosterBasics,
  type PublishingBasics,
} from "@/lib/domain/content";
import type { WebtoonEpisode, WebtoonPanel } from "@/lib/domain/webtoon";
import type { EbookBasics, EducationBasics, QuizBasics, TbmBasics } from "@/lib/domain/education";

/* =====================================================================
 * 3단계 콘텐츠(contents 컬렉션): 포스터·카드뉴스·홈페이지 게시자료
 * 콘텐츠마다 콘텐츠 제작 이력(projects) 1건이 함께 생성되어 검토·버전·상태를 관리한다.
 * ===================================================================== */

export const DEFAULT_POSTER_BASICS: PosterBasics = {
  title: "",
  topic: "",
  posterType: "prevention",
  design: "illustration",
  paper: "A4",
  orientation: "portrait",
  customMm: { w: 210, h: 297 },
  brandId: null,
  characterIds: [],
  industry: "",
  accidentType: "",
  message: "",
  templateKey: "poster-classic",
  basedOnRealAccident: false,
};

export const DEFAULT_CARDNEWS_BASICS: CardnewsBasics = {
  title: "",
  topic: "",
  pageCount: 8,
  roles: rolesForCount(8),
  size: "portrait",
  design: "illustration",
  brandId: null,
  characterIds: [],
  industry: "",
  accidentType: "",
  message: "",
  templateKey: "card-clean",
  basedOnRealAccident: false,
};

export const DEFAULT_PUBLISHING_BASICS: PublishingBasics = {
  title: "",
  sourceKind: "none",
  sourceId: null,
  brandId: null,
  homepageUrl: "",
  board: "",
};

export const DEFAULT_EDUCATION_BASICS: EducationBasics = {
  title: "",
  eduType: "worker-regular",
  customType: "",
  audience: "생산직 근로자",
  durationMin: 30,
  purpose: "",
  industry: "",
  accidentType: "",
  difficulty: "intermediate",
  method: "mixed",
  slideCount: 14,
  lawsNote: "",
  topic: "",
  excluded: "",
  references: "",
  referenceNames: [],
  caseIds: [],
  templateKey: "edu-clean",
  design: "illustration",
  brandId: null,
};

export const DEFAULT_TBM_BASICS: TbmBasics = {
  title: "",
  workName: "",
  workContent: "",
  durationMin: 5,
  date: "",
  location: "",
  team: "",
  leader: "",
  industry: "",
  accidentType: "",
  equipment: "",
  hazardsHint: "",
  participantRows: 12,
  templateKey: "tbm-standard",
  brandId: null,
  educationId: null,
};

export const DEFAULT_QUIZ_BASICS: QuizBasics = {
  title: "",
  topic: "",
  audience: "근로자",
  industry: "",
  accidentType: "",
  difficulty: "intermediate",
  mcqCount: 5,
  oxCount: 5,
  educationId: null,
  brandId: null,
};

export const DEFAULT_EBOOK_BASICS: EbookBasics = {
  title: "",
  subtitle: "",
  author: "",
  publisher: "",
  mode: "image",
  trim: "A5",
  header: "",
  footer: "",
  pageNumbers: true,
  showLogo: true,
  publishedAt: new Date().toISOString().slice(0, 10),
  edition: "초판 1쇄",
  copyright: "이 책의 내용은 사내 안전보건 교육 목적으로만 사용할 수 있습니다.",
  brandId: null,
  coverTemplate: "ebook-classic",
};

export type BasicsOf<K extends ContentKind> = K extends "poster"
  ? PosterBasics
  : K extends "cardnews"
    ? CardnewsBasics
    : K extends "publishing"
      ? PublishingBasics
      : K extends "education"
        ? EducationBasics
        : K extends "tbm"
          ? TbmBasics
          : K extends "quiz"
            ? QuizBasics
            : EbookBasics;

function contentData<K extends ContentKind>(profile: UserProfile, kind: K, projectId: string, basics: BasicsOf<K>) {
  return {
    orgId: profile.orgId,
    ownerId: profile.uid,
    ownerName: profile.displayName,
    projectId,
    kind,
    step: "basics",
    title: basics.title,
    basics,
    copy: null,
    copyMeta: null,
    pages: [],
    images: [],
    reviewChecked: false,
    published: null,
    deleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: profile.uid,
  };
}

function projectTopic(kind: ContentKind, basics: BasicsOf<ContentKind>) {
  if ("topic" in basics) return basics.topic;
  if ("workName" in basics) return basics.workName;
  return kind === "publishing" ? "홈페이지 게시" : kind === "ebook" ? "전자책" : "";
}

/** 새 콘텐츠: 콘텐츠 제작 이력(프로젝트)과 함께 생성 */
export async function createContent<K extends ContentKind>(profile: UserProfile, kind: K, basics: BasicsOf<K>, extra: { sourceRef?: Project["sourceRef"] } = {}): Promise<string> {
  const b = basics as Partial<PosterBasics>;
  const projectId = await createProject(
    profile,
    {
      ...EMPTY_PROJECT_INPUT,
      name: basics.title,
      title: basics.title,
      contentType: kind,
      topic: projectTopic(kind, basics),
      industry: b.industry ?? "",
      accidentType: b.accidentType ?? "",
      brandId: basics.brandId,
      status: "inProgress",
    },
    { sourceRef: extra.sourceRef ?? null },
  );
  try {
    const { db } = firebase();
    const ref = await addDoc(collection(db, "contents"), contentData(profile, kind, projectId, basics));
    return ref.id;
  } catch (e) {
    await trashProject(profile, projectId).catch(() => {});
    throw e;
  }
}

/** 기존 프로젝트(포스터·카드뉴스·게시자료 유형)에 제작 데이터 연결 */
export async function createContentForProject(profile: UserProfile, p: Project): Promise<string> {
  const kind = p.contentType as ContentKind;
  const { db } = firebase();
  const common = { title: p.title || p.name, brandId: p.brandId };
  const topical = { ...common, topic: p.topic, industry: p.industry, accidentType: p.accidentType };
  const base: BasicsOf<ContentKind> =
    kind === "poster"
      ? { ...DEFAULT_POSTER_BASICS, ...topical }
      : kind === "cardnews"
        ? { ...DEFAULT_CARDNEWS_BASICS, ...topical }
        : kind === "education"
          ? { ...DEFAULT_EDUCATION_BASICS, ...topical }
          : kind === "quiz"
            ? { ...DEFAULT_QUIZ_BASICS, ...topical }
            : kind === "tbm"
              ? { ...DEFAULT_TBM_BASICS, ...common, workName: p.topic, industry: p.industry, accidentType: p.accidentType }
              : kind === "ebook"
                ? { ...DEFAULT_EBOOK_BASICS, ...common }
                : { ...DEFAULT_PUBLISHING_BASICS, ...common };
  const ref = await addDoc(collection(db, "contents"), contentData(profile, kind, p.id, base));
  return ref.id;
}

export async function findContentForProject(orgId: string, projectId: string): Promise<string | null> {
  const { db } = firebase();
  const snap = await getDocs(query(collection(db, "contents"), where("orgId", "==", orgId), where("projectId", "==", projectId)));
  const d = snap.docs.find((x) => !x.data().deleted);
  return d?.id ?? null;
}

const ts = (v: unknown) => ((v as { seconds?: number })?.seconds ?? 9e12);

export function useContents<K extends ContentKind>(orgId: string | undefined, kind: K) {
  const [state, setState] = React.useState<{ data: Extract<ContentItem, { kind: K }>[]; loading: boolean; error: unknown }>({ data: [], loading: true, error: null });
  React.useEffect(() => {
    if (!orgId) return;
    const { db } = firebase();
    return onSnapshot(
      query(collection(db, "contents"), where("orgId", "==", orgId), where("kind", "==", kind)),
      (snap) => {
        const data = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Extract<ContentItem, { kind: K }>).filter((c) => !c.deleted);
        data.sort((a, b) => ts(b.updatedAt) - ts(a.updatedAt));
        setState({ data, loading: false, error: null });
      },
      (error) => setState((s) => ({ ...s, loading: false, error })),
    );
  }, [orgId, kind]);
  return state;
}

export function useContent(id: string) {
  const [state, setState] = React.useState<{ data: ContentItem | null; loading: boolean; error: unknown }>({ data: null, loading: true, error: null });
  React.useEffect(() => {
    const { db } = firebase();
    return onSnapshot(
      doc(db, "contents", id),
      (snap) => setState({ data: snap.exists() ? ({ id: snap.id, ...snap.data() } as ContentItem) : null, loading: false, error: null }),
      (error) => setState({ data: null, loading: false, error }),
    );
  }, [id]);
  return state;
}

export function useProjectDoc(id: string | undefined) {
  const [p, setP] = React.useState<Project | null>(null);
  React.useEffect(() => {
    if (!id) return;
    const { db } = firebase();
    return onSnapshot(
      doc(db, "projects", id),
      (snap) => setP(snap.exists() ? ({ id: snap.id, ...snap.data() } as Project) : null),
      () => setP(null),
    );
  }, [id]);
  return p;
}

/** 콘텐츠 부분 업데이트(점 표기 경로 허용) */
export async function updateContent(profile: UserProfile, id: string, patch: Record<string, unknown>) {
  const { db } = firebase();
  await updateDoc(doc(db, "contents", id), { ...patch, updatedAt: serverTimestamp(), updatedBy: profile.uid });
}

/** 직접 촬영·제작한 이미지를 콘텐츠 이미지 목록에 추가 */
export async function addUploadedContentImage(profile: UserProfile, contentId: string, file: StoredFile, dims: { width: number; height: number }, target: string): Promise<ContentImage> {
  const record: ContentImage = {
    id: crypto.randomUUID(),
    path: file.path,
    url: file.url,
    kind: "upload",
    target,
    prompt: "",
    model: "",
    quality: "",
    size: `${dims.width}x${dims.height}`,
    width: dims.width,
    height: dims.height,
    costUsd: 0,
    createdAt: new Date().toISOString(),
    createdBy: profile.uid,
  };
  await updateContent(profile, contentId, { images: arrayUnion(record) });
  return record;
}

/** 홈페이지 게시자료용: 웹툰 원본(편집 문서 + 컷) 1회 조회 */
export async function loadContentOnce(id: string): Promise<ContentItem | null> {
  const { db } = firebase();
  const { getDoc } = await import("firebase/firestore");
  const snap = await getDoc(doc(db, "contents", id));
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as ContentItem) : null;
}

export async function loadEpisodeWithPanels(orgId: string, episodeId: string): Promise<{ ep: WebtoonEpisode; panels: WebtoonPanel[] } | null> {
  const { db } = firebase();
  const { getDoc } = await import("firebase/firestore");
  const snap = await getDoc(doc(db, "webtoonEpisodes", episodeId));
  if (!snap.exists()) return null;
  const ep = { id: snap.id, ...snap.data() } as WebtoonEpisode;
  const ps = await getDocs(query(collection(db, "webtoonPanels"), where("orgId", "==", orgId), where("episodeId", "==", episodeId)));
  const panels = ps.docs.map((d) => ({ id: d.id, ...d.data() }) as WebtoonPanel).sort((a, b) => a.order - b.order);
  return { ep, panels };
}

export async function recordPublished(profile: UserProfile, content: ContentItem, url: string) {
  const { db } = firebase();
  await updateContent(profile, content.id, { published: { url, at: new Date().toISOString(), by: profile.displayName } });
  await updateDoc(doc(db, "projects", content.projectId), { publishedUrl: url, publishedAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: profile.uid });
}
