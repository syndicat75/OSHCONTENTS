"use client";

import * as React from "react";
import { INDUSTRIES, ACCIDENT_TYPES } from "@/lib/domain/constants";
import { AUDIENCES, PANEL_FORMATS, WEBTOON_STYLES, type WebtoonBasics } from "@/lib/domain/webtoon";
import type { BrandProfile } from "@/lib/domain/types";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";

export function validateBasics(b: WebtoonBasics): Record<string, string> {
  const e: Record<string, string> = {};
  if (!b.title.trim()) e.title = "제목을 입력하세요.";
  if (b.title.length > 100) e.title = "제목은 100자 이하로 입력하세요.";
  if (!b.topic.trim()) e.topic = "주제를 입력하세요.";
  if (!(b.panelCount >= 1 && b.panelCount <= 30)) e.panelCount = "컷 수는 1~30 사이로 입력하세요.";
  return e;
}

export function BasicsForm({
  value,
  onChange,
  brands,
  errors = {},
  disabled,
}: {
  value: WebtoonBasics;
  onChange: (v: WebtoonBasics) => void;
  brands: BrandProfile[];
  errors?: Record<string, string>;
  disabled?: boolean;
}) {
  const set = <K extends keyof WebtoonBasics>(k: K, v: WebtoonBasics[K]) => onChange({ ...value, [k]: v });
  return (
    <fieldset disabled={disabled} className="grid gap-3 sm:grid-cols-2">
      <Field label="웹툰 제목" htmlFor="wb-title" required error={errors.title}>
        <Input id="wb-title" value={value.title} onChange={(e) => set("title", e.target.value)} placeholder="예: 믹서트럭 후진, 3초의 방심" />
      </Field>
      <div className="grid grid-cols-[1fr_90px] gap-2">
        <Field label="시리즈명" htmlFor="wb-series">
          <Input id="wb-series" value={value.series} onChange={(e) => set("series", e.target.value)} placeholder="예: 안전한 하루" />
        </Field>
        <Field label="회차" htmlFor="wb-ep">
          <Input id="wb-ep" type="number" min={1} value={value.episodeNo} onChange={(e) => set("episodeNo", Number(e.target.value) || 1)} />
        </Field>
      </div>
      <Field label="주제" htmlFor="wb-topic" required error={errors.topic} className="sm:col-span-2">
        <Input id="wb-topic" value={value.topic} onChange={(e) => set("topic", e.target.value)} placeholder="예: 믹서트럭 후진 시 유도자 배치와 사각지대 접근 금지" />
      </Field>
      <Field label="제작 목적" htmlFor="wb-purpose" className="sm:col-span-2">
        <Textarea id="wb-purpose" rows={2} value={value.purpose} onChange={(e) => set("purpose", e.target.value)} placeholder="예: 정기 안전교육 및 사내 게시판 게시" />
      </Field>
      <Field label="대상" htmlFor="wb-aud">
        <NativeSelect id="wb-aud" value={value.audience} onChange={(e) => set("audience", e.target.value)} options={AUDIENCES} />
      </Field>
      <Field label="브랜드" htmlFor="wb-brand">
        <NativeSelect id="wb-brand" value={value.brandId ?? ""} onChange={(e) => set("brandId", e.target.value || null)} options={brands.map((b) => ({ value: b.id, label: b.companyName }))} placeholder="선택 안 함" />
      </Field>
      <Field label="업종" htmlFor="wb-ind">
        <NativeSelect id="wb-ind" value={value.industry} onChange={(e) => set("industry", e.target.value)} options={INDUSTRIES} placeholder="선택" />
      </Field>
      <Field label="재해 유형" htmlFor="wb-acc">
        <NativeSelect id="wb-acc" value={value.accidentType} onChange={(e) => set("accidentType", e.target.value)} options={ACCIDENT_TYPES} placeholder="선택" />
      </Field>
      <Field label="그림체" htmlFor="wb-style">
        <NativeSelect id="wb-style" value={value.style} onChange={(e) => set("style", e.target.value)} options={WEBTOON_STYLES} />
      </Field>
      <Field label="컷 규격" htmlFor="wb-format" hint="이미지 생성 해상도가 결정됩니다.">
        <NativeSelect id="wb-format" value={value.format} onChange={(e) => set("format", e.target.value as WebtoonBasics["format"])} options={PANEL_FORMATS} />
      </Field>
      <Field label="컷 수" htmlFor="wb-count" error={errors.panelCount}>
        <Input id="wb-count" type="number" min={1} max={30} value={value.panelCount} onChange={(e) => set("panelCount", Number(e.target.value))} />
      </Field>
      <Field label="분위기" htmlFor="wb-tone">
        <Input id="wb-tone" value={value.tone} onChange={(e) => set("tone", e.target.value)} placeholder="예: 긴장감 있지만 따뜻한 마무리" />
      </Field>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <Switch checked={value.basedOnRealAccident} onCheckedChange={(v) => set("basedOnRealAccident", v)} />
        실제 재해 사례 기반(출력물에 &lsquo;실제 사례 재구성&rsquo; 안내문 자동 삽입)
      </label>
    </fieldset>
  );
}
