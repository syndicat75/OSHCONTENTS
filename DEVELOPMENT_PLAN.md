# SAFETY CONTENT STUDIO — 개발 계획서 (DEVELOPMENT_PLAN)

> AI 안전보건 콘텐츠 통합 제작소 · 최종 갱신: 2026-12-13 · 현재 단계: **1단계 완료**
>
> 이 문서는 전체 시스템 설계, 단계별 개발 계획, 구현 현황(완료/미완료/테스트 여부)을 관리한다.
> 기능을 추가하거나 변경할 때마다 [§12 구현 현황](#12-구현-현황-기능별-완료미완료테스트)을 갱신한다.

---

## 목차
1. [전체 시스템 아키텍처](#1-전체-시스템-아키텍처)
2. [프로젝트 폴더 구조](#2-프로젝트-폴더-구조)
3. [데이터베이스 설계 (Firestore / Storage)](#3-데이터베이스-설계)
4. [권한 및 보안 설계](#4-권한-및-보안-설계)
5. [API 설계](#5-api-설계)
6. [AI 호출 파이프라인과 비용 관리](#6-ai-호출-파이프라인과-비용-관리)
7. [필요한 외부 서비스](#7-필요한-외부-서비스)
8. [환경변수](#8-환경변수)
9. [예상 운영 비용](#9-예상-운영-비용-및-비용-발생-항목)
10. [단계별 개발 계획](#10-단계별-개발-계획)
11. [주요 기술적 제약사항과 대체 방안](#11-주요-기술적-제약사항과-대체-방안)
12. [구현 현황](#12-구현-현황-기능별-완료미완료테스트)
13. [테스트 계획](#13-테스트-계획)

설정 방법(Firebase·OpenAI·Vercel)은 [README.md](README.md)에 정리되어 있다.

---

## 1. 전체 시스템 아키텍처

```
┌──────────────────────────── 브라우저 (PC·태블릿·모바일 / PWA) ────────────────────────────┐
│ Next.js App Router (React 19, TypeScript, Tailwind CSS v4, shadcn/ui 스타일 컴포넌트)      │
│  ├─ 인증: Firebase Auth (이메일·Google)  ──► ID 토큰                                       │
│  ├─ 데이터: Firestore 클라이언트 SDK (실시간 구독)  ◄── Security Rules가 역할·조직 강제      │
│  ├─ 파일: Firebase Storage 업로드  ◄── Storage Rules가 역할·MIME·크기 강제                  │
│  └─ 서버 API 호출: Authorization: Bearer <ID 토큰>                                          │
└──────────────────────────────────────┬─────────────────────────────────────────────────────┘
                                       │ HTTPS
┌──────────────────────────────────────▼─────────────── Vercel (Node.js 런타임) ─────────────┐
│ Route Handlers (/api/*)                                                                     │
│  ├─ requireSession / requirePermission  (Admin SDK로 토큰 검증 + users 문서의 역할 확인)    │
│  ├─ 설정·사용자 권한 변경 (클라이언트 쓰기 금지 컬렉션) + 감사 로그                         │
│  └─ AI 게이트웨이: 모델 결정 → 예상 비용 → 월 한도 → 중복 실행 방지 → OpenAI 호출 → 사용량 기록 │
└───────────────┬──────────────────────────────┬──────────────────────────────────────────────┘
                │ Admin SDK                    │ OPENAI_API_KEY (서버 전용)
        ┌───────▼────────┐             ┌───────▼────────┐
        │ Firebase       │             │ OpenAI API     │
        │ Auth/Firestore │             │ Responses /    │
        │ /Storage       │             │ Images         │
        └────────────────┘             └────────────────┘
```

**핵심 설계 원칙**

| 원칙 | 적용 |
|---|---|
| AI 호출은 서버에서만 | `src/server/ai/*` (`server-only` 모듈). API Key는 클라이언트 번들에 포함되지 않음 |
| 권한은 이중 검증 | ① Firestore/Storage Security Rules ② 서버 API의 `requirePermission`. 화면 숨김은 UX일 뿐 보안 수단이 아님 |
| 모델명 비고정 | 관리자 설정 → 환경변수 순으로 결정. 기본값 없음 |
| 비용 통제는 첫 AI 기능부터 | 1단계에서 사용량 기록·월 한도·중복 방지 파이프라인을 먼저 구축 |
| 사용자 확인 후 실행 | 유료 호출·삭제·권한 변경·외부 게시는 확인 다이얼로그 이후 수행 |
| AI 결과는 제안 | 자동 수정·자동 게시 없음. 최종 검토 절차를 거침 |
| 데이터 손실 방지 | 휴지통(소프트 삭제), 버전 스냅샷, 복원 전 자동 백업, 변경 불가 버전 기록 |
| 텍스트는 레이어로 | (2단계) 한글 대사·로고는 이미지에 그리지 않고 편집기 레이어로 삽입 |

**렌더링 전략**: Next.js 16 Cache Components 활성화. 앱 화면은 정적 셸 + 클라이언트 데이터(실시간 Firestore 구독) 방식.
인증이 필요한 서버 API는 `connection()`으로 항상 요청 시점에 실행한다.

---

## 2. 프로젝트 폴더 구조

```
.
├── src/
│   ├── app/
│   │   ├── layout.tsx              # 루트 레이아웃 (Noto Sans KR, 테마, 토스트, PWA)
│   │   ├── manifest.ts             # PWA 매니페스트
│   │   ├── login/                  # 로그인·회원가입
│   │   ├── (app)/                  # 인증 필요 영역 (AppShell: 사이드바·상단바)
│   │   │   ├── dashboard/          # 통합 대시보드
│   │   │   ├── projects/           # 콘텐츠 제작 이력 (목록·상세·버전)
│   │   │   ├── brands/             # 브랜드 관리
│   │   │   ├── settings/           # 환경설정
│   │   │   ├── usage/              # AI 사용량 및 비용 관리
│   │   │   ├── webtoon/            # (2단계) 웹툰 제작소
│   │   │   ├── poster/ cardnews/ publishing/  # (3단계) 목록 + [id] 스튜디오
│   │   │   ├── templates/          # (3단계) 디자인 템플릿
│   │   │   ├── osmu/               # (3단계) 원소스 멀티유즈
│   │   │   └── [module]/           # 미구현 메뉴 안내 (단계 표시)
│   │   └── api/                    # Route Handlers (서버)
│   │       ├── me/                 # 로그인 부트스트랩·프로필
│   │       ├── admin/users/        # 사용자·역할 관리
│   │       ├── settings/           # 조직 설정
│   │       ├── ai/status|test/     # AI 상태·연결 테스트
│   │       └── health/             # 설정 점검
│   ├── components/
│   │   ├── ui/                     # shadcn/ui 스타일 기본 컴포넌트
│   │   ├── layout/                 # AppShell, Sidebar, Topbar, 상태 화면
│   │   ├── projects/               # 프로젝트 공용 컴포넌트
│   │   ├── webtoon/                # (2단계) 웹툰 단계별 화면
│   │   ├── design/                 # (3단계) 공용 디자인 편집기(좌 도구·중앙 캔버스·우 속성/레이어), Konva 렌더러
│   │   ├── content/                # (3단계) 스튜디오 틀, AI 편집 패널, 이미지·출력 패널, 원소스 배너
│   │   └── poster/ cardnews/ publishing/ templates/ osmu/   # (3단계) 제작소별 화면
│   ├── lib/                        # 클라이언트·공용 모듈
│   │   ├── auth/                   # roles.ts(권한 매트릭스), auth-provider.tsx
│   │   ├── config/                 # nav.ts(메뉴), defaults.ts(기본 설정·업로드 정책)
│   │   ├── data/                   # Firestore 데이터 계층 (projects, brands, storage...)
│   │   ├── domain/                 # 타입·상수·계절 이슈 (content.ts: 3단계 규격·유형)
│   │   ├── design/                 # (3단계) 내장 템플릿, 슬롯 채우기·글자 맞춤·비례 조정, 콘텐츠 구성
│   │   ├── content/                # (3단계) AI JSON 스키마, 게시 HTML
│   │   ├── ai/                     # 비용 계산·멱등키 (순수 함수)
│   │   ├── firebase/               # 클라이언트 SDK 초기화
│   │   └── validation/             # zod 스키마·업로드 검증
│   └── server/                     # 서버 전용 (server-only)
│       ├── firebase-admin.ts, auth.ts, api.ts, audit.ts, settings.ts
│       └── ai/                     # openai.ts, guard.ts(한도·중복), usage.ts(기록)
├── tests/unit/                     # 단위 테스트 (vitest)
├── tests/rules/                    # Security Rules 테스트 (에뮬레이터)
├── e2e/                            # E2E 시나리오 (Playwright + 에뮬레이터)
├── firestore.rules / storage.rules / firestore.indexes.json / firebase.json
└── public/ (sw.js, offline.html, icons/)
```

**모듈 확장 규칙**: 새 제작소(예: 웹툰)는 `src/app/(app)/webtoon/`(화면), `src/lib/data/webtoon.ts`(데이터),
`src/server/...`(AI 호출), `src/app/api/webtoon/*`(API)로 추가하고, `src/lib/config/nav.ts`에서 `status`를 `available`로 변경한다.

---

## 3. 데이터베이스 설계

### 3.1 공통 규칙
- 모든 업무 문서는 `orgId` 필드를 가진다(조직 단위 격리, 다중 조직 확장 대비).
- 시각은 `serverTimestamp()`. 작성자 `ownerId`, 수정자 `updatedBy`.
- 이미지·대용량 파일은 **Storage**에 저장하고 Firestore에는 `StoredFile` 메타데이터
  `{ path, url, contentType, size, name }`만 저장한다.
- 삭제는 원칙적으로 소프트 삭제(`deleted`, `deletedAt`) → 관리자만 영구 삭제.
- 스키마 변경 시 기존 필드를 삭제하지 않고 추가 방식으로 진행하며, 읽기 측은 기본값 병합(`deepMergeSettings` 패턴)으로 하위 호환을 보장한다.

### 3.2 컬렉션 (✅ 사용 중 / ⏳ 이후 단계)

| 컬렉션 | 주요 필드 | 관계 | 쓰기 주체 |
|---|---|---|---|
| ✅ `users/{uid}` | email, displayName, orgId, role, disabled, lastLoginAt | → organizations | 서버(`/api/me`, `/api/admin/users`), 본인은 displayName만 |
| ✅ `organizations/{orgId}` | name | | 서버 |
| ✅ `settings/{orgId}` | serviceNameEn/Ko, logo, ai{textModel,imageModel,...}, cost{monthlyLimitUsd,warnRatio,blockOnExceed,pricing,pricingVerified} | 1:1 organizations | 서버(`/api/settings`) |
| ✅ `projects/{id}` | name, title, contentType, topic, industry, accidentType, description, status, tags[], favorite, brandId, owner*, assignee/reviewer/approverName, dueDate, publishedAt, publishedUrl, reviewNote, sourceRef, versionCount, deleted | → brandProfiles, → accidentCases(sourceRef) | 클라이언트(Rules) |
| ✅ `projectVersions/{id}` | projectId, versionNo, note, snapshot{...}, createdBy | N:1 projects | 클라이언트 생성만(수정 불가) |
| ✅ `brandProfiles/{id}` | companyName, logo(StoredFile), colors, defaultFont, slogan, footerText, copyright, homepageUrl, officialCharacterId, defaultTemplateId, isDefault | → characters, designTemplates | 클라이언트(관리자) |
| ✅ `aiJobs/{idempotencyKey}` | kind, status(running/succeeded/failed), attempts, result, error, projectId | 문서 ID = 요청 해시(중복 방지) | 서버 |
| ✅ `aiUsageLogs/{id}` | feature, kind, model, tokens, imageCount, estimatedCostUsd, costBasis, success, projectId, day, month | → projects, aiJobs | 서버 |
| ✅ `aiUsageMonthly/{orgId_YYYYMM}` | totalUsd, calls, textCalls, imageGenerations, imageEdits, byModel{}, byProject{} | 월별 집계(원자적 increment) | 서버 |
| ✅ `auditLogs/{id}` | uid, action, targetType, targetId, details | | 서버 |
| ✅ `contents/{id}` | projectId(불변), kind(poster/cardnews/publishing, 불변·프로젝트 contentType과 일치), step, title, basics{유형·규격·디자인·템플릿·브랜드·캐릭터 등}, copy(사용자가 적용한 문구), copyMeta{generatedBy, model, verified, revisions[]}, pages[{id, role, label, doc}](≤30), images[{id, path, url, kind, target, prompt, model, quality, size, costUsd}](≤300), reviewChecked, published{url, at, by} | N:1 projects(프로젝트와 함께 생성) | 클라이언트(Rules: 프로젝트 소유자·관리자) + 서버(AI 이미지 추가) |
| ✅ `webtoonEpisodes/{id}` | projectId(불변), basics{title,series,episodeNo,topic,purpose,audience,brandId,industry,accidentType,style,format,panelCount,tone,basedOnRealAccident}, sources{text(익명화본만), findings, confirmedBy/At, analysis}, characterIds[], backgroundIds[], story, storyVerified, editor{layers[],height,background}, reviewChecked, step, ownerId | N:1 projects (프로젝트 생성 시 함께 생성) | 클라이언트(Rules: 프로젝트 소유자·관리자) + 서버(분석 결과) |
| ✅ `webtoonPanels/{id}` | episodeId, projectId, order, scene, action, camera, dialogue[{speaker,text}], caption, characterIds[], backgroundId, prompt, promptEdited, images[{id, path, url, prompt, model, mode(generate/edit/upload), costUsd, createdAt}], currentImageId | N:1 episodes | 클라이언트(텍스트) + 서버(AI 이미지 추가) |
| ✅ `characters/{id}` | name, type, role, personality, speech, appearance(고정 외형), outfit, ppe, images{front,side,back,full,expression}(StoredFile), referencePrompt, isOfficial(관리자만), usageCount | | 클라이언트(Rules) + 서버(AI 참조 이미지) |
| ✅ `backgrounds/{id}`, `imageAssets/{id}` | name, category, description, tags[], favorite, source, license, file, usageCount | | 클라이언트(Rules: 소유자·관리자, 사용횟수 +1만 누구나) |
| ✅ `designTemplates/{id}` | kind(webtoon/poster/cardnews/thumbnail), name, description, doc(레이어·슬롯, 이미지·로고·컷 자리는 비움), usageCount | 내장 템플릿은 코드(`src/lib/design/templates.ts`) | 클라이언트(Rules: 작성자·관리자 수정/삭제, 사용횟수 +1만 누구나) |
| ✅ `topics/{id}` | 원소스 주제: title, topic, industry, accidentType, workType, summary, hazards[], causes[], preventions[], rules[], keyMessage, laws[], notes, version(1부터 +1씩), history[{version, at, by, note, snapshot}](최근 30) | ← projects.sourceRef{kind:"topic", id, title, version} | 클라이언트(Rules: 버전 유지 또는 +1만, 삭제는 관리자) |
| ✅ `prompts/{id}` | title, kind, body, note, tags[], version, history[{version, body, note, at, by}](최근 50개), favorite, usageCount | | 클라이언트(Rules) |
| ⏳ `accidentCases/{id}` | title, occurredAt, place, industry, accidentType, workType, summary, causes{direct,indirect,root,human,material,management}, hazards[], result, prevention[], laws[], files[], source, anonymized, fieldStatus{field: confirmed|unconfirmed}, linkedContents[] | ← contents.sourceRef | 4단계 |
| ⏳ `legalReferences/{id}` | lawName, article, text, effectiveDate, sourceOrg, sourceUrl, publishedAt, collectedAt, verifiedAt, verificationStatus | | 4단계 |
| ⏳ `safetyRules/{id}`, `industryHazards/{id}` | industry, work, hazard, likelihood(1~5), severity(1~4), controls[] | | 4단계 |
| ⏳ `educationMaterials/{id}`, `ebooks/{id}` | 산출물 구조·파일 경로 | → projects | 5단계 (홈페이지 게시자료는 `contents`(kind=publishing)로 구현) |
| ⏳ `calendarEvents/{id}` | type, date, rrule, reminders[], projectId | | 6단계 |
| ⏳ `reviewRecords/{id}`, `approvalRecords/{id}` | targetId, checks[{item, level: ok/check/recommend/critical/expert}], reviewer, decision | | 4·6단계 |
| ⏳ `notifications/{id}` | uid, type, title, read | | 6단계 |

### 3.3 인덱스
`firestore.indexes.json` 참조 — `projects(orgId, updatedAt desc)`, `projectVersions(orgId, projectId, versionNo desc)`,
`aiUsageLogs(orgId, month, createdAt desc)`, `auditLogs(orgId, createdAt desc)`. 배포: `firebase deploy --only firestore:indexes`.
**원소스 연결 규칙**: 결과물의 원본 참조는 `projects.sourceRef`에만 둔다. `sourceRef.version < topics.version`이면 '변경 확인 필요'를 표시하고, 사용자가 [변경 확인 완료]를 누르면 `sourceRef.version`만 갱신한다(결과물 내용은 자동 변경하지 않음).

2·3단계 컬렉션은 등호 조건(`orgId`, `episodeId`, `projectId`, `sourceRef.id`)만 사용하고 정렬은 클라이언트에서 하므로 추가 복합 인덱스가 필요 없다.

### 3.4 Storage 경로
```
orgs/{orgId}/settings/{file}                  서비스 로고 (최고관리자)
orgs/{orgId}/brands/{brandId}/{file}          브랜드 로고 (관리자)
orgs/{orgId}/projects/{projectId}/**          프로젝트 자료·생성 이미지 (프로젝트 소유자 또는 관리자)
  └ webtoon/{episodeId}/{panelId}/{ts}_{generate|edit|upload}.png   컷 이미지 버전(서버 생성분 포함)
  └ contents/{contentId}/{ts}_{target}.png   포스터·카드뉴스 페이지·썸네일 이미지(AI 생성·업로드)
orgs/{orgId}/assets/**                        캐릭터·배경·이미지 라이브러리
  └ characters/{characterId}/{view}_{ts}.png  캐릭터 참조 이미지(업로드·AI 생성)
```
편집기·출력은 캔버스 CORS 오염을 피하려고 `/api/storage/file?path=`(조직 경로 검증) 프록시로 이미지를 읽는다.
허용: 이미지(png/jpeg/webp/svg) < 10MB, 문서(pdf/docx/pptx/txt) < 30MB. 그 외 경로는 모두 차단.

---

## 4. 권한 및 보안 설계

| 권한 | 최고관리자 | 콘텐츠 관리자 | 제작자 | 검토자 | 열람자 |
|---|:-:|:-:|:-:|:-:|:-:|
| 콘텐츠 열람 | ✅ | ✅ | ✅ | ✅ | ✅ |
| 프로젝트 생성 / 본인 것 수정 | ✅ | ✅ | ✅ | | |
| 타인 프로젝트 수정 | ✅ | ✅ | | | |
| 검토(검토대기·수정요청, 검토의견) | ✅ | ✅ | | ✅ | |
| 승인·게시 상태 지정 | ✅ | ✅ | | | |
| 휴지통 이동 | ✅ | ✅ | 본인 것 | | |
| 영구 삭제 | ✅ | ✅ | | | |
| 브랜드 관리 | ✅ | ✅ | | | |
| AI 생성 | ✅ | ✅ | ✅ | | |
| AI 사용량 열람 | ✅ | ✅ | | | |
| 설정·사용자 권한·비용 한도 | ✅ | | | | |
| 감사 로그 열람 | ✅ | | | | |

- 매트릭스 소스: `src/lib/auth/roles.ts` ↔ `firestore.rules` ↔ `storage.rules` (항상 함께 수정, `tests/rules`로 검증).
- **최초 관리자**: `INITIAL_SUPER_ADMIN_EMAILS`에 있고 **이메일 인증된** 계정만 서버에서 최고관리자로 지정. 그 외 신규 가입자는 열람자.
- 비활성화: Firestore `disabled` + Firebase Auth 계정 비활성화 + 리프레시 토큰 폐기. 서버는 `verifyIdToken(token, checkRevoked=true)`.
- 클라이언트 쓰기 금지: users(역할), settings, aiUsage*, aiJobs, auditLogs.
- 민감정보: (2·4단계) 외부 AI 전송 전 익명화 미리보기 → 사용자 확인 후 전송. 전송 원문은 저장하지 않고 익명화본만 저장.
- 업로드 검증: 클라이언트(확장자·MIME·크기) + Storage Rules(MIME·크기) + 안전한 파일명 재생성.

---

## 5. API 설계

공통: `Authorization: Bearer <Firebase ID 토큰>`. 오류 응답 형식은 아래와 같으며 `hint`에 해결 방법을 담는다.
```json
{ "error": { "code": "BUDGET_EXCEEDED", "message": "원인", "hint": "해결 방법" } }
```

| 메서드 | 경로 | 권한 | 설명 | 단계 |
|---|---|---|---|---|
| POST | `/api/me` | 로그인 | 프로필 부트스트랩(역할은 서버 결정), 최종 로그인 갱신 | ✅1 |
| GET | `/api/me` | 로그인 | 내 프로필 | ✅1 |
| GET/PATCH | `/api/admin/users` | users.manage | 사용자 목록 / 역할·활성 변경(감사 로그) | ✅1 |
| GET/PUT | `/api/settings` | 로그인 / settings.manage | 조직 설정 조회·변경(zod 검증, 감사 로그) | ✅1 |
| GET | `/api/ai/status` | 로그인 | Key 설정 여부, 적용 모델, 이번 달 예상 비용·한도 | ✅1 |
| POST | `/api/ai/test` | settings.manage | `{confirm:true}` 필수. 연결 테스트(유료 1회) | ✅1 |
| GET | `/api/health` | 공개 | 설정 여부만(값 미노출) | ✅1 |
| POST | `/api/ai/estimate` | ai.generate | 생성 전 예상 비용·월 한도 초과 여부 계산(과금 없음) | ✅2 |
| GET | `/api/storage/file?path=` | project.read | 같은 조직 Storage 파일 프록시(편집기·출력 캔버스용, nosniff) | ✅2 |
| POST | `/api/webtoon/{episodeId}/analyze` | ai.generate + 편집 권한 | `{text, consent:true}` 익명화된 자료 분석. 고위험 개인정보 잔존 시 422 `PII_DETECTED` | ✅2 |
| POST | `/api/webtoon/{episodeId}/story` | ai.generate + 편집 권한 | `{mode:create|revise, instruction, confirm:true}` 스토리·컷 구성 **제안** 반환(자동 저장 안 함) | ✅2 |
| POST | `/api/webtoon/panels/{panelId}/image` | ai.generate + 편집 권한 | `{mode:generate|edit, quality, useReferences, referencePanelId, mask, confirmedEstimateUsd}` 컷 이미지 생성 또는 마스크 부분 수정(선택 영역 외부 원본 합성) → 새 버전 | ✅2 |
| POST | `/api/characters/{id}/image` | ai.generate + 편집 권한 | `{view, style, quality, confirmedEstimateUsd}` 캐릭터 참조 이미지 생성(정면 이미지 참조) | ✅2 |
| POST | `/api/contents/{id}/copy` | ai.generate + 편집 권한 | `{mode:create\|revise, instruction?, pageIndex?, current?, force}` 포스터 문구 / 카드뉴스 전체·한 페이지 / 게시글 **제안** 반환(저장 안 함). 원소스 주제를 문맥에 포함, 개인정보 잔존 시 422 | ✅3 |
| POST | `/api/contents/{id}/image` | ai.generate + 편집 권한 | `{target(main·페이지 ID·썸네일 ID), prompt, quality, useReferences, confirmedEstimateUsd}` 이미지 생성(캐릭터 참조 최대 2장, 로고는 사용 안 함) → `images`에 추가. 409(비용 미확인)·402(한도) | ✅3 |

AI 호출 공통 순서: 모델 확인 → 예상 비용 계산 → 사용자가 확인한 금액과 비교(불일치 409 `COST_CONFIRMATION_REQUIRED`) → 월 한도(402) → 중복 실행 방지(`aiJobs`) → 호출 → 저장 → 사용량 기록.
출력(PNG/JPG/PDF/ZIP/JSON)은 서버 비용 없이 브라우저에서 생성한다.
| POST | `/api/planner/*`, `/api/review/*` | ai.generate / project.review | 기획·AI 검토 | 4 |
| POST | `/api/education/*`, `/api/export/{pptx|docx|epub}` | ai.generate | 교육자료·문서 생성 | 5 |
| POST | `/api/cron/*` | Cron 시크릿 | 예약 작업 처리 | 6 |

CRUD 성격의 프로젝트·버전·브랜드 작업은 Firestore 클라이언트 SDK + Security Rules로 처리한다(서버 왕복 최소화, 실시간 반영).

---

## 6. AI 호출 파이프라인과 비용 관리

`src/server/ai/openai.ts → generateText()` (이미지 생성도 같은 순서로 구현 예정)

1. **모델 결정**: `settings.ai.*Model` → `OPENAI_*_MODEL`. 없으면 503 `MODEL_NOT_CONFIGURED`.
2. **예상 비용 산출**: 관리자 단가(`settings.cost.pricing`) × 추정 토큰/이미지 수.
3. **월 한도 확인**: `aiUsageMonthly` 누계 + 예상 비용 > 한도 → 402 `BUDGET_EXCEEDED`(차단 옵션).
4. **중복 실행 방지**: `aiJobs/{sha256(org,uid,kind,payload)}` 트랜잭션. 실행 중이면 409, 10분 내 성공 결과는 재사용(추가 비용 없음), `force`로 명시적 재생성.
5. **OpenAI 호출** (Responses API / Images API).
6. **사용량 기록**: 응답 `usage`가 있으면 실측 토큰으로(`costBasis: measured`), 없으면 추정치로 계산. 실패도 비용 0으로 기록.
7. 화면에는 항상 "예상 비용"으로 표기. 실제 청구액은 OpenAI 대시보드 기준.

대량 생성(2단계): 생성 전 `/api/ai/estimate`로 장수·예상 비용을 보여주고 확인 다이얼로그 후 실행.

---

## 7. 필요한 외부 서비스

| 서비스 | 용도 | 필수 | 비고 |
|---|---|---|---|
| GitHub | 소스코드 관리 | ✅ | 단계별 커밋으로 복원 지점 확보 |
| Vercel | 호스팅·서버리스 API·(6단계) Cron | ✅ | Git 연동 자동 배포 |
| Firebase Authentication | 로그인 | ✅ | 이메일/비밀번호, Google |
| Cloud Firestore | 데이터베이스 | ✅ | |
| Cloud Storage for Firebase | 파일 저장 | ✅ | 신규 프로젝트는 Blaze(종량제) 요금제가 필요할 수 있음 — 콘솔에서 확인 |
| OpenAI API | 텍스트·이미지 생성 | AI 기능 사용 시 | 결제 수단 등록·사용 한도 설정 권장 |
| 국가법령정보센터 Open API 등 | 법령·공공데이터 | 4단계 | 각 기관 API 이용 신청·키 발급 필요(이용약관 확인) |
| Web Push(VAPID) | 알림 | 6단계 | 브라우저·OS 지원 범위 확인 필요 |

---

## 8. 환경변수

`.env.example` 참조. 요약:

| 변수 | 공개 여부 | 설명 |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_*` (6개) | 공개 | Firebase 웹 앱 구성 |
| `FIREBASE_ADMIN_PROJECT_ID / CLIENT_EMAIL / PRIVATE_KEY` | **비밀** | 서버 Admin SDK |
| `INITIAL_SUPER_ADMIN_EMAILS` | 비밀 권장 | 최초 최고관리자 이메일(쉼표 구분) |
| `DEFAULT_ORG_ID` | 서버 | 기본 조직 ID (`default`) |
| `OPENAI_API_KEY`, `OPENAI_ORG_ID` | **비밀** | OpenAI |
| `OPENAI_TEXT_MODEL`, `OPENAI_IMAGE_MODEL` | 서버 | 기본 모델(관리자 설정으로 대체 가능) |
| `NEXT_PUBLIC_USE_FIREBASE_EMULATOR` 등 | 개발 | 로컬 에뮬레이터 |

---

## 9. 예상 운영 비용 및 비용 발생 항목

> 아래 금액은 **추정 예시**이다. 각 서비스의 최신 공식 요금표를 반드시 확인한다. 앱의 기본 AI 단가도 예시값이며 관리자가 검증 후 입력해야 한다.

| 항목 | 과금 기준 | 개인·소규모 사용 예상 |
|---|---|---|
| Vercel | Hobby(개인·비상업) 무료 / 회사 업무용은 Pro 요금제 대상 | 회사 사용 시 Pro 요금 |
| Firebase Firestore | 문서 읽기·쓰기·저장 용량 | 무료 한도 내 가능성이 높음 |
| Firebase Storage | 저장 용량·다운로드 전송량 | 이미지 수천 장 수준이면 월 수 달러 이하 예상 |
| OpenAI 텍스트 | 입력/출력 토큰 | 기획·스토리·교안 생성은 건당 수 센트 이하 예상 |
| **OpenAI 이미지** | 장수 × 품질 × 해상도 (**주요 비용**) | 예: 웹툰 월 4편 × 8컷 × (최초 1 + 수정 2회) = 96장 → 기본 예시 단가 기준 보통 품질 약 $4, 높은 품질 약 $16~24 |
| 법령·공공데이터 API | 대부분 무료(신청 필요) | - |

비용 통제 수단: 월 한도·경고 비율·초과 시 차단(1단계 구현), 생성 전 예상 비용 확인(2단계), 품질·해상도 선택, 중복 실행 방지, 동일 요청 결과 재사용.

---

## 10. 단계별 개발 계획

각 단계 종료 시: 단위·Rules·E2E 테스트 → 오류 수정 → 본 문서 §12 갱신 → GitHub 커밋.

### 1단계: 기본 시스템 구축 — ✅ 완료 (2026-12-13)
프로젝트 초기화, 로그인, Firebase 연결, 대시보드, 사이드바, 프로젝트 관리(콘텐츠 제작 이력), 환경설정, 브랜드 관리,
권한·보안 규칙, **AI 사용량 기록·월 한도·중복 방지 기반**, PWA 설치 지원.

### 2단계: 핵심 웹툰 제작 — ✅ 완료 (2026-12-13)
1. 캐릭터 라이브러리(설정·참조 이미지 업로드, 공식 캐릭터) · 배경/이미지 라이브러리 기본
2. 웹툰 프로젝트 마법사 STEP 1~3 (기본정보, 자료 업로드·분석·익명화, 캐릭터 선택)
3. STEP 4 AI 스토리 생성·수정 지시 (`generateText` 재사용, JSON 스키마 출력)
4. STEP 5 콘티 (컷 CRUD, @dnd-kit 드래그 정렬, 컷별 프롬프트 자동 구성)
5. STEP 6 이미지 생성: 예상 비용 확인 → 단일/선택/전체 생성 → 컷별 버전 관리·복원·비교,
   참조 이미지(캐릭터·배경·기존 컷) 적용, 마스크 기반 부분 수정 + 선택 영역 외부 합성 보존
6. STEP 7 편집기(Konva.js): 컷 배치, 말풍선·텍스트(Noto Sans KR)·로고·도형 레이어, 잠금, 실행취소, 자동 저장
7. STEP 8 출력: PNG/JPG/PDF/컷별 이미지/ZIP/프로젝트 JSON, 해상도 부족 경고(300DPI 기준), 실제 재해 기반 안내문 템플릿
8. 프롬프트 라이브러리 기본

### 3단계: 콘텐츠 제작 확장 — ✅ 완료 (2026-12-13)
1. 공용 디자인 편집기(좌측 도구 · 중앙 캔버스 · 우측 속성/레이어 + AI 편집 패널) — 웹툰 편집기도 이 편집기로 이전
2. 디자인 템플릿: 슬롯(title·subtitle·slogan·body·rules·causes·image·logo·footer·pageNo·notice·panel:N) 기반 내장 템플릿, 사용자 템플릿 저장·재사용, 비례 조정
3. 포스터 제작소: 유형 14·디자인 9, A4/A3/사용자 지정, AI 문구 제안 → 대표 이미지 → 편집(AI 편집) → 실제 용지 크기 PDF
4. 카드뉴스 제작소: 기본 8쪽 구성, AI 전체 구성 → 디자인 반영 → 이미지 일괄 생성 → 페이지별 편집·AI 다시 생성
5. 홈페이지 게시자료: 원본 렌더링 이미지 + AI 게시글 + 썸네일(비율별·사용자 지정) + 미리보기 + ZIP, 게시 완료 수동 기록
6. 원소스 멀티유즈: `topics`(버전·이력) → 결과물 생성(`projects.sourceRef`) → 원본 변경 시 '변경 확인 필요'(자동 변경 없음)

### 4단계: 안전보건 전문 기능
산업재해 사례 DB(문서 업로드 → AI 추출, 미확인 표시), 법령 DB(공식 API·URL 등록·검증상태), 안전수칙·업종별 위험요인,
정보수집센터, AI 콘텐츠 기획실(주제 추천·중복 검사), AI 콘텐츠 검토(5단계 판정, 면책 표시, 자동 수정 없음).

### 5단계: 교육 콘텐츠 제작
교육자료 제작소(교안·강사용·배포용, 위험성평가 5×4), PPTX(편집 가능한 도형·표)·DOCX·PDF 생성, TBM 제작소(3/5/10분, A4 1장), 퀴즈, 전자책(PDF·EPUB).

### 6단계: 운영 자동화
콘텐츠 캘린더(월/주/목록, 반복 일정), 정기 주제 추천, 예약 제작(작업 큐 + Cron, 재시도·중복 방지·취소·이력), Web Push 알림,
검토·승인 관리, 통계·분석, 비용 관리 고도화(실제 사용량 API 연동 가능 여부 확인).

---

## 11. 주요 기술적 제약사항과 대체 방안

| 제약 | 영향 | 대응 |
|---|---|---|
| 이미지 모델의 캐릭터 일관성 한계 | 컷마다 외형이 달라질 수 있음 | 캐릭터 참조 이미지·고정 설정 프롬프트 자동 주입, 기존 컷 참조, 결과 비교·버전 복원, 수동 편집기 제공. 한계를 화면에 안내 |
| 부분 수정 시 영역 외부 완벽 보존 불가 | 모델이 전체를 미세하게 재생성 가능 | 마스크 편집 후 **선택 영역만 원본에 합성**(클라이언트 캔버스 합성)으로 외부 픽셀 보존. 지원 여부는 사용 모델 문서 확인(일부 모델은 마스크 미지원) |
| 이미지 내 한글 텍스트 품질 | 오탈자 | 텍스트 없는 이미지 생성 + 편집기 텍스트 레이어(기본 정책) |
| 300DPI 인쇄 | 생성 해상도(약 1~1.5K px)로는 A4 300DPI(2480×3508) 미달 | 출력 시 DPI 계산·경고, 업스케일은 별도 선택 기능으로 제공 검토 |
| Vercel 함수 실행 시간 | 이미지 생성이 오래 걸릴 수 있음 | 컷 단위 개별 요청 + 진행률 표시, 필요 시 `maxDuration` 설정(요금제 한도 확인), 장시간 일괄 작업은 작업 큐로 분리 |
| Vercel Cron 빈도 | 요금제별 실행 빈도 제한 | 6단계에서 요금제 확인 후 Cron + Firestore 작업 큐(잠금·재시도), 필요 시 Cloud Scheduler 대안 |
| 공공기관 정보 수집 | API 미제공 사이트 크롤링은 약관 위반 가능 | 공식 API 우선, 미제공 기관은 URL 등록·수동 업로드. 검증상태·출처 필수 |
| 법령·사실 정확성 | AI 생성 오류 가능 | 출처 없는 조문·사례는 "미검증" 경고, 최종 검토·전문가 검토 판정 단계 |
| 실제 API 사용량 조회 | 조직 단위 Usage API는 관리자 키 등 별도 권한 필요 | 응답 usage 기반 예상 비용 기록을 기본으로, 공식 Usage API 연동은 6단계 검토 |
| Web Push | iOS는 홈 화면에 설치한 PWA에서만 지원 | 브라우저별 권한 확인 후 제공, 미지원 시 앱 내 알림 |
| EPUB 생성 | 이미지 중심 전자책은 리플로우 제약 | 고정 레이아웃 EPUB 또는 PDF 권장 안내 |

---

## 12. 구현 현황 (기능별 완료/미완료/테스트)

범례: ✅ 완료 · 🟡 부분 구현 · ⏳ 미구현(예정 단계) · 🧪 자동 테스트 있음

### 1단계 (완료)
| 기능 | 상태 | 테스트 | 비고 |
|---|:-:|:-:|---|
| Next.js 16 + TS + Tailwind v4 + shadcn 스타일 UI | ✅ | 빌드·lint·tsc | |
| 이메일 회원가입·로그인·비밀번호 재설정, Google 로그인 | ✅ | 🧪 E2E(이메일) | Google은 실제 Firebase 프로젝트에서 공급자 활성화 필요(에뮬레이터 미검증) |
| 이메일 인증 메일 발송 | ✅ | - | 최고관리자 부트스트랩 조건 |
| 로그인 부트스트랩·역할 서버 결정 | ✅ | 🧪 E2E | |
| Firebase 미설정 시 설정 안내 화면 | ✅ | 수동 확인 | |
| 사이드바(26개 메뉴·아이콘·접기/펼치기·모바일 드로어·권한별 노출) | ✅ | 🧪 E2E | |
| 라이트/다크/시스템 테마, 반응형 | ✅ | 🧪 E2E 스크린샷 | |
| 통합 대시보드: 8개 현황 카드(클릭 이동), 최근 프로젝트, 제작 예정, 월별·유형별 차트, 미니 캘린더, 계절 이슈, AI 비용 카드, 빠른 제작 | ✅ | 🧪 E2E | AI 추천 주제·재해사례·법령 카드는 4단계 안내로 표시 |
| 프로젝트(콘텐츠 제작 이력): 생성·자동저장·검색·상태/유형 필터·태그·즐겨찾기·복제·휴지통·복원·영구삭제 | ✅ | 🧪 E2E·Rules | |
| 버전 저장·이전 버전 복원(복원 전 자동 백업) | ✅ | 🧪 E2E·Rules | |
| 검토 의견·상태 변경·승인 | ✅ | 🧪 E2E·Rules | AI 검토는 4단계 |
| 브랜드 관리(다중 브랜드, 원본 로고 업로드, 색상·폰트·문구, 기본 지정) | ✅ | 🧪 E2E·Rules | 공식 캐릭터·기본 템플릿 연결은 2·3단계 |
| 환경설정: 서비스명·로고, 사용자 역할·비활성화, AI 모델, 비용 기준, 시스템 상태 | ✅ | 🧪 E2E | |
| Firestore/Storage Security Rules | ✅ | 🧪 23개 Rules 테스트 | |
| 서버 권한 검증(requirePermission), 감사 로그 | ✅ | 🧪 E2E(403/401) | 감사 로그 조회 화면은 6단계 |
| AI 게이트웨이(모델 결정·예상 비용·월 한도·중복 방지·사용량 기록) | ✅ | 🧪 단위 + E2E(미설정 503) | 실제 OpenAI 호출은 API Key가 없어 이 환경에서 미검증 |
| AI 사용량 및 비용 관리 화면 | 🟡 | 수동 | 월 집계·일별·모델별·프로젝트별·기록. 실제 Usage API 연동은 6단계 |
| PWA(매니페스트·아이콘·서비스워커·오프라인 페이지) | ✅ | 빌드 확인 | 서비스워커는 프로덕션 빌드에서만 등록 |
| 미구현 메뉴 단계 안내 페이지 | ✅ | 🧪 E2E | 목업 대신 구현 예정 기능 표시 |

### 2단계 (완료)
| 기능 | 상태 | 테스트 | 비고 |
|---|:-:|:-:|---|
| 캐릭터 라이브러리: 설정(이름·유형·역할·성격·말투·고정 외형·복장·보호구), 정면/측면/후면/전신/표정 참조 이미지 업로드 | ✅ | 🧪 E2E·Rules | 공식 캐릭터 지정은 관리자만(Rules) |
| 캐릭터 참조 이미지 AI 생성(정면 이미지 참조, 비용 확인) | ✅ | 🧪 E2E(모의 API) | 실제 모델의 일관성은 미검증 |
| 배경 라이브러리 / 이미지 라이브러리(업로드·분류·태그·출처·라이선스·즐겨찾기·사용횟수) | ✅ / 🟡 | 🧪 E2E·Rules | 이미지 라이브러리는 기본 관리만(AI 생성·검색 고도화는 3단계) |
| 프롬프트 라이브러리(유형·즐겨찾기·버전 이력·복원, 콘티에서 불러오기) | ✅ | 🧪 E2E | |
| STEP 1 기본정보(제목·시리즈·회차·주제·대상·브랜드·업종·재해유형·그림체·컷 규격·컷 수·실제 사례 여부) | ✅ | 🧪 E2E | 웹툰 생성 시 제작 이력(projects)에도 등록 |
| STEP 2 자료 업로드(txt/pdf/docx/pptx 텍스트 추출) → 자동 익명화(이름·연락처·주민번호·이메일·사업자번호·차량번호·주소·나이) → 사용자 검토·동의 → AI 분석 | ✅ | 🧪 단위 5 + E2E | 원문은 저장·전송하지 않음. 서버에서 고위험 정보 재검사(422). 스캔 이미지 OCR은 미지원 |
| STEP 3 등장 캐릭터·배경 선택 | ✅ | 🧪 E2E | |
| STEP 4 AI 스토리 생성·수정 지시(제안 → 사용자가 적용), 미검증 경고 확인 | ✅ | 🧪 E2E(모의 API) | AI 결과는 자동 저장하지 않음 |
| STEP 5 콘티: 컷 추가·삭제·드래그 정렬, 장면·동작·대사·카메라·배경, 컷별 프롬프트 자동 구성(캐릭터 고정 외형·배경·그림체·이미지 정책), 자동 저장 | ✅ | 🧪 단위 3 + E2E | 드래그 정렬은 수동 확인 |
| STEP 6 이미지 생성: 예상 비용 확인 → 단일/선택/미생성 전체, 참조 이미지(캐릭터·배경·이전 컷), 버전 목록·복원·비교, 직접 업로드 | ✅ | 🧪 E2E(모의 API) | 일괄 생성은 컷별 순차 요청 + 진행률 |
| STEP 6 마스크 부분 수정 + 선택 영역 외부 원본 픽셀 합성 보존 | ✅ | 🧪 E2E(픽셀 검증) | 마스크 지원 여부는 이미지 모델에 따라 다름 |
| STEP 7 편집기(Konva): 자동 배치, 컷·말풍선(둥근/외침/생각/네모, 꼬리 이동)·텍스트(Noto Sans KR)·로고(브랜드 원본)·이미지·도형 레이어, 순서·숨김·잠금, 실행취소/다시실행, 자동 저장, 단축키 | ✅ | 🧪 단위 3 + E2E | 동시 편집 시 마지막 저장 우선 |
| STEP 8 출력: PNG/JPG(배율 1~3), PDF(A4 분할), 페이지 ZIP, 컷별 이미지 ZIP, 프로젝트 JSON, DPI 표시·300DPI 미달 경고, 실제 사례 재구성·AI 생성 안내문 | ✅ | 🧪 E2E(파일 검증) | 검토 확인 체크 전 다운로드 차단 |
| 비용 확인 대화상자(예상 비용·이번 달 사용액·한도 초과 시 실행 차단) | ✅ | 🧪 E2E(409·402) | |

### 3단계 (완료)
| 기능 | 상태 | 테스트 | 비고 |
|---|:-:|:-:|---|
| 공용 디자인 편집기(좌 도구·중앙 캔버스·우 속성/레이어, 실행취소, 자동 저장, 이탈 시 저장, 단축키), 웹툰 편집기 이전 + 컷 배치 템플릿 선택 | ✅ | 🧪 E2E(2·3단계) | 웹툰 편집 E2E(21개)로 회귀 확인 |
| AI 편집 패널: 자연어 지시 → 비용 확인 → 수정안·변경 내용 표시 → [적용] 시에만 반영(실행취소 가능) | ✅ | 🧪 E2E(모의 API) | 포스터·카드뉴스 페이지·게시글. 웹툰은 2단계 스토리 수정 지시 사용 |
| 디자인 템플릿: 포스터 4·안내문 2·캠페인·카드 3·썸네일 2 + 웹툰 배치 5종(세로·4·6·8·12컷), 미리보기, 사용자 템플릿 저장·재사용·이름 변경·삭제(확인) | ✅ | 🧪 단위 + E2E + Rules | 교육 PPT·TBM·전자책 템플릿은 5단계 |
| 포스터: 유형 14·디자인 9, A4/A3/가로/사용자 지정(mm), AI 문구 제안·적용·검토 체크, 대표 이미지 AI 생성·업로드·버전 선택, 템플릿 다시 적용, 디자인 문구 반영(확인) | ✅ | 🧪 E2E(모의 API) | |
| 포스터 출력: PNG/JPG(배율 1~3), PDF(실제 용지 mm), JSON, 검토 확인 전 차단 | ✅ | 🧪 E2E(A3 PDF 크기·3508×4960px) | |
| 카드뉴스: 3~20쪽·구성 변경, 1:1·4:5·9:16, AI 전체 구성·적용, 디자인 반영(이미지 유지), 빈 페이지 이미지 일괄 생성(1회 비용 확인·진행률·402 시 중단), 페이지별 AI 다시 생성·AI 편집·이미지 | ✅ | 🧪 단위 + E2E | |
| 카드뉴스 출력: 페이지 PNG/JPG ZIP, PDF(여러 쪽), JSON | ✅ | 🧪 E2E(ZIP 8장·PDF 8쪽) | |
| 홈페이지 게시자료: 원본(웹툰 1600px 분할·포스터·카드) 렌더링, AI 게시글(법령 '미검증'), 대체 텍스트, SEO, 썸네일(비율 4종 + 사용자 지정, 편집기), 샌드박스 미리보기, ZIP, HTML·텍스트 복사, 게시 완료 기록(확인 후, 외부 전송 없음) | ✅ | 🧪 단위(HTML 이스케이프·URL) + E2E(ZIP 내용) | 자동 게시 없음 |
| 원소스 멀티유즈: 주제 등록(개인정보 점검·익명화), 버전·이력, 결과물 생성(웹툰 사고편·수칙편, A3 포스터, 8쪽 카드뉴스, 게시자료), 연결 목록, 변경 확인 필요 표시·확인 완료 | ✅ | 🧪 단위 + E2E + Rules | 재해사례 DB 연결은 4단계, 교육자료·TBM·퀴즈·전자책은 5단계 |
| Firestore Rules: contents(프로젝트 유형 일치·소유자), designTemplates, topics(버전 +1만), sourceRef 확인 | ✅ | 🧪 Rules 4개 | |
| 프로젝트 상세·웹툰 화면의 원소스 배너, 프로젝트에서 각 제작소 열기 | ✅ | 🧪 E2E | |

### 4~6단계 (미구현)
요청서 항목 중 1~3단계 범위를 제외한 기능은 ⏳. 사이드바에 단계 표시(예: "4단계")가 붙어 있다.

### 2단계 미검증·제약 사항
- 실제 OpenAI 호출(텍스트·이미지 품질, 캐릭터 일관성, 마스크 편집 지원)은 API Key가 없어 **모의 서버(e2e/mock-openai.mjs)로만 검증**했다. 운영 전 환경설정 → 연결 테스트와 실제 컷 1장 생성으로 확인 필요.
- 생성 해상도(최대 1536px)로는 A4 300DPI 인쇄에 미달할 수 있어 출력 화면에서 경고한다(업스케일 미제공).
- 이미지 라이브러리의 AI 생성·태그 검색 고도화, 캐릭터 포즈 세트는 이후 단계에서 확장.

### 3단계 미검증·제약 사항
- 실제 OpenAI 호출(문구 품질, 이미지 품질)은 **모의 서버로만 검증**했다. 운영 전 포스터 1장·카드뉴스 1세트로 확인 필요.
- AI 이미지 해상도(최대 1536px)는 A3 300DPI 출력(3508×4960px)에서 확대되어 흐릴 수 있다. 글자·도형·로고는 출력 배율로 렌더링되어 선명하다. 업스케일은 미제공.
- 글자 크기 자동 맞춤은 글자 폭 근사치 기반이라 일부 글꼴·영문 혼합에서 약간 넘치거나 작을 수 있다(편집기에서 조정).
- 관련 법령은 항상 '미검증'으로 표시된다(법령 DB 검증은 4단계).
- 게시자료의 이미지는 브라우저에서 렌더링(웹 게시용 최대 1200px, 웹툰은 1600px 높이로 분할)한다.
- 웹툰 사용자 템플릿은 컷 자리(panel:N) 매핑만 적용하며, 컷 수가 다르면 부족분은 자동 배치로 보충한다.
- 동시 편집 시 마지막 저장이 우선한다(실시간 공동 편집 없음).
- 브랜드 로고가 들어간 포스터 출력은 단위 테스트로만 확인했고 E2E에는 포함하지 않았다. 썸네일 사용자 지정 크기 UI, HTML 클립보드 복사, 웹툰 세로형 외 배치 선택 UI도 E2E 미포함.
- 교육 PPT·TBM·전자책 템플릿은 5단계에서 제공(템플릿 화면에 '예정' 표시).

---

## 13. 테스트 계획

| 종류 | 명령 | 내용 | 1단계 결과 |
|---|---|---|---|
| 정적 검사 | `npm run lint`, `npm run typecheck` | ESLint(react-hooks 포함), TypeScript | 통과 |
| 단위 테스트 | `npm run test:unit` | 권한 매트릭스, 비용 계산·한도 판정, 설정 병합, 업로드 검증, 멱등키, 입력 스키마, (2단계) 익명화·프롬프트 구성·편집기 자동 배치, (3단계) 규격·DPI, 템플릿 슬롯·글자 맞춤·비례 조정, 포스터·카드 구성, 게시 HTML 이스케이프·URL, 원소스 버전 비교, 웹툰 격자 배치 | 44개 통과 |
| 보안 규칙 | `npm run test:rules` | Firestore/Storage 에뮬레이터 + `@firebase/rules-unit-testing` (2단계: 캐릭터 공식 지정, 라이브러리 소유권, 에피소드·컷 소유권, 프로젝트 Storage 소유권 / 3단계: 콘텐츠·템플릿·원소스·변경 확인) | 30개 통과 |
| E2E | `npm run test:e2e` | 1단계(`e2e/stage1.e2e.mjs`): 가입→프로젝트→버전→브랜드→설정→권한→API 차단→모바일·다크 / 2단계(`e2e/stage2.e2e.mjs`): OpenAI 모의 서버로 캐릭터→배경→프롬프트→웹툰 STEP 1~8 전체, 마스크 합성 픽셀 검증, 출력 파일 검증, 409·402·403·422 / 3단계(`e2e/stage3.e2e.mjs`): 원소스(익명화)→A3 포스터(AI 문구·이미지·AI 편집·템플릿 저장·PDF/PNG 크기)→카드뉴스 8쪽(일괄 이미지·페이지 재생성·ZIP/PDF)→템플릿 재사용→게시자료(ZIP 내용)→원소스 변경 확인→원소스 웹툰, 409·422·403 | 1단계 23개 + 2단계 21개 + 3단계 20개 통과 |
| 빌드 | `npm run build` | 프로덕션 빌드(프리렌더 검증) | 통과 |
| 수동 | 실제 Firebase/OpenAI 프로젝트 | Google 로그인, 실제 AI 연결 테스트, Vercel 배포 | 사용자 환경 설정 후 수행 필요 |

단계별 추가 계획:
- 2단계(수행): OpenAI 모의 서버 기반 E2E, 편집기 레이어·실행취소 E2E, 출력 파일 검증(PNG 크기·PDF 페이지 수·ZIP·JSON). 실제 키 수동 테스트는 운영 환경에서 필요.
- 3단계(수행): 모의 API 기반 E2E, 출력 파일 검증(PDF 용지 크기·PNG 픽셀·ZIP 구성·HTML 내용).
- 5단계: PPTX/DOCX/EPUB 산출물 파싱 검증.
- 6단계: 작업 큐 중복 실행·재시도·취소 테스트, Cron 엔드포인트 인증 테스트.

### 1단계 테스트 중 발견·수정한 결함
| 결함 | 원인 | 조치 |
|---|---|---|
| 새 프로젝트 대화상자에서 입력 중 내용이 지워짐 | 브랜드 목록 재로드 시 폼 초기화 effect가 다시 실행 | 대화상자 열릴 때마다 폼을 새로 마운트, 기본 브랜드는 미선택 시에만 지정 |
| 대시보드 카드·빠른 제작 링크로 재진입 시 필터/대화상자 미반영 | Next.js 16 Activity가 이전 화면 상태를 유지 | URL 파라미터 변경을 상태에 동기화 |
| 회원가입 시 입력한 이름이 프로필에 반영되지 않음 | 프로필 부트스트랩이 이름 설정보다 먼저 실행 | 이름 설정 후 토큰 갱신·프로필 재동기화, 서버에서 기본 이름이면 갱신 |
| 버전 저장 중 진행 표시 없음 | 서버 확인 전까지 대화상자 유지 | 저장 버튼에 진행 표시·중복 클릭 방지 |
| 인증 API가 빌드 시 프리렌더 시도 | Cache Components의 GET 핸들러 프리렌더 | 공통 핸들러에서 `connection()` 호출 |

### 2단계 테스트 중 발견·수정한 결함
| 결함 | 원인 | 조치 |
|---|---|---|
| 이미지 API가 사용량(usage)을 반환하지 않으면 생성 이미지는 저장됐는데 502 오류 표시 | 사용량 기록에 `undefined` 필드가 포함되어 Firestore 쓰기 실패 | 사용량 기록 시 `undefined` 필드 제거 |
| 스토리 생성 시 비용 확인 창이 비용을 표시하지 못함 | 예상 입력 글자 수가 소수(정수 검증 실패) | 정수로 반올림 |
| 출력 화면 검토 확인 체크박스가 즉시 체크되지 않음 | Firestore 저장 후에만 상태 반영 | 낙관적 상태 반영 후 저장, 실패 시 되돌림 |
| 익명화: "반장이"처럼 직함 뒤 조사가 붙은 이름 미탐지, "업체 근로자" 오탐 | 정규식 경계 조건 | 조사 1자 허용, 비이름 단어 목록 확장(단위 테스트 추가) |
| 편집기 실행취소 버튼 상태가 렌더링 중 ref를 읽음 | React 규칙 위반(lint) | 이력 상태를 별도 state로 동기화 |

### 3단계 테스트 중 발견·수정한 결함
| 결함 | 원인 | 조치 |
|---|---|---|
| 편집기 도구·패널 및 카드뉴스 페이지 저장 함수가 렌더링 중 ref를 읽음 | React 규칙 위반(lint) | 저장은 이벤트 시점에만 최신 상태(ref)를 읽도록 변경 |
| 원소스에서 만든 게시자료에 주제 연결이 빠질 수 있음 | 게시자료 생성 대화상자에 원소스 선택이 없음 | 모든 유형에 원소스 선택 표시(`?topic=` 자동 연결) |
| 원소스 변경 확인 후 상세 화면 편집 폼이 이전 버전에 머무름 | 폼 초기값이 최초 로드 시에만 설정 | 수정 중이 아닐 때 새 버전으로 동기화 |
| 1단계 E2E가 '포스터 = 개발 예정 메뉴'를 전제 | 3단계로 포스터 제작소가 실제 화면이 됨 | 개발 예정 확인을 교육자료(5단계) 기준으로 변경 |
| 빌드 시 템플릿·게시 HTML 모듈 타입 오류 | `flatMap` 추론, 필터 비교 | 명시적 타입·`typeof` 검사 |
