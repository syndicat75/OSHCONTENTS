"use client";

import * as React from "react";
import { useSession } from "@/lib/auth/auth-provider";
import { useCharacters } from "@/lib/data/library";
import { useTemplates } from "@/lib/data/templates";
import { useTopics } from "@/lib/data/topics";
import { BUILTIN_TEMPLATES } from "@/lib/design/templates";
import {
  CARD_ROLES,
  CARD_SIZES,
  DESIGN_STYLES,
  PAPER_SIZES,
  POSTER_TYPES,
  rolesForCount,
  type CardnewsBasics,
  type PosterBasics,
  type PublishingBasics,
  type SourceTopic,
  type TemplateKind,
} from "@/lib/domain/content";
import { ACCIDENT_TYPES, INDUSTRIES } from "@/lib/domain/constants";
import type { BrandProfile } from "@/lib/domain/types";
import { cn } from "@/lib/utils";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";

type Common = Pick<PosterBasics, "title" | "topic" | "design" | "brandId" | "characterIds" | "industry" | "accidentType" | "message" | "templateKey" | "basedOnRealAccident">;

export function validateCommon(v: { title: string; topic?: string }): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.title.trim()) e.title = "제목을 입력하세요.";
  else if (v.title.length > 100) e.title = "100자 이내로 입력하세요.";
  if (v.topic !== undefined && !v.topic.trim()) e.topic = "주제를 입력하세요.";
  return e;
}

export function validatePoster(v: PosterBasics) {
  const e = validateCommon(v);
  if (v.paper === "custom" && (v.customMm.w < 50 || v.customMm.h < 50 || v.customMm.w > 1189 || v.customMm.h > 1189)) e.customMm = "50~1189mm 사이로 입력하세요.";
  return e;
}

/** 템플릿 선택값: 내장 키 또는 tpl:{ID} */
export function TemplateSelect({ kind, value, onChange, disabled, id }: { kind: TemplateKind; value: string; onChange: (v: string) => void; disabled?: boolean; id: string }) {
  const { profile } = useSession();
  const { data: mine } = useTemplates(profile.orgId);
  const options = [
    ...BUILTIN_TEMPLATES.filter((t) => t.kind === kind).map((t) => ({ value: t.key, label: `${t.name} (기본)` })),
    ...mine.filter((t) => t.kind === kind).map((t) => ({ value: `tpl:${t.id}`, label: `${t.name} (저장한 템플릿)` })),
  ];
  return <NativeSelect id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} options={options} />;
}

function CharacterPicker({ value, onChange, disabled }: { value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  const { profile } = useSession();
  const { data } = useCharacters(profile.orgId);
  if (!data.length) return <p className="text-xs text-muted-foreground">등록된 캐릭터가 없습니다(캐릭터 라이브러리에서 등록).</p>;
  return (
    <div className="flex flex-wrap gap-1.5" data-testid="content-characters">
      {data.map((c) => {
        const on = value.includes(c.id);
        return (
          <button
            key={c.id}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== c.id) : [...value, c.id].slice(0, 4))}
            className={cn("rounded-full border px-2.5 py-1 text-xs", on ? "border-primary bg-primary/10 text-primary" : "hover:bg-accent")}
          >
            {c.name}
            {c.isOfficial && " ★"}
          </button>
        );
      })}
    </div>
  );
}

/** 원소스 주제 연결: 선택하면 제목·주제·업종·재해유형을 채운다(연결 정보는 생성 시 저장) */
export function TopicSelect({ value, onSelect, disabled }: { value: string | null; onSelect: (t: SourceTopic | null) => void; disabled?: boolean }) {
  const { profile } = useSession();
  const { data } = useTopics(profile.orgId);
  return (
    <Field label="원소스 주제 연결(선택)" htmlFor="ct-topic" hint="원소스에서 만들면 원본이 바뀔 때 '변경 확인 필요'가 표시됩니다.">
      <NativeSelect
        id="ct-topic"
        value={value ?? ""}
        disabled={disabled}
        placeholder="연결 안 함"
        options={data.map((t) => ({ value: t.id, label: `${t.title} (v${t.version})` }))}
        onChange={(e) => onSelect(data.find((t) => t.id === e.target.value) ?? null)}
      />
    </Field>
  );
}

