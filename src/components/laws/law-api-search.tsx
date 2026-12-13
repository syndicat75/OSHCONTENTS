"use client";

import * as React from "react";
import { Download, Loader2, Search, Settings2 } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { notifyError, notifySuccess } from "@/lib/notify";
import { INDUSTRIES } from "@/lib/domain/constants";
import { OBLIGATIONS, type Obligation } from "@/lib/domain/safety";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

interface Hit {
  mst: string;
  lawId: string;
  name: string;
  kind: string;
  ministry: string;
  promulgatedAt: string;
  effectiveAt: string;
  revisionType: string;
  current: boolean;
}
interface LawView {
  mst: string;
  name: string;
  effectiveAt: string;
  promulgatedAt: string;
  articles: { label: string; title: string; effectiveAt: string; preview: string }[];
}

/** 국가법령정보센터 Open API 검색 → 조문 선택 → 원문 그대로 등록(검증 완료) */
export function LawApiSearch({ canImport }: { canImport: boolean }) {
  const [configured, setConfigured] = React.useState<boolean | null>(null);
  const [q, setQ] = React.useState("산업안전보건");
  const [hits, setHits] = React.useState<Hit[] | null>(null);
  const [law, setLaw] = React.useState<LawView | null>(null);
  const [filter, setFilter] = React.useState("");
  const [picked, setPicked] = React.useState<string[]>([]);
  const [obligation, setObligation] = React.useState<Obligation>("mandatory");
  const [industry, setIndustry] = React.useState("");
  const [busy, setBusy] = React.useState<"search" | "law" | "import" | null>(null);

  React.useEffect(() => {
    apiFetch<{ configured: boolean }>("/api/laws/search?status=1")
      .then((r) => setConfigured(r.configured))
      .catch(() => setConfigured(false));
  }, []);

  const search = async () => {
    setBusy("search");
    setLaw(null);
    try {
      const r = await apiFetch<{ hits: Hit[]; total: number }>(`/api/laws/search?q=${encodeURIComponent(q)}`);
      setHits(r.hits);
    } catch (e) {
      notifyError(e, "법령 검색 실패");
    } finally {
      setBusy(null);
    }
  };

  const open = async (h: Hit) => {
    setBusy("law");
    setPicked([]);
    try {
      const r = await apiFetch<{ law: LawView }>(`/api/laws/law?mst=${h.mst}`);
      setLaw(r.law);
    } catch (e) {
      notifyError(e, "법령 본문 불러오기 실패");
    } finally {
      setBusy(null);
    }
  };

  const importArticles = async () => {
    if (!law) return;
    setBusy("import");
    try {
      const r = await apiFetch<{ created: string[]; skipped: { article: string }[]; missing: string[] }>("/api/laws/import", {
        method: "POST",
        json: { mst: law.mst, articles: picked, obligation, industries: industry ? [industry] : [], keywords: [] },
      });
      notifySuccess(`${r.created.length}개 조문을 등록했습니다.`, r.skipped.length ? `이미 등록된 ${r.skipped.length}개 조문은 건너뛰었습니다.` : "국가법령정보센터 원문 그대로 저장되어 '검증 완료'로 표시됩니다.");
      setPicked([]);
    } catch (e) {
      notifyError(e, "법령 등록 실패");
    } finally {
      setBusy(null);
    }
  };

  if (configured === null) return null;
  if (!configured)
    return (
      <Card className="border-dashed" data-testid="law-api-setup">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Settings2 className="size-4" /> 국가법령정보센터 Open API 설정 필요
          </CardTitle>
          <CardDescription>
            법령 검색·원문 가져오기·개정사항 자동 확인을 쓰려면 open.law.go.kr에서 OPEN API 사용을 신청한 뒤, 서버 환경변수 <code>LAW_API_OC</code>에 발급 ID를 입력하세요(신청 시 서버
            도메인·IP 등록 필요). 설정 전에는 [법령 직접 등록]으로 원문과 URL을 입력할 수 있습니다.
          </CardDescription>
        </CardHeader>
      </Card>
    );

  const arts = law?.articles.filter((a) => !filter || `${a.label} ${a.title} ${a.preview}`.includes(filter)) ?? [];
  return (
    <Card data-testid="law-api">
      <CardHeader>
        <CardTitle className="text-base">국가법령정보센터에서 가져오기</CardTitle>
        <CardDescription>공식 Open API로 현행 법령을 검색하고, 필요한 조문만 원문 그대로 등록합니다.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <Input value={q} onChange={(e) => setQ(e.target.value)} aria-label="법령명 검색어" placeholder="예: 산업안전보건기준" />
          <Button type="submit" variant="outline" disabled={busy === "search" || q.trim().length < 2} data-testid="law-search">
            {busy === "search" ? <Loader2 className="animate-spin" /> : <Search />} 검색
          </Button>
        </form>
        {hits && !law && (
          <ul className="max-h-72 space-y-1 overflow-auto" data-testid="law-hits">
            {!hits.length && <li className="text-sm text-muted-foreground">검색 결과가 없습니다.</li>}
            {hits.map((h) => (
              <li key={h.mst}>
                <button type="button" className="w-full rounded-md border p-2 text-left text-sm hover:bg-accent" onClick={() => open(h)} data-testid="law-hit">
                  <span className="font-medium">{h.name}</span> <Badge variant="outline">{h.kind}</Badge> {!h.current && <Badge variant="warning">연혁</Badge>}
                  <span className="block text-xs text-muted-foreground">
                    {h.ministry} · 공포 {h.promulgatedAt} · 시행 {h.effectiveAt} · {h.revisionType}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {busy === "law" && <Loader2 className="size-4 animate-spin" />}
        {law && (
          <div className="space-y-2" data-testid="law-articles">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">
                {law.name} <span className="text-xs text-muted-foreground">시행 {law.effectiveAt}</span>
              </p>
              <Button size="sm" variant="ghost" onClick={() => setLaw(null)}>
                다른 법령
              </Button>
            </div>
            <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="조문 번호·제목·내용으로 찾기(예: 추락)" aria-label="조문 찾기" />
            <ul className="max-h-80 space-y-1 overflow-auto">
              {arts.slice(0, 300).map((a) => (
                <li key={a.label}>
                  <label className="flex gap-2 rounded-md border p-2 text-sm hover:bg-accent">
                    <input type="checkbox" checked={picked.includes(a.label)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, a.label] : p.filter((x) => x !== a.label)).slice(0, 30))} data-testid="law-article-check" />
                    <span>
                      <b>
                        {a.label}
                        {a.title && `(${a.title})`}
                      </b>
                      <span className="block text-xs text-muted-foreground">{a.preview}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            {canImport && (
              <div className="flex flex-wrap items-center gap-2">
                <NativeSelect className="w-36" value={obligation} onChange={(e) => setObligation(e.target.value as Obligation)} options={OBLIGATIONS} aria-label="의무·권고 구분" />
                <NativeSelect className="w-40" value={industry} onChange={(e) => setIndustry(e.target.value)} options={INDUSTRIES} placeholder="업종(선택)" aria-label="관련 업종" />
                <Button onClick={importArticles} disabled={!picked.length || busy === "import"} data-testid="law-import">
                  {busy === "import" ? <Loader2 className="animate-spin" /> : <Download />} 선택한 {picked.length}개 조문 등록
                </Button>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
