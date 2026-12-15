"use client";

import * as React from "react";
import { Activity, AlertTriangle, Bot, Coins, ImageUp, Info, Loader2, Save, ShieldCheck, Users } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useSettings } from "@/components/layout/settings-context";
import { apiFetch } from "@/lib/api-client";
import { uploadFile } from "@/lib/data/storage";
import { ROLES, ROLE_DESCRIPTIONS, ROLE_LABELS, type Role } from "@/lib/auth/roles";
import type { AppSettings } from "@/lib/domain/types";
import { notifyError, notifySuccess } from "@/lib/notify";
import { formatDate, formatUsd } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { localMode } from "@/lib/firebase/config";
import { LocalAiConnectionCard } from "@/components/settings/local-ai-connection";

export function SettingsView() {
  const { can } = useSession();
  const admin = can("settings.manage");
  return (
    <div>
      <PageHeader title="환경설정" description="서비스 정보, 사용자 권한, AI 모델과 비용 기준을 관리합니다. 설정 변경은 서버에서 권한을 다시 확인한 후 감사 로그에 기록됩니다." />
      <Tabs defaultValue="service">
        <TabsList className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="service"><Info /> 서비스 정보</TabsTrigger>
          <TabsTrigger value="users"><Users /> 사용자 및 권한</TabsTrigger>
          <TabsTrigger value="ai"><Bot /> AI 모델</TabsTrigger>
          <TabsTrigger value="cost"><Coins /> AI 비용 기준</TabsTrigger>
          <TabsTrigger value="system"><Activity /> 시스템 상태</TabsTrigger>
        </TabsList>
        <TabsContent value="service"><ServiceTab admin={admin} /></TabsContent>
        <TabsContent value="users">{can("users.manage") ? <UsersTab /> : <RoleMatrix />}</TabsContent>
        <TabsContent value="ai"><AiTab admin={admin} /></TabsContent>
        <TabsContent value="cost"><CostTab admin={admin} /></TabsContent>
        <TabsContent value="system"><SystemTab /></TabsContent>
      </Tabs>
    </div>
  );
}

async function putSettings(patch: Partial<AppSettings>) {
  return apiFetch<{ settings: AppSettings }>("/api/settings", { method: "PUT", json: patch });
}

function ReadOnlyNotice() {
  return <p className="mb-4 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">최고관리자만 변경할 수 있습니다. 현재 값은 열람만 가능합니다.</p>;
}

