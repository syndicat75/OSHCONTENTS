"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Field } from "@/components/ui/field";
import { ACCIDENT_TYPES, CONTENT_TYPES, INDUSTRIES, PROJECT_STATUSES, APPROVAL_STATUSES } from "@/lib/domain/constants";
import type { BrandProfile, ProjectInput } from "@/lib/domain/types";
import { splitTags, toDateInput } from "@/lib/utils";

export function ProjectFields({
  value,
  onChange,
  brands,
  canApprove,
  readOnly = false,
  statusLocked = false,
  compact = false,
}: {
  value: ProjectInput;
  onChange: (v: ProjectInput) => void;
  brands: BrandProfile[];
  canApprove: boolean;
  readOnly?: boolean;
  statusLocked?: boolean;
  compact?: boolean;
}) {
  const [tagText, setTagText] = React.useState(value.tags.join(", "));
  const set = <K extends keyof ProjectInput>(k: K, v: ProjectInput[K]) => onChange({ ...value, [k]: v });
  const statusOptions = PROJECT_STATUSES.filter(
    (s) => canApprove || !APPROVAL_STATUSES.includes(s.value) || s.value === value.status,
  ).map((s) => ({ value: s.value, label: s.label + (APPROVAL_STATUSES.includes(s.value) && !canApprove ? " (승인 권한 필요)" : "") }));

  return (
    <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2">
      <Field label="프로젝트명" htmlFor="p-name" required>
        <Input id="p-name" value={value.name} onChange={(e) => set("name", e.target.value)} maxLength={100} placeholder="예: 믹서트럭 하차 중 추락재해 예방" />
      </Field>
      <Field label="콘텐츠 제목" htmlFor="p-title">
        <Input id="p-title" value={value.title} onChange={(e) => set("title", e.target.value)} maxLength={150} />
      </Field>
      <Field label="콘텐츠 유형" htmlFor="p-type" required>
        <NativeSelect id="p-type" value={value.contentType} onChange={(e) => set("contentType", e.target.value as ProjectInput["contentType"])} options={CONTENT_TYPES} />
      </Field>
      <Field label="제작 상태" htmlFor="p-status" hint={statusLocked ? "상태 변경은 [검토 및 승인]에서 합니다(승인 이력·알림 기록)." : undefined}>
        <NativeSelect id="p-status" disabled={statusLocked} value={value.status} onChange={(e) => set("status", e.target.value as ProjectInput["status"])} options={statusOptions} />
      </Field>
      <Field label="주제" htmlFor="p-topic" className="sm:col-span-2">
        <Input id="p-topic" value={value.topic} onChange={(e) => set("topic", e.target.value)} maxLength={200} placeholder="예: 믹서트럭 사다리 3점 지지" />
      </Field>
      <Field label="업종" htmlFor="p-industry">
        <NativeSelect id="p-industry" value={value.industry} onChange={(e) => set("industry", e.target.value)} options={INDUSTRIES} placeholder="선택 안 함" />
      </Field>
      <Field label="재해 유형" htmlFor="p-accident">
        <NativeSelect id="p-accident" value={value.accidentType} onChange={(e) => set("accidentType", e.target.value)} options={ACCIDENT_TYPES} placeholder="선택 안 함" />
      </Field>
      {!compact && (
        <>
          <Field label="브랜드" htmlFor="p-brand" hint={brands.length === 0 ? "브랜드 관리에서 회사 브랜드를 등록할 수 있습니다." : undefined}>
            <NativeSelect
              id="p-brand"
              value={value.brandId ?? ""}
              onChange={(e) => set("brandId", e.target.value || null)}
              options={brands.map((b) => ({ value: b.id, label: b.companyName + (b.isDefault ? " (기본)" : "") }))}
              placeholder="선택 안 함"
            />
          </Field>
          <Field label="제작 예정일" htmlFor="p-due">
            <Input
              id="p-due"
              type="date"
              value={toDateInput(value.dueDate)}
              onChange={(e) => set("dueDate", e.target.value ? new Date(e.target.value + "T09:00:00") : null)}
            />
          </Field>
          <Field label="담당자" htmlFor="p-assignee">
            <Input id="p-assignee" value={value.assigneeName} onChange={(e) => set("assigneeName", e.target.value)} maxLength={50} />
          </Field>
          <Field label="검토자" htmlFor="p-reviewer">
            <Input id="p-reviewer" value={value.reviewerName} onChange={(e) => set("reviewerName", e.target.value)} maxLength={50} />
          </Field>
          <Field label="승인자" htmlFor="p-approver">
            <Input id="p-approver" value={value.approverName} onChange={(e) => set("approverName", e.target.value)} maxLength={50} />
          </Field>
          <Field label="게시일" htmlFor="p-pubdate">
            <Input
              id="p-pubdate"
              type="date"
              value={toDateInput(value.publishedAt)}
              onChange={(e) => set("publishedAt", e.target.value ? new Date(e.target.value + "T09:00:00") : null)}
            />
          </Field>
          <Field label="게시 URL" htmlFor="p-url" className="sm:col-span-2">
            <Input id="p-url" type="url" value={value.publishedUrl} onChange={(e) => set("publishedUrl", e.target.value)} placeholder="https://" />
          </Field>
        </>
      )}
      <Field label="태그" htmlFor="p-tags" hint="쉼표 또는 공백으로 구분" className="sm:col-span-2">
        <Input
          id="p-tags"
          value={tagText}
          onChange={(e) => {
            setTagText(e.target.value);
            set("tags", splitTags(e.target.value));
          }}
          placeholder="추락, 믹서트럭, 레미콘"
        />
      </Field>
      <Field label="설명·메모" htmlFor="p-desc" className="sm:col-span-2">
        <Textarea id="p-desc" value={value.description} onChange={(e) => set("description", e.target.value)} rows={compact ? 3 : 5} maxLength={5000} />
      </Field>
    </fieldset>
  );
}
