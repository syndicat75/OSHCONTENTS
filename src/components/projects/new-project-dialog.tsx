"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ProjectFields } from "./project-fields";
import { createProject, EMPTY_PROJECT_INPUT } from "@/lib/data/projects";
import { useBrands } from "@/lib/data/hooks";
import { useSession } from "@/lib/auth/auth-provider";
import { notifyError, notifySuccess } from "@/lib/notify";
import type { ContentType } from "@/lib/domain/constants";
import type { ProjectInput } from "@/lib/domain/types";

export function NewProjectDialog({
  open,
  onOpenChange,
  presetType,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  presetType?: ContentType;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        {/* 열릴 때마다 새로 마운트되어 초기값을 구성(입력 중 외부 데이터 갱신으로 초기화되지 않음) */}
        {open && <NewProjectForm presetType={presetType} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function NewProjectForm({ presetType, onClose }: { presetType?: ContentType; onClose: () => void }) {
  const { profile, can } = useSession();
  const router = useRouter();
  const brands = useBrands(profile.orgId);
  const [value, setValue] = React.useState<ProjectInput>({ ...EMPTY_PROJECT_INPUT, contentType: presetType ?? "webtoon" });
  const brandTouched = React.useRef(false);
  const [busy, setBusy] = React.useState(false);

  const defaultBrandId = brands.data.find((b) => b.isDefault)?.id ?? null;
  React.useEffect(() => {
    // 브랜드 목록이 늦게 로드되면 사용자가 직접 선택하지 않은 경우에만 기본 브랜드를 지정
    if (defaultBrandId && !brandTouched.current) {
      setValue((v) => (v.brandId ? v : { ...v, brandId: defaultBrandId }));
    }
  }, [defaultBrandId]);

  const onChange = (v: ProjectInput) => {
    if (v.brandId !== value.brandId) brandTouched.current = true;
    setValue(v);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.name.trim()) {
      notifyError(new Error("프로젝트명을 입력하세요."));
      return;
    }
    setBusy(true);
    try {
      const id = await createProject(profile, value);
      notifySuccess("프로젝트를 만들었습니다.");
      onClose();
      router.push(`/projects/${id}`);
    } catch (err) {
      notifyError(err, "프로젝트 생성 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>새 콘텐츠 프로젝트</DialogTitle>
        <DialogDescription>프로젝트 단위로 콘텐츠를 관리합니다. 세부 항목은 생성 후에도 수정할 수 있습니다.</DialogDescription>
      </DialogHeader>
      <ProjectFields value={value} onChange={onChange} brands={brands.data} canApprove={can("project.approve")} compact />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          취소
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}
          만들기
        </Button>
      </DialogFooter>
    </form>
  );
}
