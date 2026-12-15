"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from "firebase/auth";
import { BookImage, GraduationCap, Image as ImageIcon, Loader2, ShieldCheck, Siren } from "lucide-react";
import { firebase } from "@/lib/firebase/client";
import { localMode } from "@/lib/firebase/config";
import { SESSION_EXPIRED_FLAG, useAuth } from "@/lib/auth/auth-provider";
import { describeError, notifySuccess } from "@/lib/notify";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ErrorScreen, FullScreenLoader, SetupRequired } from "@/components/layout/status-screens";

export function LoginView() {
  const auth = useAuth();
  const router = useRouter();
  const [mode, setMode] = React.useState<"signin" | "signup">("signin");
  const [sessionExpired, setSessionExpired] = React.useState(false);
  React.useEffect(() => {
    try {
      if (auth.status === "signedOut" && sessionStorage.getItem(SESSION_EXPIRED_FLAG)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSessionExpired(true);
      }
      if (auth.status === "signedIn") sessionStorage.removeItem(SESSION_EXPIRED_FLAG);
    } catch {
      /* 저장소 사용 불가 시 안내만 생략 */
    }
  }, [auth.status]);
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<{ message: string; hint?: string } | null>(null);

  React.useEffect(() => {
    if (auth.status === "signedIn") router.replace("/dashboard");
  }, [auth.status, router]);

  if (auth.status === "unconfigured") return <SetupRequired missing={auth.missingConfig} />;
  if (auth.status === "loading") return <FullScreenLoader />;
  // Firebase 로그인은 되었지만 서버 프로필 확인(/api/me)이 실패한 경우: 원인과 해결 방법을 보여 준다
  if (auth.status === "error")
    return <ErrorScreen message={auth.error ?? ""} hint={auth.errorHint} onRetry={() => window.location.reload()} onSignOut={() => void auth.signOut()} />;

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const { auth: fbAuth } = firebase();
      if (mode === "signin") {
        await signInWithEmailAndPassword(fbAuth, email.trim(), password);
      } else {
        if (password.length < 8) throw new Error("비밀번호는 8자 이상이어야 합니다.");
        const cred = await createUserWithEmailAndPassword(fbAuth, email.trim(), password);
        if (name.trim()) {
          await updateProfile(cred.user, { displayName: name.trim() });
          // 이름이 포함된 새 토큰으로 프로필 갱신
          await cred.user.getIdToken(true);
          await auth.refreshProfile().catch(() => undefined);
        }
        if (localMode) {
          // 로컬 전용 모드: 메일을 보내지 않는다(외부 전송 없음)
          notifySuccess("가입되었습니다.", "이 PC에서 처음 만든 계정은 최고관리자가 됩니다.");
        } else {
          try {
            await sendEmailVerification(cred.user);
            notifySuccess("가입되었습니다.", "인증 메일을 확인해 주세요. 신규 계정은 '일반 열람자' 권한으로 시작합니다.");
          } catch {
            notifySuccess("가입되었습니다.");
          }
        }
      }
    });
  };

  const onGoogle = () =>
    run(async () => {
      await signInWithPopup(firebase().auth, new GoogleAuthProvider());
    });

  const onReset = () =>
    run(async () => {
      if (!email.trim()) throw new Error("비밀번호를 재설정할 이메일을 입력하세요.");
      await sendPasswordResetEmail(firebase().auth, email.trim());
      notifySuccess("비밀번호 재설정 메일을 보냈습니다.");
    });

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-12 text-sidebar-foreground lg:flex">
        <div className="flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-xl bg-sidebar-primary text-[oklch(0.2_0.03_260)]">
            <ShieldCheck className="size-6" />
          </div>
          <div>
            <div className="text-base font-bold tracking-wide text-white">SAFETY CONTENT STUDIO</div>
            <div className="text-sm text-sidebar-muted">AI 안전보건 콘텐츠 통합 제작소</div>
          </div>
        </div>
        <div className="max-w-lg">
          <h2 className="text-3xl font-bold leading-snug text-white">
            재해사례 하나로
            <br />
            웹툰·포스터·교육자료까지.
          </h2>
          <p className="mt-4 text-sidebar-muted">
            안전보건 전문가를 위한 AI 콘텐츠 기획·제작·검토·배포 통합 플랫폼. 모든 AI 생성 결과는 사용자 검토 후 확정됩니다.
          </p>
          <div className="mt-8 grid grid-cols-2 gap-3 text-sm">
            {[
              { icon: BookImage, t: "AI 웹툰 제작" },
              { icon: ImageIcon, t: "포스터·카드뉴스" },
              { icon: GraduationCap, t: "교육자료·TBM" },
              { icon: Siren, t: "재해사례 원소스 멀티유즈" },
            ].map(({ icon: Icon, t }) => (
              <div key={t} className="flex items-center gap-2 rounded-lg bg-sidebar-accent/60 px-3 py-2.5">
                <Icon className="size-4 text-sidebar-primary" /> {t}
              </div>
            ))}
          </div>
        </div>
        <p className="text-xs text-sidebar-muted">AI 생성 콘텐츠는 법적 적합성이나 안전성을 보증하지 않으며, 최종 검토 책임은 사용자에게 있습니다.</p>
      </section>

      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <div className="text-lg font-bold">SAFETY CONTENT STUDIO</div>
            <div className="text-sm text-muted-foreground">AI 안전보건 콘텐츠 통합 제작소</div>
          </div>
          <Tabs value={mode} onValueChange={(v) => setMode(v as "signin" | "signup")}>
            <TabsList className="mb-2 grid w-full grid-cols-2">
              <TabsTrigger value="signin">로그인</TabsTrigger>
              <TabsTrigger value="signup">회원가입</TabsTrigger>
            </TabsList>
            <TabsContent value={mode} forceMount>
              <form onSubmit={onSubmit} className="flex flex-col gap-4">
                {mode === "signup" && (
                  <Field label="이름" htmlFor="name">
                    <Input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={40} />
                  </Field>
                )}
                <Field label="이메일" htmlFor="email" required>
                  <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
                </Field>
                <Field label="비밀번호" htmlFor="password" required hint={mode === "signup" ? "8자 이상" : undefined}>
                  <Input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    required
                  />
                </Field>
                {error && (
                  <div className="rounded-md border border-destructive/30 bg-destructive/8 p-3 text-sm" role="alert">
                    <p className="font-medium text-destructive">{error.message}</p>
                    {error.hint && <p className="mt-1 text-xs text-muted-foreground">{error.hint}</p>}
                  </div>
                )}
                <Button type="submit" disabled={busy} className="w-full">
                  {busy && <Loader2 className="animate-spin" />}
                  {mode === "signin" ? "로그인" : "회원가입"}
                </Button>
              </form>
            </TabsContent>
          </Tabs>
          {sessionExpired && (
            <p className="mt-4 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm" data-testid="session-expired" role="status">
              로그인 유지 기간이 끝났습니다. 이메일과 비밀번호로 다시 로그인하세요.
            </p>
          )}
          {localMode ? (
            <div className="mt-5 rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground" data-testid="local-mode-notice">
              <p className="font-medium text-foreground">로컬 전용 모드</p>
              <p className="mt-1">계정과 모든 데이터는 이 PC에만 저장되며 외부 서버로 올라가지 않습니다(AI 호출 제외). 처음이면 [회원가입]으로 계정을 만드세요. 이 PC에서 처음 만든 계정이 최고관리자가 됩니다.</p>
              <p className="mt-1">로컬 저장소는 비밀번호를 암호화하지 않고 이 PC의 데이터 폴더에 저장합니다. <b className="text-foreground">회사·개인 메일 등 다른 곳에서 쓰는 비밀번호는 사용하지 마세요.</b> 앱을 다시 시작하면 다시 로그인해야 할 수 있습니다.</p>
            </div>
          ) : (
            <>
              <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
                <div className="h-px flex-1 bg-border" /> 또는 <div className="h-px flex-1 bg-border" />
              </div>
              <Button variant="outline" className="w-full" onClick={onGoogle} disabled={busy}>
                Google 계정으로 계속하기
              </Button>
            </>
          )}
          {mode === "signin" && !localMode && (
            <button type="button" className="mt-4 w-full text-center text-xs text-muted-foreground hover:underline cursor-pointer" onClick={onReset}>
              비밀번호를 잊으셨나요?
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
