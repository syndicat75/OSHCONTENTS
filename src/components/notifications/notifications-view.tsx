"use client";

import * as React from "react";
import Link from "next/link";
import { Bell, BellOff, BellRing, CheckCheck, Loader2, Send, Smartphone } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { apiFetch } from "@/lib/api-client";
import { markNotificationRead, useNotifications } from "@/lib/data/calendar";
import { currentSubscription, detectPushSupport, disablePush, enablePush, type PushSupport } from "@/lib/push-client";
import { notifyError, notifySuccess } from "@/lib/notify";
import { formatDate } from "@/lib/utils";
import { NOTIFICATION_KINDS } from "@/lib/domain/operations";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState } from "@/components/ui/empty-state";

function PushSettings() {
  const [support, setSupport] = React.useState<PushSupport | null>(null);
  const [server, setServer] = React.useState<{ configured: boolean } | null>(null);
  const [subscribed, setSubscribed] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    const sub = await currentSubscription().catch(() => null);
    setSupport(detectPushSupport());
    setSubscribed(Boolean(sub));
  }, []);

  React.useEffect(() => {
    let alive = true;
    void currentSubscription()
      .catch(() => null)
      .then((sub) => {
        if (!alive) return;
        setSupport(detectPushSupport());
        setSubscribed(Boolean(sub));
      });
    apiFetch<{ configured: boolean }>("/api/push/config").then((c) => alive && setServer(c)).catch(() => alive && setServer({ configured: false }));
    return () => {
      alive = false;
    };
  }, []);

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      notifyError(e, "알림 설정 실패");
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  return (
    <Card data-testid="push-settings">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Smartphone className="size-4" /> 이 기기 알림(Web Push)</CardTitle>
        <CardDescription>PC 브라우저·모바일 PWA에서 앱을 닫아도 일정·예약 작업·검토 요청 알림을 받습니다. 앱 안 알림(이 화면·상단 종 아이콘)은 설정과 관계없이 항상 기록됩니다.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex flex-wrap gap-2" data-testid="push-status">
          <Badge variant={server?.configured ? "success" : "warning"}>{server == null ? "서버 확인 중" : server.configured ? "서버 VAPID 키 설정됨" : "서버 VAPID 키 미설정"}</Badge>
          <Badge variant={support?.supported ? "success" : "outline"}>{support?.supported ? "이 브라우저 지원" : "이 브라우저 미지원"}</Badge>
          {support?.supported && <Badge variant={support.permission === "granted" ? "success" : support.permission === "denied" ? "destructive" : "secondary"}>권한: {support.permission === "granted" ? "허용" : support.permission === "denied" ? "차단" : "미결정"}</Badge>}
          <Badge variant={subscribed ? "success" : "secondary"}>{subscribed ? "이 기기 알림 켜짐" : "이 기기 알림 꺼짐"}</Badge>
        </div>
        {server && !server.configured && <p className="text-xs text-muted-foreground">관리자가 서버 환경변수 VAPID_PUBLIC_KEY·VAPID_PRIVATE_KEY·VAPID_SUBJECT를 설정해야 기기 알림을 켤 수 있습니다(README ‘알림 설정’).</p>}
        {support && !support.supported && <p className="text-xs text-muted-foreground">{support.reason}</p>}
        {support?.permission === "denied" && <p className="text-xs text-destructive">브라우저에서 알림이 차단되어 있습니다. 주소창의 사이트 정보 → 알림을 ‘허용’으로 바꾼 뒤 다시 시도하세요.</p>}
        <div className="flex flex-wrap gap-2">
          {!subscribed ? (
            <Button size="sm" disabled={!support?.supported || !server?.configured || Boolean(busy)} onClick={() => act("on", async () => { await enablePush(); notifySuccess("이 기기에서 알림을 받습니다."); })} data-testid="push-enable">
              {busy === "on" ? <Loader2 className="animate-spin" /> : <BellRing />} 이 기기 알림 켜기
            </Button>
          ) : (
            <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => act("off", async () => { await disablePush(); notifySuccess("이 기기 알림을 껐습니다."); })} data-testid="push-disable">
              <BellOff /> 이 기기 알림 끄기
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={!server?.configured || Boolean(busy)}
            onClick={() =>
              act("test", async () => {
                const r = await apiFetch<{ push: { sent: number; failed: number } }>("/api/push/test", { method: "POST" });
                notifySuccess(`테스트 알림 발송: 성공 ${r.push.sent}대 · 실패 ${r.push.failed}대`, r.push.sent === 0 ? "등록된 기기가 없으면 앱 안 알림만 기록됩니다." : undefined);
              })
            }
            data-testid="push-test"
          >
            <Send /> 테스트 알림 보내기
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function NotificationsView() {
  const { profile } = useSession();
  const { data, loading } = useNotifications(profile.uid, 200);
  const [kind, setKind] = React.useState("");
  const [onlyUnread, setOnlyUnread] = React.useState(false);
  const list = data.filter((n) => (!kind || n.kind === kind) && (!onlyUnread || !n.read));
  const unread = data.filter((n) => !n.read);

  return (
    <div className="space-y-6">
      <PageHeader
        title="알림"
        description="일정 알림·예약 작업 결과·검토 요청·비용 경고·법령 개정 알림"
        actions={
          unread.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => void Promise.all(unread.map((n) => markNotificationRead(n.id))).catch((e) => notifyError(e))} data-testid="mark-all-read">
              <CheckCheck /> 모두 읽음({unread.length})
            </Button>
          )
        }
      />
      <PushSettings />
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2"><Bell className="size-4" /> 받은 알림</CardTitle>
          <div className="flex items-center gap-2">
            <NativeSelect aria-label="알림 종류" className="h-8 w-36 text-xs" value={kind} onChange={(e) => setKind(e.target.value)} placeholder="전체 종류" options={NOTIFICATION_KINDS.map((k) => ({ value: k.value, label: k.label }))} />
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={onlyUnread} onChange={(e) => setOnlyUnread(e.target.checked)} /> 읽지 않은 알림만
            </label>
          </div>
        </CardHeader>
        <CardContent>
          {!loading && list.length === 0 && <EmptyState icon={Bell} title="알림이 없습니다." description="캘린더 일정에 알림을 설정하거나 예약 작업을 등록하면 여기에 표시됩니다." />}
          <ul className="divide-y" data-testid="notification-list">
            {list.map((n) => (
              <li key={n.id} className="flex items-start gap-3 py-3">
                <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read ? "bg-muted" : "bg-primary"}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{NOTIFICATION_KINDS.find((k) => k.value === n.kind)?.label ?? n.kind}</Badge>
                    {n.href?.startsWith("/") ? (
                      <Link href={n.href} className="font-medium hover:underline" onClick={() => !n.read && void markNotificationRead(n.id)}>{n.title}</Link>
                    ) : (
                      <span className="font-medium">{n.title}</span>
                    )}
                  </div>
                  <p className="mt-0.5 whitespace-pre-wrap text-xs text-muted-foreground">{n.body}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {formatDate(n.createdAt, true)}
                    {n.push ? ` · 기기 알림 ${n.push.sent}대 발송${n.push.failed ? `, 실패 ${n.push.failed}` : ""}` : ""}
                  </p>
                </div>
                <Button size="sm" variant="ghost" className="text-xs" onClick={() => void markNotificationRead(n.id, !n.read).catch((e) => notifyError(e))}>
                  {n.read ? "읽지 않음으로" : "읽음"}
                </Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