function ServiceTab({ admin }: { admin: boolean }) {
  const { settings, loaded } = useSettings();
  const { profile } = useSession();
  const [en, setEn] = React.useState(settings.serviceNameEn);
  const [ko, setKo] = React.useState(settings.serviceNameKo);
  const [file, setFile] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    // 설정 문서 로딩 후 폼 초기화
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEn(settings.serviceNameEn);
    setKo(settings.serviceNameKo);
  }, [settings.serviceNameEn, settings.serviceNameKo]);
  if (!loaded) return <Skeleton className="h-64" />;

  const save = async () => {
    setBusy(true);
    try {
      let logo = settings.logo;
      if (file) logo = await uploadFile(`orgs/${profile.orgId}/settings`, file, "image");
      await putSettings({ serviceNameEn: en, serviceNameKo: ko, logo });
      setFile(null);
      notifySuccess("서비스 정보를 저장했습니다.");
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>서비스 명칭 및 로고</CardTitle>
        <CardDescription>사이드바와 로그인 화면 상단에 표시되는 서비스 이름과 로고입니다.</CardDescription>
      </CardHeader>
      <CardContent>
        {!admin && <ReadOnlyNotice />}
        <fieldset disabled={!admin} className="grid max-w-2xl gap-4 sm:grid-cols-2">
          <Field label="영문명" htmlFor="s-en" required>
            <Input id="s-en" value={en} onChange={(e) => setEn(e.target.value)} maxLength={60} />
          </Field>
          <Field label="한글명" htmlFor="s-ko" required>
            <Input id="s-ko" value={ko} onChange={(e) => setKo(e.target.value)} maxLength={60} />
          </Field>
          <Field label="서비스 로고" htmlFor="s-logo" hint={file ? file.name : settings.logo ? `현재: ${settings.logo.name}` : "기본 아이콘 사용 중"} className="sm:col-span-2">
            <label className="flex h-9 w-fit cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 text-sm text-muted-foreground hover:bg-accent">
              <ImageUp className="size-4" /> 로고 파일 선택
              <input id="s-logo" type="file" className="sr-only" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
          </Field>
        </fieldset>
        {admin && (
          <div className="mt-6 flex gap-2">
            <Button onClick={save} disabled={busy} data-testid="save-service">
              {busy ? <Loader2 className="animate-spin" /> : <Save />} 저장
            </Button>
            {settings.logo && (
              <Button variant="outline" disabled={busy} onClick={async () => {
                try { await putSettings({ logo: null }); notifySuccess("기본 아이콘으로 되돌렸습니다."); } catch (e) { notifyError(e); }
              }}>
                로고 제거
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

interface AdminUser {
  uid: string;
  email: string;
  displayName: string;
  role: Role;
  disabled: boolean;
  createdAt: string | null;
  lastLoginAt: string | null;
}

function UsersTab() {
  const { profile } = useSession();
  const [users, setUsers] = React.useState<AdminUser[] | null>(null);
  const [pending, setPending] = React.useState<{ uid: string; role?: Role; disabled?: boolean; label: string } | null>(null);

  const load = React.useCallback(async () => {
    try {
      const r = await apiFetch<{ users: AdminUser[] }>("/api/admin/users");
      setUsers(r.users.sort((a, b) => a.email.localeCompare(b.email)));
    } catch (e) {
      notifyError(e, "사용자 목록 조회 실패");
      setUsers([]);
    }
  }, []);
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
      <Card>
        <CardHeader>
          <CardTitle>사용자</CardTitle>
          <CardDescription>신규 가입자는 &lsquo;일반 열람자&rsquo;로 시작합니다. 역할 변경은 서버에서 검증되고 감사 로그에 기록됩니다.</CardDescription>
        </CardHeader>
        <CardContent>
          {users === null ? (
            <Skeleton className="h-40" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="user-table">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="py-2 pr-3 font-medium">사용자</th>
                    <th className="py-2 pr-3 font-medium">역할</th>
                    <th className="py-2 pr-3 font-medium">최근 로그인</th>
                    <th className="py-2 font-medium">상태</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.uid} className="border-b last:border-0">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium">{u.displayName}</div>
                        <div className="text-xs text-muted-foreground">{u.email}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <NativeSelect
                          className="w-36"
                          aria-label={`${u.email} 역할`}
                          value={u.role}
                          disabled={u.uid === profile.uid}
                          options={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                          onChange={(e) => setPending({ uid: u.uid, role: e.target.value as Role, label: `${u.email}의 역할을 '${ROLE_LABELS[e.target.value as Role]}'(으)로 변경` })}
                        />
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-muted-foreground">{formatDate(u.lastLoginAt, true)}</td>
                      <td className="py-2.5">
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={!u.disabled}
                            disabled={u.uid === profile.uid}
                            aria-label={`${u.email} 활성화`}
                            onCheckedChange={(on) => setPending({ uid: u.uid, disabled: !on, label: `${u.email} 계정을 ${on ? "활성화" : "비활성화"}` })}
                          />
                          <span className="text-xs">{u.disabled ? "비활성" : "활성"}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
      <RoleMatrix />
      <ConfirmDialog
        open={Boolean(pending)}
        onOpenChange={(o) => !o && setPending(null)}
        title="권한을 변경할까요?"
        description={`${pending?.label}합니다.`}
        confirmLabel="변경"
        onConfirm={async () => {
          if (!pending) return;
          try {
            await apiFetch("/api/admin/users", { method: "PATCH", json: { uid: pending.uid, role: pending.role, disabled: pending.disabled } });
            notifySuccess("변경했습니다.");
            await load();
          } catch (e) {
            notifyError(e, "변경 실패");
          }
        }}
      />
    </div>
  );
}

function RoleMatrix() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><ShieldCheck className="size-4" /> 역할별 권한</CardTitle>
        <CardDescription>권한은 화면 표시뿐 아니라 서버 API와 Firebase Security Rules에서 강제됩니다.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-3 text-sm">
          {ROLES.map((r) => (
            <li key={r}>
              <Badge variant={r === "superAdmin" ? "warning" : "secondary"}>{ROLE_LABELS[r]}</Badge>
              <p className="mt-1 text-muted-foreground">{ROLE_DESCRIPTIONS[r]}</p>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

interface AiStatus {
  openaiConfigured: boolean;
  models: { textModel: string; imageModel: string };
  api?: { apiMode: "responses" | "chat"; chatJsonMode: "json_schema" | "json_object" | "prompt"; baseUrlConfigured: boolean };
  spentUsd: number;
  limitUsd: number;
  level: "ok" | "warn" | "exceeded";
  pricingVerified: boolean;
}

interface EnvAi { textModel: string; imageModel: string; apiMode?: "responses" | "chat"; chatJsonMode?: "json_schema" | "json_object" | "prompt" }

const API_MODE_LABEL = { responses: "Responses API (/responses)", chat: "Chat Completions (/chat/completions)" } as const;
const JSON_MODE_LABEL = { json_schema: "JSON 스키마 (response_format json_schema)", json_object: "JSON 모드 (json_object + 지시문에 스키마)", prompt: "지시문만 (응답 형식 지정 안 함)" } as const;

function AiTab({ admin }: { admin: boolean }) {
  const { settings, loaded } = useSettings();
  const [ai, setAi] = React.useState(settings.ai);
  const [env, setEnv] = React.useState<EnvAi | null>(null);
  const [status, setStatus] = React.useState<AiStatus | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [confirmTest, setConfirmTest] = React.useState(false);
  const [testResult, setTestResult] = React.useState<string | null>(null);

  const loadStatus = React.useCallback(() => {
    apiFetch<AiStatus>("/api/ai/status").then(setStatus).catch((e) => notifyError(e, "AI 상태 조회 실패"));
  }, []);

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAi(settings.ai);
  }, [settings.ai]);
  const loadEnv = React.useCallback(() => {
    apiFetch<{ env: EnvAi }>("/api/settings").then((r) => setEnv(r.env)).catch((e) => notifyError(e, "환경변수 값 조회 실패"));
  }, []);
  React.useEffect(() => {
    loadEnv();
    loadStatus();
  }, [loadEnv, loadStatus]);

  if (!loaded) return <Skeleton className="h-64" />;

  const save = async () => {
    setBusy(true);
    try {
      await putSettings({ ai });
      notifySuccess("AI 모델 설정을 저장했습니다.");
      loadStatus();
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
      {localMode && admin && <LocalAiConnectionCard onSaved={() => { loadEnv(); loadStatus(); }} />}
      <Card>
        <CardHeader>
          <CardTitle>AI 모델</CardTitle>
          <CardDescription>
            모델명은 소스코드에 고정하지 않습니다. 여기서 지정하면 우선 적용되고, 비워두면 서버 환경변수(OPENAI_TEXT_MODEL / OPENAI_IMAGE_MODEL)를 사용합니다. 모델명은 OpenAI 공식 문서에서 현재 지원 여부를 확인하세요.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!admin && <ReadOnlyNotice />}
          <fieldset disabled={!admin} className="grid max-w-2xl gap-4 sm:grid-cols-2">
            <Field label="텍스트(문서·스토리) 생성 모델" htmlFor="ai-text" hint={`환경변수 값: ${env?.textModel || "미설정"}`}>
              <Input id="ai-text" value={ai.textModel} onChange={(e) => setAi({ ...ai, textModel: e.target.value.trim() })} placeholder="비우면 환경변수 사용" />
            </Field>
            <Field label="이미지 생성·수정 모델" htmlFor="ai-image" hint={`환경변수 값: ${env?.imageModel || "미설정"}`}>
              <Input id="ai-image" value={ai.imageModel} onChange={(e) => setAi({ ...ai, imageModel: e.target.value.trim() })} placeholder="비우면 환경변수 사용" />
            </Field>
            <Field label="API 호출 방식" htmlFor="ai-api" hint={`환경변수 값(OPENAI_API_MODE): ${env?.apiMode ? API_MODE_LABEL[env.apiMode] : "-"}. 사내 AI 서비스가 /chat/completions만 지원하면 Chat Completions를 선택하세요.`}>
              <NativeSelect id="ai-api" data-testid="ai-api-mode" value={ai.apiMode ?? ""} onChange={(e) => setAi({ ...ai, apiMode: e.target.value as typeof ai.apiMode })} options={[{ value: "", label: "환경변수 따름" }, { value: "responses", label: API_MODE_LABEL.responses }, { value: "chat", label: API_MODE_LABEL.chat }]} />
            </Field>
            <Field label="JSON 출력 방식 (Chat Completions)" htmlFor="ai-json" hint={`환경변수 값(OPENAI_CHAT_JSON_MODE): ${env?.chatJsonMode ? JSON_MODE_LABEL[env.chatJsonMode] : "-"}. 구조화 출력 오류(400)가 나면 JSON 모드 또는 지시문만으로 바꾸세요.`}>
              <NativeSelect id="ai-json" data-testid="ai-json-mode" value={ai.chatJsonMode ?? ""} onChange={(e) => setAi({ ...ai, chatJsonMode: e.target.value as typeof ai.chatJsonMode })} options={[{ value: "", label: "환경변수 따름" }, { value: "json_schema", label: JSON_MODE_LABEL.json_schema }, { value: "json_object", label: JSON_MODE_LABEL.json_object }, { value: "prompt", label: JSON_MODE_LABEL.prompt }]} />
            </Field>
            <Field label="기본 이미지 품질" htmlFor="ai-q">
              <NativeSelect id="ai-q" value={ai.defaultImageQuality} onChange={(e) => setAi({ ...ai, defaultImageQuality: e.target.value as typeof ai.defaultImageQuality })} options={[{ value: "low", label: "낮음 (저비용)" }, { value: "medium", label: "보통" }, { value: "high", label: "높음 (고비용)" }]} />
            </Field>
            <Field label="기본 이미지 해상도" htmlFor="ai-s">
              <NativeSelect id="ai-s" value={ai.defaultImageSize} onChange={(e) => setAi({ ...ai, defaultImageSize: e.target.value as typeof ai.defaultImageSize })} options={[{ value: "1024x1024", label: "1024×1024 (정사각)" }, { value: "1024x1536", label: "1024×1536 (세로)" }, { value: "1536x1024", label: "1536×1024 (가로)" }]} />
            </Field>
          </fieldset>
          {admin && (
            <Button className="mt-6" onClick={save} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Save />} 저장
            </Button>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>연결 상태</CardTitle>
          <CardDescription>API Key 값은 서버에만 저장되며 화면에 표시되지 않습니다.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {!status ? (
            <Skeleton className="h-24" />
          ) : (
            <>
              <div className="flex items-center justify-between">
                <span>OpenAI API Key</span>
                {status.openaiConfigured ? <Badge variant="success">설정됨</Badge> : <Badge variant="destructive">미설정</Badge>}
              </div>
              {status.api && (
                <div className="flex items-center justify-between">
                  <span>적용 API 방식</span>
                  <span className="text-xs" data-testid="ai-api-mode-applied">{status.api.apiMode === "chat" ? "Chat Completions" : "Responses"}{status.api.baseUrlConfigured ? " · 사용자 지정 주소" : " · OpenAI 기본 주소"}</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span>적용 텍스트 모델</span>
                <span className="font-mono text-xs">{status.models.textModel || "미설정"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>적용 이미지 모델</span>
                <span className="font-mono text-xs">{status.models.imageModel || "미설정"}</span>
              </div>
              {!status.openaiConfigured && (
                <p className="rounded-md bg-warning/15 p-2 text-xs">
                  {localMode
                    ? "AI 서비스 키가 설정되지 않아 AI 기능이 동작하지 않습니다. 위의 [AI 서비스 연결 (이 PC)]에서 주소와 API 키를 입력하고 저장하세요."
                    : "OPENAI_API_KEY 서버 환경변수가 없어 AI 기능이 동작하지 않습니다. 설정 방법은 README.md의 ‘AI 서비스 설정’을 참고하세요."}
                </p>
              )}
              {admin && (
                <Button variant="outline" size="sm" disabled={!status.openaiConfigured || !status.models.textModel} onClick={() => setConfirmTest(true)} data-testid="ai-test">
                  연결 테스트 (유료 호출 1회)
                </Button>
              )}
              {testResult && <p className="rounded-md bg-muted p-2 text-xs">{testResult}</p>}
            </>
          )}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={confirmTest}
        onOpenChange={setConfirmTest}
        title="AI 연결 테스트를 실행할까요?"
        description="짧은 텍스트 생성 요청 1회가 실행되며 소액의 API 비용이 발생합니다. 사용량은 AI 사용량 기록에 남습니다."
        confirmLabel="실행"
        onConfirm={async () => {
          try {
            const r = await apiFetch<{ text: string; model: string; estimatedCostUsd: number; cached: boolean }>("/api/ai/test", { method: "POST", json: { confirm: true } });
            setTestResult(`${r.cached ? "[최근 동일 요청 결과 재사용 · 추가 비용 없음] " : ""}${r.model}: "${r.text}" · 예상 비용 ${formatUsd(r.estimatedCostUsd)}`);
            loadStatus();
          } catch (e) {
            notifyError(e, "연결 테스트 실패");
          }
        }}
      />
    </div>
  );
}

function CostTab({ admin }: { admin: boolean }) {
  const { settings, loaded } = useSettings();
  const [cost, setCost] = React.useState(settings.cost);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCost(settings.cost);
  }, [settings.cost]);
  if (!loaded) return <Skeleton className="h-64" />;

  const num = (v: string) => (v === "" ? 0 : Number(v));
  const save = async () => {
    setBusy(true);
    try {
      await putSettings({ cost });
      notifySuccess("비용 기준을 저장했습니다.");
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy(false);
    }
  };

  const qualities = ["low", "medium", "high"] as const;
  const sizes = ["1024x1024", "1024x1536", "1536x1024"] as const;

  return (
    <Card>
      <CardHeader>
        <CardTitle>AI 비용 기준 및 월 한도</CardTitle>
        <CardDescription>화면에 표시되는 비용은 아래 단가로 계산한 &lsquo;예상 비용&rsquo;이며 실제 청구액은 OpenAI 대시보드 기준입니다.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {!admin && <ReadOnlyNotice />}
        {!cost.pricingVerified && (
          <div className="flex gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
            <AlertTriangle className="size-4 shrink-0 text-warning" />
            <div>
              <p className="font-medium">단가 미검증</p>
              <p className="text-muted-foreground">{cost.pricingNote}</p>
            </div>
          </div>
        )}
        <fieldset disabled={!admin} className="flex flex-col gap-6">
          <div className="grid max-w-3xl gap-4 sm:grid-cols-3">
            <Field label="월 비용 한도 (USD)" htmlFor="c-limit">
              <Input id="c-limit" type="number" min={0} step="1" value={cost.monthlyLimitUsd} onChange={(e) => setCost({ ...cost, monthlyLimitUsd: num(e.target.value) })} />
            </Field>
            <Field label="경고 기준 (%)" htmlFor="c-warn">
              <Input id="c-warn" type="number" min={10} max={100} value={Math.round(cost.warnRatio * 100)} onChange={(e) => setCost({ ...cost, warnRatio: num(e.target.value) / 100 })} />
            </Field>
            <div className="flex items-center gap-2 pt-6">
              <Switch id="c-block" checked={cost.blockOnExceed} onCheckedChange={(v) => setCost({ ...cost, blockOnExceed: v })} />
              <label htmlFor="c-block" className="text-sm">한도 초과 시 신규 생성 차단</label>
            </div>
          </div>
          <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
            <Field label="텍스트 입력 단가 (USD / 100만 토큰)" htmlFor="c-tin">
              <Input id="c-tin" type="number" min={0} step="0.001" value={cost.pricing.textInputPerMTok} onChange={(e) => setCost({ ...cost, pricing: { ...cost.pricing, textInputPerMTok: num(e.target.value) } })} />
            </Field>
            <Field label="텍스트 출력 단가 (USD / 100만 토큰)" htmlFor="c-tout">
              <Input id="c-tout" type="number" min={0} step="0.001" value={cost.pricing.textOutputPerMTok} onChange={(e) => setCost({ ...cost, pricing: { ...cost.pricing, textOutputPerMTok: num(e.target.value) } })} />
            </Field>
          </div>
          <div className="max-w-3xl overflow-x-auto">
            <p className="mb-2 text-sm font-medium">이미지 1장당 단가 (USD)</p>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="py-1 pr-2 font-medium">품질 \ 해상도</th>
                  {sizes.map((s) => (
                    <th key={s} className="py-1 pr-2 font-medium">{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {qualities.map((q) => (
                  <tr key={q}>
                    <td className="py-1 pr-2">{q === "low" ? "낮음" : q === "medium" ? "보통" : "높음"}</td>
                    {sizes.map((s) => (
                      <td key={s} className="py-1 pr-2">
                        <Input
                          type="number"
                          min={0}
                          step="0.001"
                          aria-label={`${q} ${s} 단가`}
                          value={cost.pricing.image[q][s]}
                          onChange={(e) =>
                            setCost({
                              ...cost,
                              pricing: { ...cost.pricing, image: { ...cost.pricing.image, [q]: { ...cost.pricing.image[q], [s]: num(e.target.value) } } },
                            })
                          }
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="c-verified" checked={cost.pricingVerified} onCheckedChange={(v) => setCost({ ...cost, pricingVerified: v })} />
            <label htmlFor="c-verified" className="text-sm">OpenAI 공식 요금표를 확인하고 단가를 입력했습니다.</label>
          </div>
        </fieldset>
        {admin && (
          <Button className="w-fit" onClick={save} disabled={busy} data-testid="save-cost">
            {busy ? <Loader2 className="animate-spin" /> : <Save />} 저장
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

interface Health {
  emulator: boolean;
  firebaseClient: { configured: boolean; missing: string[] };
  firebaseAdmin: { configured: boolean; missing: string[] };
  openai: { configured: boolean; textModelEnv: boolean; imageModelEnv: boolean };
  initialAdminsConfigured: boolean;
}

function SystemTab() {
  const [h, setH] = React.useState<Health | null>(null);
  React.useEffect(() => {
    fetch("/api/health").then((r) => r.json()).then(setH).catch(() => setH(null));
  }, []);
  const row = (label: string, ok: boolean, detail?: string) => (
    <li className="flex items-center justify-between gap-3 py-2">
      <span>
        {label}
        {detail && <span className="ml-2 text-xs text-muted-foreground">{detail}</span>}
      </span>
      {ok ? <Badge variant="success">정상</Badge> : <Badge variant="destructive">설정 필요</Badge>}
    </li>
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>시스템 설정 상태</CardTitle>
        <CardDescription>민감한 값은 표시하지 않고 설정 여부만 확인합니다.</CardDescription>
      </CardHeader>
      <CardContent>
        {!h ? (
          <Skeleton className="h-40" />
        ) : (
          <ul className="max-w-2xl divide-y text-sm">
            {h.emulator && <li className="py-2 text-warning">Firebase 에뮬레이터 모드로 실행 중입니다(개발·테스트 전용).</li>}
            {row("Firebase 웹 앱 설정", h.firebaseClient.configured, h.firebaseClient.missing.join(", "))}
            {row("Firebase Admin(서버) 설정", h.firebaseAdmin.configured, h.firebaseAdmin.missing.join(", "))}
            {row("OpenAI API Key", h.openai.configured)}
            {row("텍스트 모델 환경변수", h.openai.textModelEnv, "관리자 설정으로 대체 가능")}
            {row("이미지 모델 환경변수", h.openai.imageModelEnv, "관리자 설정으로 대체 가능")}
            {row("초기 최고관리자 이메일", h.initialAdminsConfigured, "INITIAL_SUPER_ADMIN_EMAILS")}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
