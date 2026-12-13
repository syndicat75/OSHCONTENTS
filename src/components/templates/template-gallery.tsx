"use client";

import * as React from "react";
import Link from "next/link";
import { Edit3, LayoutTemplate, Lock, Trash2 } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { deleteTemplate, renameTemplate, useTemplates } from "@/lib/data/templates";
import { notifyError, notifySuccess } from "@/lib/notify";
import { BUILTIN_TEMPLATES, buildFromBuiltin, DEFAULT_COLORS, fillSlots, SAMPLE_SLOTS } from "@/lib/design/templates";
import { buildGridLayout, WEBTOON_LAYOUTS } from "@/lib/webtoon/layout";
import { TEMPLATE_KINDS, type DesignTemplate, type TemplateKind } from "@/lib/domain/content";
import type { EditorDoc, WebtoonPanel } from "@/lib/domain/webtoon";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { DesignCanvas } from "@/components/design/design-canvas";

const CREATE_PATH: Record<TemplateKind, string> = { webtoon: "/webtoon?new=1", poster: "/poster?new=1", cardnews: "/cardnews?new=1", thumbnail: "/publishing?new=1" };

/** 5단계에서 제공할 템플릿(요청서 §20) */
const PLANNED = [
  { name: "안전보건교육 PPT", note: "5단계 · 교육자료 제작소" },
  { name: "TBM 자료", note: "5단계 · TBM 자료 제작소" },
  { name: "전자책 표지·본문", note: "5단계 · 전자책 제작소" },
];

function fakePanels(n: number): WebtoonPanel[] {
  return Array.from({ length: n }, (_, i) => ({ id: `sample${i}`, order: i, scene: "", dialogue: [{ speaker: "", text: i % 2 ? "안전모 착용!" : "" }], images: [], currentImageId: null }) as unknown as WebtoonPanel);
}

function Preview({ doc, width = 180, panels }: { doc: EditorDoc; width?: number; panels?: WebtoonPanel[] }) {
  const scale = Math.min(width / doc.width, 260 / doc.height);
  return (
    <div className="flex h-[264px] items-center justify-center overflow-hidden rounded border bg-muted/40">
      <div className="bg-white shadow-sm">
        <DesignCanvas doc={doc} panels={panels} scale={scale} />
      </div>
    </div>
  );
}

function builtinPreview(key: string, role?: string): EditorDoc {
  const t = BUILTIN_TEMPLATES.find((x) => x.key === key)!;
  return fillSlots(buildFromBuiltin(key, t.width, t.height, DEFAULT_COLORS, role), { ...SAMPLE_SLOTS, title: role === "body" ? "주요 위험요인" : SAMPLE_SLOTS.title });
}

