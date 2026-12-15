import "server-only";
import { createHash } from "node:crypto";
import { XMLParser } from "fast-xml-parser";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebase-admin";
import { ApiError } from "./api";
import type { Session } from "./auth";
import { matchKeywords, normalizeUrl, titleSimilarity, todayIso, EMPTY_SOURCE, type SourceMeta } from "@/lib/domain/safety";

/* =====================================================================
 * 정보수집센터 서버 모듈: RSS/Atom 해석, 중복 제거(URL·제목 유사도), 관심 키워드 매칭
 * 수집은 사용자가 [지금 수집]을 눌렀을 때만 실행(예약 수집은 6단계)
 * ===================================================================== */

export interface FeedEntry {
  title: string;
  url: string;
  summary: string;
  publishedAt: string;
}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", parseTagValue: false, trimValues: true, isArray: (n) => n === "item" || n === "entry" || n === "link" });

function txt(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return txt(v[0]);
  if (typeof v === "object") return txt((v as Record<string, unknown>)["#text"]);
  return "";
}

export function stripHtml(s: string): string {
  return s
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export function toIsoDate(s: string): string {
  if (!s) return "";
  const compact = /^(\d{4})[.-]?(\d{2})[.-]?(\d{2})/.exec(s.trim());
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "" : todayIso(d);
}

export function parseFeed(xml: string, baseUrl: string): FeedEntry[] {
  let doc: Record<string, unknown>;
  try {
    doc = parser.parse(xml) as Record<string, unknown>;
  } catch {
    throw new ApiError(422, "FEED_INVALID", "RSS/Atom 피드 형식이 아닙니다.", "기관 홈페이지의 RSS 주소(…rss, …xml)를 확인하세요. 피드가 없는 자료는 [URL 등록]을 사용하세요.");
  }
  const abs = (u: string) => {
    try {
      return new URL(u, baseUrl).toString();
    } catch {
      return "";
    }
  };
  const rss = (doc.rss as Record<string, unknown> | undefined)?.channel as Record<string, unknown> | undefined;
  if (rss) {
    return ((rss.item as Record<string, unknown>[] | undefined) ?? []).map((it) => ({
      title: stripHtml(txt(it.title)).slice(0, 300),
      url: abs(txt(it.link) || txt(it.guid)),
      summary: stripHtml(txt(it.description)).slice(0, 600),
      publishedAt: toIsoDate(txt(it.pubDate) || txt(it["dc:date"])),
    }));
  }
  const feed = doc.feed as Record<string, unknown> | undefined;
  if (feed) {
    return ((feed.entry as Record<string, unknown>[] | undefined) ?? []).map((e) => {
      const links = (e.link as Record<string, unknown>[] | undefined) ?? [];
      const link = links.find((l) => !l["@rel"] || l["@rel"] === "alternate") ?? links[0];
      return {
        title: stripHtml(txt(e.title)).slice(0, 300),
        url: abs(String(link?.["@href"] ?? "")),
        summary: stripHtml(txt(e.summary) || txt(e.content)).slice(0, 600),
        publishedAt: toIsoDate(txt(e.published) || txt(e.updated)),
      };
    });
  }
  throw new ApiError(422, "FEED_INVALID", "RSS/Atom 피드 형식이 아닙니다.", "기관 홈페이지의 RSS 주소를 확인하세요.");
}

export function itemDocId(orgId: string, url: string): string {
  return createHash("sha256").update(`${orgId}|${normalizeUrl(url)}`).digest("hex").slice(0, 40);
}

export interface IngestInput {
  title: string;
  url: string;
  summary: string;
  body?: string;
  publishedAt: string;
  category: string;
  attachment?: unknown;
  sourceMeta: Partial<SourceMeta>;
}

/** 수집 자료 저장(같은 URL은 건너뜀, 제목이 매우 비슷하면 중복 표시) */
export async function ingestItems(session: Session, source: { id: string | null; name: string }, entries: IngestInput[]) {
  const db = adminDb();
  const profile = await db.collection("intelProfiles").doc(session.orgId).get();
  const keywords = ((profile.data()?.keywords as string[] | undefined) ?? []).slice(0, 50);
  const existing = await db.collection("collectedItems").where("orgId", "==", session.orgId).select("title", "deleted").limit(1000).get();
  const titles = existing.docs.filter((d) => !d.data().deleted).map((d) => ({ id: d.id, title: String(d.data().title ?? "") }));

  const seen = new Set<string>();
  let added = 0;
  let duplicates = 0;
  const ids: string[] = [];
  const valid = entries.filter((e) => e.title && e.url && /^https?:\/\//.test(e.url)).slice(0, 100);
  const refs = valid.map((e) => db.collection("collectedItems").doc(itemDocId(session.orgId, e.url)));
  const snaps = refs.length ? await db.getAll(...refs) : [];
  const batch = db.batch();
  valid.forEach((e, i) => {
    const ref = refs[i];
    if (snaps[i].exists || seen.has(ref.id)) {
      duplicates++;
      return;
    }
    seen.add(ref.id);
    const dup = titles.find((t) => titleSimilarity(t.title, e.title) >= 0.85);
    const src: SourceMeta = { ...EMPTY_SOURCE, ...e.sourceMeta, url: normalizeUrl(e.url), publishedAt: e.publishedAt || e.sourceMeta.publishedAt || "", collectedAt: todayIso(), status: "unverified" };
    batch.set(ref, {
      orgId: session.orgId,
      sourceId: source.id,
      sourceName: source.name,
      title: e.title,
      url: normalizeUrl(e.url),
      summary: e.summary,
      body: (e.body ?? "").slice(0, 20000),
      attachment: e.attachment ?? null,
      category: e.category || "other",
      source: src,
      matchedKeywords: matchKeywords(`${e.title} ${e.summary} ${e.body ?? ""}`, keywords),
      status: dup ? "ignored" : "new",
      duplicateOf: dup?.id ?? null,
      convertedTo: null,
      createdBy: session.uid,
      deleted: false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    titles.push({ id: ref.id, title: e.title });
    ids.push(ref.id);
    if (dup) duplicates++;
    else added++;
  });
  if (ids.length) await batch.commit();
  return { added, duplicates, ids, skipped: entries.length - valid.length };
}