function CommonFields<T extends Common>({ value, onChange, brands, errors, disabled, kind, prefix }: { value: T; onChange: (v: T) => void; brands: BrandProfile[]; errors: Record<string, string>; disabled?: boolean; kind: TemplateKind; prefix: string }) {
  const set = <K extends keyof T>(k: K, v: T[K]) => onChange({ ...value, [k]: v });
  return (
    <>
      <Field label="제목(가제)" htmlFor={`${prefix}-title`} required error={errors.title} className="sm:col-span-2">
        <Input id={`${prefix}-title`} value={value.title} disabled={disabled} onChange={(e) => set("title", e.target.value as T["title"])} placeholder="예: 믹서트럭 하차 시 3점 지지" />
      </Field>
      <Field label="주제" htmlFor={`${prefix}-topic`} required error={errors.topic} className="sm:col-span-2">
        <Input id={`${prefix}-topic`} value={value.topic} disabled={disabled} onChange={(e) => set("topic", e.target.value as T["topic"])} placeholder="예: 믹서트럭 상부 작업 중 추락 예방" />
      </Field>
      <Field label="업종" htmlFor={`${prefix}-ind`}>
        <NativeSelect id={`${prefix}-ind`} value={value.industry} disabled={disabled} onChange={(e) => set("industry", e.target.value as T["industry"])} options={INDUSTRIES} placeholder="선택" />
      </Field>
      <Field label="재해 유형" htmlFor={`${prefix}-acc`}>
        <NativeSelect id={`${prefix}-acc`} value={value.accidentType} disabled={disabled} onChange={(e) => set("accidentType", e.target.value as T["accidentType"])} options={ACCIDENT_TYPES} placeholder="선택" />
      </Field>
      <Field label="디자인 유형" htmlFor={`${prefix}-design`}>
        <NativeSelect id={`${prefix}-design`} value={value.design} disabled={disabled} onChange={(e) => set("design", e.target.value as T["design"])} options={DESIGN_STYLES} />
      </Field>
      <Field label="디자인 템플릿" htmlFor={`${prefix}-tpl`} hint="디자인 템플릿 메뉴에서 미리 볼 수 있습니다.">
        <TemplateSelect id={`${prefix}-tpl`} kind={kind} value={value.templateKey} disabled={disabled} onChange={(v) => set("templateKey", v as T["templateKey"])} />
      </Field>
      <Field label="브랜드(로고·색상)" htmlFor={`${prefix}-brand`}>
        <NativeSelect id={`${prefix}-brand`} value={value.brandId ?? ""} disabled={disabled} onChange={(e) => set("brandId", (e.target.value || null) as T["brandId"])} options={brands.map((b) => ({ value: b.id, label: b.companyName }))} placeholder="선택 안 함" />
      </Field>
      <Field label="등장 캐릭터(최대 4)" className="sm:col-span-2">
        <CharacterPicker value={value.characterIds} disabled={disabled} onChange={(v) => set("characterIds", v as T["characterIds"])} />
      </Field>
      <Field label="꼭 넣을 메시지·요청사항" htmlFor={`${prefix}-msg`} className="sm:col-span-2">
        <Textarea id={`${prefix}-msg`} rows={2} value={value.message} disabled={disabled} onChange={(e) => set("message", e.target.value as T["message"])} placeholder="예: 하차 시 반드시 3점 지지, 젖은 발판 주의" />
      </Field>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <Switch checked={value.basedOnRealAccident} disabled={disabled} onCheckedChange={(v) => set("basedOnRealAccident", v as T["basedOnRealAccident"])} />
        실제 재해 사례 기반(&lsquo;실제 사례 재구성&rsquo; 안내문 자동 삽입)
      </label>
    </>
  );
}

export function PosterBasicsForm({ value, onChange, brands, errors, disabled }: { value: PosterBasics; onChange: (v: PosterBasics) => void; brands: BrandProfile[]; errors: Record<string, string>; disabled?: boolean }) {
  const set = <K extends keyof PosterBasics>(k: K, v: PosterBasics[K]) => onChange({ ...value, [k]: v });
  return (
    <fieldset className="grid gap-4 sm:grid-cols-2" disabled={disabled}>
      <Field label="포스터 유형" htmlFor="ps-type">
        <NativeSelect id="ps-type" value={value.posterType} onChange={(e) => set("posterType", e.target.value)} options={POSTER_TYPES} />
      </Field>
      <Field label="용지 규격" htmlFor="ps-paper">
        <div className="flex gap-2">
          <NativeSelect id="ps-paper" className="flex-1" value={value.paper} onChange={(e) => set("paper", e.target.value as PosterBasics["paper"])} options={PAPER_SIZES} />
          {value.paper !== "custom" && (
            <NativeSelect aria-label="방향" className="w-24" value={value.orientation} onChange={(e) => set("orientation", e.target.value as PosterBasics["orientation"])} options={[{ value: "portrait", label: "세로" }, { value: "landscape", label: "가로" }]} />
          )}
        </div>
      </Field>
      {value.paper === "custom" && (
        <Field label="사용자 지정 크기(mm, 가로×세로)" error={errors.customMm} className="sm:col-span-2">
          <div className="flex items-center gap-2">
            <Input aria-label="가로(mm)" type="number" min={50} max={1189} value={value.customMm.w} onChange={(e) => set("customMm", { ...value.customMm, w: Number(e.target.value) })} className="w-28" />×
            <Input aria-label="세로(mm)" type="number" min={50} max={1189} value={value.customMm.h} onChange={(e) => set("customMm", { ...value.customMm, h: Number(e.target.value) })} className="w-28" />
          </div>
        </Field>
      )}
      <CommonFields value={value} onChange={onChange} brands={brands} errors={errors} disabled={disabled} kind="poster" prefix="ps" />
    </fieldset>
  );
}

