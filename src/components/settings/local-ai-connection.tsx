"use client";

import * as React from "react";
import { CheckCircle2, ListRestart, Loader2, PlugZap } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { notifyError, notifySuccess } from "@/lib/notify";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/native-select";
import { Badge } from "@/components/ui/badge";

interface Conn {
  available: boolean;
  baseUrl: string;
  apiKeyConfigured: boolean;
  textModel: string;
  imageModel: string;
  apiMode: "responses" | "chat";
}

/**
 * 로컬 설치판: 사내 AI 서비스(유진GPT 등) 연결을 화면에서 설정.
 * 입력한 API 키는 이 PC의 설정 파일(config.env)에만 저장되고 화면으로 다시 표시되지 않는다.
 */
export function LocalAiConnectionCard({ onSaved }: { onSaved: () => void }) {
  const [conn, setConn] = React.useState<Conn | null>(null);
  const [baseUrl, setBaseUrl] = React.useState("");
  const [apiKey, setApiKey] = React.useState("");
  const [apiMode, setApiMode] = React.useState<"responses" | "chat">("chat");
  const [textModel, setTextModel] = React.useState("");
  const [imageModel, setImageModel] = React.useState("");
  const [models, setModels] = React.useState<string[] | null>(null);
  const [busy, setBusy] = React.useState<"" | "models" | "save">("");

  const load = React.useCallback(() => {
    apiFetch<Conn>("/api/local/ai-connection")
      .then((c) => {
        setConn(c);
        setBaseUrl(c.baseUrl);
        setTextModel(c.textModel);
        setImageModel(c.imageModel);
        // 처음 설정: 주소가 있으면(사내·호환 서비스) Chat Completions, 없으면(OpenAI 공식) Responses를 제안
        setApiMode(c.apiKeyConfigured ? c.apiMode : c.baseUrl ? "chat" : "responses");
      })
      .catch((e) => notifyError(e, "AI 연결 정보 조회 실패"));
  }, []);
  React.useEffect(() => load(), [load]);

  if (!conn || !conn.available) return null;

  const loadModels = async () => {
    setBusy("models");
    try {
      const r = await apiFetch<{ models: string[] }>("/api/local/ai-connection/models", {
        method: "POST",
        body: JSON.stringify({ baseUrl: baseUrl.trim(), ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) }),
      });
      setModels(r.models);
      if (!r.models.length) notifyError(new Error("서비스가 모델 목록을 비워서 보냈습니다. 모델 이름을 직접 입력하세요."), "모델 없음");
      else {
        notifySuccess(`모델 ${r.models.length}개를 불러왔습니다. 사용할 모델을 고르세요.`);
        if (!textModel || !r.models.includes(textModel)) setTextModel(r.models[0]);
      }
    } catch (e) {
      notifyError(e, "모델 목록 불러오기 실패");
    } finally {
      setBusy("");
    }
  };

  const save = async () => {
    setBusy("save");
    try {
      const c = await apiFetch<Conn>("/api/local/ai-connection", {
        method: "PUT",
        body: JSON.stringify({ baseUrl: baseUrl.trim(), ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}), textModel: textModel.trim(), imageModel: imageModel.trim(), apiMode }),
      });
      setConn(c);
      setApiKey("");
      notifySuccess("AI 연결을 저장했습니다. 바로 적용되며, 아래 [연결 테스트]로 확인할 수 있습니다.");
      onSaved();
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy("");
    }
  };

  const modelOptions = (current: string, allowEmpty: boolean) => [
    ...(allowEmpty ? [{ value: "", label: "사용 안 함" }] : []),
    ...(current && !models?.includes(current) ? [{ value: current, label: current }] : []),
    ...(models ?? []).map((m) => ({ value: m, label: m })),
  ];

  return (
    <Card className="xl:col-span-2" data-testid="local-ai-connection">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <PlugZap className="size-5" /> AI 서비스 연결 (이 PC)
          {conn.apiKeyConfigured ? <Badge variant="success">키 설정됨</Badge> : <Badge variant="warning">미연결</Badge>}
        </CardTitle>
        <CardDescription>
          사내 AI 서비스(유진GPT 등) 또는 OpenAI 호환 서비스에 연결합니다. <b>API 키</b>(사내·호환 서비스는 <b>주소</b>도)를 넣고 [모델 목록 불러오기]로 모델을 고른 뒤 저장하세요.
          API 키는 이 PC의 설정 파일에만 저장되고 화면에 다시 표시되지 않습니다. 저장하면 다시 시작하지 않아도 바로 적용됩니다. 아래 [AI 모델]의 모델·호출 방식 칸을 비워 두거나 &lsquo;환경변수 따름&rsquo;으로 두면 여기 값이 적용됩니다.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <Field label="AI 서비스 주소" htmlFor="conn-url" hint={baseUrl.trim() ? "IT 담당자에게 받은 주소(보통 /v1로 끝남)" : "비우면 OpenAI 공식 서버(api.openai.com)로 연결합니다. OpenAI 키(sk-로 시작)는 비워 두세요."} className="sm:col-span-2">
          <Input id="conn-url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="비우면 OpenAI 공식 서버" autoComplete="off" spellCheck={false} onBlur={() => { if (!baseUrl.trim() && !conn.apiKeyConfigured) setApiMode("responses"); }} />
        </Field>
        <Field label="API 키" htmlFor="conn-key" hint={conn.apiKeyConfigured ? "이미 저장된 키가 있습니다. 바꿀 때만 입력하세요." : "발급받은 키를 붙여넣으세요. 채팅·메일 등 다른 곳에는 붙여넣지 마세요."} className="sm:col-span-2">
          <Input id="conn-key" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={conn.apiKeyConfigured ? "•••••••• (저장됨)" : "API 키"} autoComplete="new-password" spellCheck={false} />
        </Field>
        {keyWarning(apiKey, baseUrl) && <p className="sm:col-span-2 rounded-md bg-warning/15 p-2 text-xs" data-testid="conn-key-warning">{keyWarning(apiKey, baseUrl)}</p>}
        <Field label="API 호출 방식" htmlFor="conn-mode" hint={baseUrl.trim() ? "모르면 Chat Completions를 선택하세요(사내·호환 서비스 대부분이 지원)." : "OpenAI 공식 서버는 Responses API를 권장합니다."} className="sm:col-span-2">
          <NativeSelect id="conn-mode" value={apiMode} onChange={(e) => setApiMode(e.target.value as "responses" | "chat")} options={[{ value: "chat", label: "Chat Completions (/chat/completions)" }, { value: "responses", label: "Responses API (/responses)" }]} />
        </Field>
        <div className="sm:col-span-2">
          <Button variant="outline" onClick={loadModels} disabled={busy !== "" || (!apiKey.trim() && !conn.apiKeyConfigured)} data-testid="conn-load-models">
            {busy === "models" ? <Loader2 className="animate-spin" /> : <ListRestart />} 모델 목록 불러오기 (무료)
          </Button>
          <p className="mt-1 text-xs text-muted-foreground">서비스의 모델 목록만 조회하며 AI 생성 비용은 들지 않습니다. 목록 기능이 없는 서비스는 모델 이름을 직접 입력하세요.</p>
        </div>
        <Field label="텍스트 생성 모델" htmlFor="conn-text">
          {models?.length ? (
            <NativeSelect id="conn-text" value={textModel} onChange={(e) => setTextModel(e.target.value)} options={modelOptions(textModel, false)} />
          ) : (
            <Input id="conn-text" value={textModel} onChange={(e) => setTextModel(e.target.value)} placeholder="모델 이름" spellCheck={false} />
          )}
        </Field>
        <Field label="이미지 생성 모델 (지원 시)" htmlFor="conn-image" hint="이미지 기능이 없는 서비스면 비워 두세요.">
          {models?.length ? (
            <NativeSelect id="conn-image" value={imageModel} onChange={(e) => setImageModel(e.target.value)} options={modelOptions(imageModel, true)} />
          ) : (
            <Input id="conn-image" value={imageModel} onChange={(e) => setImageModel(e.target.value)} placeholder="비우면 사용 안 함" spellCheck={false} />
          )}
        </Field>
        <div className="sm:col-span-2">
          <Button onClick={save} disabled={busy !== "" || !textModel.trim() || (!apiKey.trim() && !conn.apiKeyConfigured)} data-testid="conn-save">
            {busy === "save" ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} 연결 저장
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** 키 모양으로 흔한 실수를 미리 안내(키 값은 화면 밖으로 보내지 않음) */
function keyWarning(apiKey: string, baseUrl: string): string | null {
  const k = apiKey.trim();
  if (!k || baseUrl.trim()) return null;
  if (k.startsWith("sk-ant-")) return "Anthropic(Claude) 키로 보입니다. 이 앱은 OpenAI 호환 API만 연결합니다. OpenAI 키이거나, 키를 발급한 서비스의 OpenAI 호환 주소가 필요합니다.";
  if (k.startsWith("AIza")) return "Google(Gemini) 키로 보입니다. OpenAI 키가 아니면 키를 발급한 서비스의 OpenAI 호환 주소를 입력해야 합니다.";
  // sk-or-v1-, sk-br-v1- 처럼 "sk-영문2자-v숫자-" 형식은 OpenAI가 아닌 중계(게이트웨이) 서비스의 키
  if (/^sk-[a-z]{2}-v\d+-/i.test(k)) return "OpenAI 키가 아니라 AI 중계(게이트웨이) 서비스의 키 형식입니다. 키를 발급한 곳에서 API 주소(Base URL)를 받아 입력해야 연결됩니다.";
  if (!k.startsWith("sk-")) return "OpenAI 키는 보통 sk-로 시작합니다. 다른 서비스의 키라면 그 서비스의 API 주소를 입력해야 연결됩니다.";
  return null;
}
