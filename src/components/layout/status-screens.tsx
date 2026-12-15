"use client";

import { AlertTriangle, Loader2, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export function FullScreenLoader({ label = "불러오는 중..." }: { label?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
      <Loader2 className="size-5 animate-spin" /> {label}
    </div>
  );
}

export function SetupRequired({ missing }: { missing: string[] }) {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-xl rounded-xl border bg-card p-8 shadow-sm">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-full bg-warning/20">
            <Settings2 className="size-5 text-warning" />
          </div>
          <div>
            <h1 className="text-lg font-bold">Firebase 연결 설정이 필요합니다</h1>
            <p className="text-sm text-muted-foreground">설정이 완료되기 전에는 로그인과 데이터 저장이 동작하지 않습니다.</p>
          </div>
        </div>
        <p className="mb-2 text-sm font-medium">누락된 환경변수</p>
        <ul className="mb-4 space-y-1 rounded-md bg-muted p-3 font-mono text-xs">
          {missing.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Firebase 콘솔에서 웹 앱을 등록하고 구성 값을 복사합니다.</li>
          <li>개발 환경은 <code>.env.local</code>에 입력합니다(설치판은 빌드 시 자동 설정되므로 이 화면이 보이면 설치 파일을 다시 만드세요).</li>
          <li>환경변수 변경 후 개발 서버를 재시작합니다.</li>
        </ol>
        <p className="mt-4 text-xs text-muted-foreground">자세한 절차는 저장소의 README.md → &ldquo;개발 환경에서 실행&rdquo;을 참고하세요.</p>
      </div>
    </div>
  );
}

export function ErrorScreen({ message, hint, onRetry, onSignOut }: { message: string; hint?: string | null; onRetry?: () => void; onSignOut?: () => void }) {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-xl border bg-card p-8 text-center shadow-sm">
        <AlertTriangle className="mx-auto mb-3 size-10 text-destructive" />
        <h1 className="mb-2 text-lg font-bold">초기화 중 오류가 발생했습니다</h1>
        <p className="mb-1 text-sm" data-testid="error-message">{message || "서버에서 사용자 정보를 확인하지 못했습니다."}</p>
        <p className="mb-6 text-xs text-muted-foreground" data-testid="error-hint">
          {hint ? `해결 방법: ${hint}` : "서버 환경변수(Firebase Admin) 설정, 네트워크 상태를 확인하세요. 반복되면 관리자에게 문의하세요."}
        </p>
        <p className="mb-6 text-[11px] text-muted-foreground">관리자는 배포 주소의 /api/health?check=1 에서 서버의 Firebase 연결 상태를 직접 점검할 수 있습니다.</p>
        <div className="flex justify-center gap-2">
          {onRetry && <Button onClick={onRetry}>다시 시도</Button>}
          {onSignOut && (
            <Button variant="outline" onClick={onSignOut}>
              로그아웃
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