export function CardnewsBasicsForm({ value, onChange, brands, errors, disabled }: { value: CardnewsBasics; onChange: (v: CardnewsBasics) => void; brands: BrandProfile[]; errors: Record<string, string>; disabled?: boolean }) {
  const set = <K extends keyof CardnewsBasics>(k: K, v: CardnewsBasics[K]) => onChange({ ...value, [k]: v });
  return (
    <fieldset className="grid gap-4 sm:grid-cols-2" disabled={disabled}>
      <Field label="출력 규격" htmlFor="cn-size">
        <NativeSelect id="cn-size" value={value.size} onChange={(e) => set("size", e.target.value as CardnewsBasics["size"])} options={CARD_SIZES} />
      </Field>
      <Field label="페이지 수(3~20)" htmlFor="cn-count" error={errors.pageCount}>
        <Input
          id="cn-count"
          type="number"
          min={3}
          max={20}
          value={value.pageCount}
          onChange={(e) => {
            const n = Math.min(20, Math.max(3, Number(e.target.value) || 3));
            onChange({ ...value, pageCount: n, roles: rolesForCount(n) });
          }}
        />
      </Field>
      <Field label="페이지 구성" className="sm:col-span-2" hint="기본 8장 구성: 표지 → 문제 제기 → 사례 → 위험요인 → 원인 → 올바른 방법 → 안전수칙 → 마무리">
        <ol className="grid gap-1.5 sm:grid-cols-2" data-testid="card-roles">
          {value.roles.map((r, i) => (
            <li key={i} className="flex items-center gap-2 text-sm">
              <span className="w-6 text-right text-muted-foreground">{i + 1}.</span>
              <NativeSelect aria-label={`${i + 1}쪽 구성`} className="flex-1" value={r} onChange={(e) => set("roles", value.roles.map((x, j) => (j === i ? e.target.value : x)))} options={CARD_ROLES} />
            </li>
          ))}
        </ol>
      </Field>
      <CommonFields value={value} onChange={onChange} brands={brands} errors={errors} disabled={disabled} kind="cardnews" prefix="cn" />
    </fieldset>
  );
}

export function PublishingBasicsForm({
  value,
  onChange,
  brands,
  errors,
  disabled,
  sources,
}: {
  value: PublishingBasics;
  onChange: (v: PublishingBasics) => void;
  brands: BrandProfile[];
  errors: Record<string, string>;
  disabled?: boolean;
  sources: { kind: PublishingBasics["sourceKind"]; id: string; label: string }[];
}) {
  const set = <K extends keyof PublishingBasics>(k: K, v: PublishingBasics[K]) => onChange({ ...value, [k]: v });
  const key = value.sourceId ? `${value.sourceKind}:${value.sourceId}` : "";
  return (
    <fieldset className="grid gap-4 sm:grid-cols-2" disabled={disabled}>
      <Field label="게시글 제목(가제)" htmlFor="pb-title" required error={errors.title} className="sm:col-span-2">
        <Input id="pb-title" value={value.title} onChange={(e) => set("title", e.target.value)} placeholder="예: [안전보건 웹툰] 믹서트럭 후진, 3초의 방심" />
      </Field>
      <Field label="게시할 원본 콘텐츠" htmlFor="pb-source" required error={errors.source} className="sm:col-span-2" hint="완성된 웹툰·포스터·카드뉴스를 선택하면 이미지와 내용을 바탕으로 게시글을 만듭니다.">
        <NativeSelect
          id="pb-source"
          value={key}
          placeholder="선택하세요"
          options={sources.map((s) => ({ value: `${s.kind}:${s.id}`, label: s.label }))}
          onChange={(e) => {
            const [kind, id] = e.target.value.split(":");
            onChange({ ...value, sourceKind: (kind || "none") as PublishingBasics["sourceKind"], sourceId: id || null });
          }}
        />
      </Field>
      <Field label="브랜드(로고·홈페이지 주소)" htmlFor="pb-brand">
        <NativeSelect
          id="pb-brand"
          value={value.brandId ?? ""}
          onChange={(e) => {
            const b = brands.find((x) => x.id === e.target.value);
            onChange({ ...value, brandId: b?.id ?? null, homepageUrl: value.homepageUrl || b?.homepageUrl || "" });
          }}
          options={brands.map((b) => ({ value: b.id, label: b.companyName }))}
          placeholder="선택 안 함"
        />
      </Field>
      <Field label="게시판·카테고리(메모)" htmlFor="pb-board">
        <Input id="pb-board" value={value.board} onChange={(e) => set("board", e.target.value)} placeholder="예: 안전보건 > 안전 웹툰" />
      </Field>
      <Field label="홈페이지 주소" htmlFor="pb-url" className="sm:col-span-2" hint="게시글 하단 링크에 사용합니다. 자동 게시는 하지 않습니다.">
        <Input id="pb-url" value={value.homepageUrl} onChange={(e) => set("homepageUrl", e.target.value)} placeholder="https://" />
      </Field>
    </fieldset>
  );
}
