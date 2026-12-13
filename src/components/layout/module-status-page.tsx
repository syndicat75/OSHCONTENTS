import Link from "next/link";
import { Construction, ArrowRight } from "lucide-react";
import { NAV_ITEMS, STAGE_LABEL } from "@/lib/config/nav";
import { MODULE_SPECS } from "@/lib/config/module-specs";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/**
 * 아직 구현되지 않은 메뉴의 안내 페이지.
 * 목업 기능을 보여주지 않고, 개발 단계와 구현 예정 기능을 명확히 표시한다.
 */
export function ModuleStatusPage({ itemKey }: { itemKey: string }) {
  const item = NAV_ITEMS.find((i) => i.key === itemKey)!;
  const spec = MODULE_SPECS[itemKey] ?? [];
  const Icon = item.icon;
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6 flex items-center gap-4">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Icon className="size-7" />
        </div>
        <div>
          <h1 className="text-2xl font-bold">{item.label}</h1>
          <p className="text-sm text-muted-foreground">{item.summary}</p>
        </div>
      </div>
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Construction className="size-5 text-warning" />
            <CardTitle>개발 예정 메뉴</CardTitle>
            <Badge variant="warning">{STAGE_LABEL[item.stage]}</Badge>
          </div>
          <CardDescription>
            이 메뉴는 아직 구현되지 않았습니다. 화면만 있는 목업 대신, 실제로 동작하는 기능으로 단계별 개발 계획에 따라 제공됩니다(DEVELOPMENT_PLAN.md).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {spec.length > 0 && (
            <>
              <p className="mb-2 text-sm font-medium">구현 예정 기능</p>
              <ul className="mb-6 grid gap-1.5 text-sm text-muted-foreground sm:grid-cols-2">
                {spec.map((s) => (
                  <li key={s} className="flex gap-2">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary/60" />
                    {s}
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href="/projects">
                콘텐츠 제작 이력에서 프로젝트 관리 <ArrowRight />
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/dashboard">대시보드</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