export function TemplateGallery() {
  const { profile, can } = useSession();
  const { data: mine, loading } = useTemplates(profile.orgId);
  const [edit, setEdit] = React.useState<DesignTemplate | null>(null);
  const [del, setDel] = React.useState<DesignTemplate | null>(null);
  const canManage = (t: DesignTemplate) => t.ownerId === profile.uid || can("project.updateAny");
  const userTemplates = mine.filter((t) => !t.deleted);

  return (
    <div className="space-y-6">
      <PageHeader title="디자인 템플릿" description="웹툰·포스터·안내문·카드뉴스·썸네일 템플릿을 미리 보고 바로 제작을 시작하세요. 편집기에서 [템플릿으로 저장]하면 우리 회사 템플릿으로 재사용할 수 있습니다." />
      <Tabs defaultValue="poster">
        <TabsList>
          {TEMPLATE_KINDS.map((k) => (
            <TabsTrigger key={k.value} value={k.value} data-testid={`tpl-tab-${k.value}`}>
              {k.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {TEMPLATE_KINDS.map((k) => {
          const own = userTemplates.filter((t) => t.kind === k.value);
          return (
            <TabsContent key={k.value} value={k.value} className="space-y-6">
              <section>
                <h2 className="mb-2 text-sm font-semibold">기본 제공 템플릿</h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" data-testid={`builtin-${k.value}`}>
                  {k.value === "webtoon"
                    ? WEBTOON_LAYOUTS.map((l) => {
                        const panels = fakePanels(l.sample);
                        const doc = buildGridLayout({ basics: { title: "안전보건 웹툰", series: "", episodeNo: 1, format: "horizontal", basedOnRealAccident: false }, panels, columns: l.columns, footerText: "안전보건팀" });
                        return (
                          <Card key={l.key}>
                            <CardHeader className="pb-2">
                              <CardTitle className="text-sm">{l.label}</CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-2">
                              <Preview doc={doc} panels={panels} />
                              <p className="text-xs text-muted-foreground">웹툰 편집 단계의 [배치 템플릿]에서 선택합니다.</p>
                              <Button asChild size="sm" variant="outline" className="w-full">
                                <Link href={CREATE_PATH.webtoon}>새 웹툰 만들기</Link>
                              </Button>
                            </CardContent>
                          </Card>
                        );
                      })
                    : BUILTIN_TEMPLATES.filter((t) => t.kind === k.value).map((t) => (
                        <Card key={t.key} data-testid={`builtin-tpl-${t.key}`}>
                          <CardHeader className="pb-2">
                            <CardTitle className="text-sm">{t.name}</CardTitle>
                            <CardDescription className="text-xs">{t.description}</CardDescription>
                          </CardHeader>
                          <CardContent className="space-y-2">
                            <Preview doc={builtinPreview(t.key, t.kind === "cardnews" ? "cover" : undefined)} />
                            <Button asChild size="sm" className="w-full">
                              <Link href={`${CREATE_PATH[t.kind]}&template=${t.key}`}>이 템플릿으로 만들기</Link>
                            </Button>
                          </CardContent>
                        </Card>
                      ))}
                </div>
              </section>
              <section>
                <h2 className="mb-2 text-sm font-semibold">우리 회사 템플릿 ({own.length})</h2>
                {loading ? null : own.length === 0 ? (
                  <EmptyState icon={LayoutTemplate} title="저장한 템플릿이 없습니다." description="편집기 왼쪽 도구의 [템플릿으로 저장]을 누르면 현재 배치·색상·글꼴이 템플릿으로 저장됩니다(이미지·로고·컷 자리는 비움)." />
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" data-testid={`user-templates-${k.value}`}>
                    {own.map((t) => (
                      <Card key={t.id} data-testid="user-template">
                        <CardHeader className="pb-2">
                          <CardTitle className="flex items-center justify-between gap-2 text-sm">
                            <span className="truncate">{t.name}</span>
                            <Badge variant="secondary">사용 {t.usageCount ?? 0}</Badge>
                          </CardTitle>
                          <CardDescription className="line-clamp-2 text-xs">
                            {t.description || "설명 없음"} · {t.ownerName} · {t.doc.width}×{t.doc.height}
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-2">
                          <Preview doc={t.doc} />
                          <div className="flex gap-2">
                            {t.kind !== "webtoon" && t.kind !== "thumbnail" ? (
                              <Button asChild size="sm" className="flex-1">
                                <Link href={`${CREATE_PATH[t.kind]}&template=tpl:${t.id}`}>이 템플릿으로 만들기</Link>
                              </Button>
                            ) : (
                              <span className="flex-1 text-xs text-muted-foreground">{t.kind === "webtoon" ? "웹툰 편집 단계에서 선택" : "게시자료 썸네일 단계에서 선택"}</span>
                            )}
                            {canManage(t) ? (
                              <>
                                <Button size="icon" variant="ghost" aria-label="이름 변경" onClick={() => setEdit(t)} data-testid="tpl-edit">
                                  <Edit3 />
                                </Button>
                                <Button size="icon" variant="ghost" aria-label="삭제" onClick={() => setDel(t)} data-testid="tpl-delete">
                                  <Trash2 />
                                </Button>
                              </>
                            ) : (
                              <Lock className="size-4 self-center text-muted-foreground" aria-label="작성자·관리자만 수정" />
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
              </section>
            </TabsContent>
          );
        })}
      </Tabs>
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">개발 예정 템플릿</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {PLANNED.map((p) => (
            <Badge key={p.name} variant="outline">
              {p.name} · {p.note}
            </Badge>
          ))}
        </CardContent>
      </Card>
      {edit && <RenameDialog t={edit} onClose={() => setEdit(null)} />}
      <ConfirmDialog
        open={Boolean(del)}
        onOpenChange={(o) => !o && setDel(null)}
        title={`'${del?.name ?? ""}' 템플릿을 삭제할까요?`}
        description="삭제한 템플릿은 되돌릴 수 없습니다. 이 템플릿으로 이미 만든 콘텐츠는 영향을 받지 않습니다."
        confirmLabel="삭제"
        destructive
        onConfirm={async () => {
          try {
            await deleteTemplate(del!.id);
            notifySuccess("템플릿을 삭제했습니다.");
          } catch (e) {
            notifyError(e, "삭제 실패");
          }
        }}
      />
    </div>
  );
}

function RenameDialog({ t, onClose }: { t: DesignTemplate; onClose: () => void }) {
  const { profile } = useSession();
  const [name, setName] = React.useState(t.name);
  const [desc, setDesc] = React.useState(t.description);
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>템플릿 정보 수정</DialogTitle>
        </DialogHeader>
        <Field label="이름" htmlFor="tpl-rename" required>
          <Input id="tpl-rename" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="설명" htmlFor="tpl-redesc">
          <Textarea id="tpl-redesc" rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            취소
          </Button>
          <Button
            disabled={busy || !name.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                await renameTemplate(profile, t.id, name.trim(), desc.trim());
                notifySuccess("저장했습니다.");
                onClose();
              } catch (e) {
                notifyError(e, "저장 실패");
              } finally {
                setBusy(false);
              }
            }}
            data-testid="tpl-rename-save"
          >
            저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
