# SAFETY CONTENT STUDIO — 개발 계획서 (DEVELOPMENT_PLAN)

> AI 안전보건 콘텐츠 통합 제작소 · 최종 갱신: 2026-12-15 · 현재 단계: **6단계 완료 + 로컬 전용(개인 PC) 설치판으로 전환**
>
> **2026-12-15 운영 방식 변경:** 클라우드(Vercel·Firebase 프로젝트) 배포를 중단하고 Windows 10/11 개인 PC 전용 설치판으로 전환했다. 아래 설계의 Firebase(Auth·Firestore·Storage)는 PC 안에서 실행되는 Firebase Emulator Suite가 담당하며, 보안 규칙·서버 권한 검증은 그대로 적용된다. 상세: [§14 로컬 전용 설치판](#14-로컬-전용-설치판-2026-12-15). Vercel 관련 서술은 이전 운영 방식의 기록이다.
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
14. [로컬 전용 설치판](#14-로컬-전용-설치판-2026-12-15)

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
│   │   │   ├── accidents/ laws/ safety-rules/ hazards/ intel/   # (4단계) 안전보건 정보
│   │   │   ├── planner/            # (4단계) AI 콘텐츠 기획실(목록·[id] 계획서)
│   │   │   ├── reviews/            # (4단계) AI 검토 기록(목록·[id] 결과)
│   │   │   ├── education/ tbm/ quiz/ ebook/   # (5단계) 목록 + [id] 스튜디오
│   │   │   ├── calendar/           # (6단계) 콘텐츠 캘린더(월·주·목록)·예약 작업·정기 주제 추천 탭
│   │   │   ├── notifications/      # (6단계) 알림 센터·Web Push 설정
│   │   │   └── analytics/          # (6단계) 통계·분석(CSV) — 모든 메뉴 구현으로 '개발 예정' 안내 라우트([module]) 제거
│   │   └── api/                    # Route Handlers (서버)
│   │       ├── me/                 # 로그인 부트스트랩·프로필
│   │       ├── admin/users/        # 사용자·역할 관리
│   │       ├── settings/           # 조직 설정
│   │       ├── ai/status|test/     # AI 상태·연결 테스트
│   │       ├── accidents/ laws/ intel/ planner/ reviews/   # (4단계) 추출·법령 API·수집·기획·검토
│   │       ├── contents/[id]/generate/   # (5단계) 교육자료·TBM·퀴즈·전자책 머리말 AI 생성(제안)
│   │       ├── schedules/ jobs/ cron/tick/ ops/   # (6단계) 예약 작업·작업 큐·크론·수동 처리·상태
│   │       ├── push/ projects/[id]/workflow/ usage/openai-costs/   # (6단계) Web Push, 검토·승인, 실제 비용
│   │       └── health/             # 설정 점검
│   ├── components/
│   │   ├── ui/                     # shadcn/ui 스타일 기본 컴포넌트
│   │   ├── layout/                 # AppShell, Sidebar, Topbar, 상태 화면
│   │   ├── projects/               # 프로젝트 공용 컴포넌트
│   │   ├── webtoon/                # (2단계) 웹툰 단계별 화면
│   │   ├── design/                 # (3단계) 공용 디자인 편집기(좌 도구·중앙 캔버스·우 속성/레이어), Konva 렌더러
│   │   ├── content/                # (3단계) 스튜디오 틀, AI 편집 패널, 이미지·출력 패널, 원소스 배너
│   │   ├── poster/ cardnews/ publishing/ templates/ osmu/   # (3단계) 제작소별 화면
│   │   ├── knowledge/              # (4단계) 출처·검증 표시, 개인정보 확인, 전후 비교 공용 컴포넌트
│   │   ├── accidents/ laws/ intel/ planner/ review/   # (4단계) 화면
│   │   ├── education/              # (5단계) 교육자료·TBM·퀴즈 스튜디오, 기본정보 폼(참고자료 익명화), 교육자료 편집기
│   │   ├── ebook/                  # (5단계) 전자책 스튜디오, 수록 콘텐츠 불러오기·렌더링·PDF/EPUB 저장(build.ts)
│   │   ├── calendar/ notifications/ analytics/   # (6단계) 캘린더·반복 편집·예약 작업·작업 이력, 알림 벨·센터, 통계
│   │   └── review/ (workflow-panel, review-center) # (6단계) 검토·승인 워크플로·검토 센터
│   ├── lib/                        # 클라이언트·공용 모듈
│   │   ├── auth/                   # roles.ts(권한 매트릭스), auth-provider.tsx
│   │   ├── config/                 # nav.ts(메뉴), defaults.ts(기본 설정·업로드 정책)
│   │   ├── data/                   # Firestore 데이터 계층 (projects, brands, storage...)
│   │   ├── domain/                 # 타입·상수·계절 이슈 (content.ts: 3단계 규격·유형)
│   │   ├── design/                 # (3단계) 내장 템플릿, 슬롯 채우기·글자 맞춤·비례 조정, 콘텐츠 구성
│   │   │                           # (5단계) edu-templates.ts(교육 PPT·TBM·전자책 표지), education.ts(슬라이드·TBM·퀴즈 자동 구성, 표 레이어)
│   │   ├── content/                # (3단계) AI JSON 스키마, 게시 HTML
│   │   ├── knowledge/              # (4단계) 추출·추천·계획서·검토 AI JSON 스키마
│   │   ├── export/                 # (5단계) PPTX(pptxgenjs, 편집 가능한 글상자·표·노트), DOCX(docx), 교육 문서 블록
│   │   ├── ebook/                  # (5단계) 쪽 배치(paginate.ts: 표지·머리말·자동 목차·쪽 번호·판권), EPUB 3(epub.ts)
│   │   ├── ai/                     # 비용 계산·멱등키 (순수 함수)
│   │   ├── calendar/               # (6단계) 반복 규칙(KST)·입력 스키마·표시 항목 구성
│   │   ├── ops/                    # (6단계) 작업 상태 전이·재시도, 알림 시점, 워크플로 전이, 예상 비용, 통계·CSV, Costs API 해석
│   │   ├── firebase/               # 클라이언트 SDK 초기화
│   │   └── validation/             # zod 스키마·업로드 검증
│   └── server/                     # 서버 전용 (server-only)
│       ├── firebase-admin.ts, auth.ts, api.ts, audit.ts, settings.ts
│       ├── law-api.ts, safe-fetch.ts, intel.ts   # (4단계) 국가법령정보센터 Open API, SSRF 방지 수집, RSS 해석·중복 제거
│       ├── knowledge.ts, planner.ts, review.ts  # (4단계) 조직 문서 조회, 기획 문맥, 검토 대상·규칙 점검
│       ├── education.ts            # (5단계) DB 근거(재해사례·법령·수칙·위험요인) 정리, AI 법령·사례 대조
│       ├── ops/                    # (6단계) queue.ts(작업 큐·임대·재시도·취소), tick.ts(크론), handlers.ts(작업 종류별 실행),
│       │                           #         schedules.ts, notify.ts, push.ts(VAPID), session.ts(실행 시 권한 재확인)
│       ├── content-copy.ts, content-generate.ts   # (6단계) 문구·교육 생성 공용 함수(API·예약 작업 공용)
│       └── ai/                     # openai.ts, guard.ts(한도·중복), usage.ts(기록)
├── tests/unit/                     # 단위 테스트 (vitest)
├── tests/rules/                    # Security Rules 테스트 (에뮬레이터)
├── e2e/                            # E2E 시나리오 (Playwright + 에뮬레이터)
├── firestore.rules / storage.rules / firestore.indexes.json / firebase.json
├── vercel.json                     # (6단계) Vercel Cron(매일 00:00 UTC = 09:00 KST)
└── public/ (sw.js: 캐시·푸시 수신·알림 클릭, offline.html, icons/)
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
| ✅ `contents/{id}` | projectId(불변), kind(poster/cardnews/publishing/education/tbm/quiz/ebook, 불변·프로젝트 contentType과 일치), step, title, basics{유형·규격·디자인·템플릿·브랜드·캐릭터 등}, copy(사용자가 적용한 문구), copyMeta{generatedBy, model, verified, revisions[]}, pages[{id, role, label, doc}](≤60), images[{id, path, url, kind, target, prompt, model, quality, size, costUsd}](≤300), reviewChecked, published{url, at, by} | N:1 projects(프로젝트와 함께 생성) | 클라이언트(Rules: 프로젝트 소유자·관리자) + 서버(AI 이미지 추가) |
| ✅ `contents` (5단계 유형별 copy) | education: copy=EducationMaterial{lessonPlan, instructorGuide, slides[{layout, title, bullets, notes(강사 설명), minutes, table{headers, rows[{cells}]}, imagePrompt}], hazards[{가능성 1~5, 중대성 1~4, controls}], comparisons, cases[{caseId, fromDb, verified, sourceName}], laws[{obligation, appliesTo, effectiveAt, matchedRefId, verified}], mcq, ox, activities, summary, handout}, finalReview{checks[], by, at} / tbm: copy=TbmSheet{hazards, checks, controls, ppe, emergency, discussion, keyMessage, script[{time, text}]} / quiz: copy={mcq, ox}, basics.educationId / ebook: copy={preface, chapters[{title, items[{type, ref{kind, id, title}, title, text, display}]}], references[{text, url}]}, pages=[표지] | 표 행은 Firestore가 배열 안의 배열을 저장하지 못해 `{cells}` 객체로 저장 | 클라이언트(Rules) |
| ✅ `webtoonEpisodes/{id}` | projectId(불변), basics{title,series,episodeNo,topic,purpose,audience,brandId,industry,accidentType,style,format,panelCount,tone,basedOnRealAccident}, sources{text(익명화본만), findings, confirmedBy/At, analysis}, characterIds[], backgroundIds[], story, storyVerified, editor{layers[],height,background}, reviewChecked, step, ownerId | N:1 projects (프로젝트 생성 시 함께 생성) | 클라이언트(Rules: 프로젝트 소유자·관리자) + 서버(분석 결과) |
| ✅ `webtoonPanels/{id}` | episodeId, projectId, order, scene, action, camera, dialogue[{speaker,text}], caption, characterIds[], backgroundId, prompt, promptEdited, images[{id, path, url, prompt, model, mode(generate/edit/upload), costUsd, createdAt}], currentImageId | N:1 episodes | 클라이언트(텍스트) + 서버(AI 이미지 추가) |
| ✅ `characters/{id}` | name, type, role, personality, speech, appearance(고정 외형), outfit, ppe, images{front,side,back,full,expression}(StoredFile), referencePrompt, isOfficial(관리자만), usageCount | | 클라이언트(Rules) + 서버(AI 참조 이미지) |
| ✅ `backgrounds/{id}`, `imageAssets/{id}` | name, category, description, tags[], favorite, source, license, file, usageCount | | 클라이언트(Rules: 소유자·관리자, 사용횟수 +1만 누구나) |
| ✅ `designTemplates/{id}` | kind(webtoon/poster/cardnews/thumbnail/education/tbm/ebook), name, description, doc(레이어·슬롯, 이미지·로고·컷 자리는 비움), usageCount | 내장 템플릿은 코드(`src/lib/design/templates.ts`) | 클라이언트(Rules: 작성자·관리자 수정/삭제, 사용횟수 +1만 누구나) |
| ✅ `topics/{id}` | 원소스 주제: title, topic, industry, accidentType, workType, summary, hazards[], causes[], preventions[], rules[], keyMessage, laws[], notes, version(1부터 +1씩), history[{version, at, by, note, snapshot}](최근 30) | ← projects.sourceRef{kind:"topic", id, title, version} | 클라이언트(Rules: 버전 유지 또는 +1만, 삭제는 관리자) |
| ✅ `prompts/{id}` | title, kind, body, note, tags[], version, history[{version, body, note, at, by}](최근 50개), favorite, usageCount | | 클라이언트(Rules) |
| ✅ 공통 `source` (4단계 정보) | org(law/moel/kosha/datago/otherGov/internal/other), orgName, url, publishedAt, effectiveAt, collectedAt, lastVerifiedAt, status(unverified/needsRecheck/verified/outdated), verifiedBy, verifyNote | 출처 기관·원문 URL·게시일·시행일·수집일·최종 검증일·검증 상태 | '검증 완료'는 검토 권한만(Rules) |
| ✅ `accidentCases/{id}` | title, occurredAt, location, industry, accidentType, workType, overview, result, directCauses[]·indirectCauses[]·rootCauses[]·humanFactors[]·materialFactors[]·managementFactors[], hazards[], preventions[], laws[], fieldStates{필드: missing/extracted/confirmed}, anonymized, attachments[](≤10), extraction{model, at, fileName, unverifiedNotes}, source, tags, deleted | ← topics.caseRef, ← collectedItems.convertedTo | 클라이언트(Rules: 제작자 생성, 소유자·관리자 수정, 검토자는 source만) |
| ✅ `legalReferences/{id}` | lawName, lawType, article, articleTitle, text, summary, obligation(mandatory/recommended/reference), industries[], keywords[], api{lawId, mst, jo}\|null, revisions[{at, by, effectiveAt, text, note}](≤20), source | 국가법령정보센터 연결(api) | 클라이언트(직접 등록) + 서버(API 가져오기·개정 반영, verified) |
| ✅ `safetyRules/{id}` | title, workType, industry, rules[], obligation, laws[], source | | 클라이언트(Rules) |
| ✅ `industryHazards/{id}` | industry, process, hazard, likelihood(0~5), severity(0~4), controls[], seasons[], laws[], source | | 클라이언트(Rules) |
| ✅ `infoSources/{id}` | name, org, kind(rss/manual), url, category, enabled, lastCollectedAt, lastResult{ok, added, duplicates, message} | | 클라이언트(등록) + 서버(수집 결과만) |
| ✅ `collectedItems/{sha256(org\|URL)}` | title, url(정규화), summary, body, category, attachment, source, matchedKeywords[], status(new/reviewed/converted/ignored), duplicateOf, convertedTo{kind, id} | 문서 ID = URL 해시(같은 URL 중복 차단) | 서버만 생성, 클라이언트는 status·convertedTo만 |
| ✅ `intelProfiles/{orgId}` | keywords[](≤50) | | 클라이언트(제작자 이상) |
| ✅ `contentPlans/{id}` | status(draft/planned/started), criteria[], userTopic, industry, accidentType, recommendation{title, topic, reason, contentType, basedOn[{kind, id, title}]}, plan{14개 항목}, planMeta, duplicates[{kind, id, title, score, reasons[]}], duplicateCheckedAt, duplicateDecision{value, targetId, targetTitle, note}, topicId | → topics(planRef) | 클라이언트(Rules: 소유자·관리자) |
| ✅ `reviewRecords/{id}` | projectId, target{kind, id, title}, overall, summary, items[17]{key, verdict, findings[], suggestion, checks[]}, imagesReviewed, model, costUsd, disclaimer, decisions{항목: {value, note, by, at}} | → projects | 서버만 생성(위·변조 방지), 클라이언트는 decisions만 |
| ✅ (교육자료·TBM·퀴즈·전자책) | 별도 컬렉션 대신 `contents`(kind=education/tbm/quiz/ebook)로 구현. 산출 파일(PPTX·DOCX·PDF·EPUB)은 브라우저에서 만들고 서버에 저장하지 않음 | → projects | 5단계 |
| ✅ `calendarEvents/{id}` | title, type(기획·제작·검토·게시·정기교육·캠페인·법령 시행·계절·기타), date(KST YYYY-MM-DD), time(비우면 종일), recurrence{freq none/daily/weekly/monthly/yearly, interval, byWeekday[], monthlyMode date/nthWeekday, nth(1~5, -1=마지막), until}, exdates[](≤200), reminders[분 전](≤5), hasReminders, note, projectId, deleted | → projects | 클라이언트(Rules: 제작자 이상 생성, 소유자·관리자 수정) |
| ✅ `schedules/{id}` | name, kind(intel.collect/laws.check/planner.recommend/content.draft), params, startDate, time, recurrence, enabled, nextRunAt, paid, consent{by, at, estimateUsd}, costCapUsd, estimateUsd, lastRun | → jobs | 서버만(권한·비용 동의 검증) |
| ✅ `jobs/{scheduleId_YYYYMMDDHHmm}` | scheduleId, kind, params, slot, trigger(schedule/manual), status(queued/running/retrying/succeeded/failed/canceled), attempts/maxAttempts(3), runAfter, lockedUntil(임대 5분), cancelRequested, log[], result{summary, links[], costUsd}, error{code, message, hint} | 문서 ID = 예약 + 실행 시각(중복 생성 방지) | 서버만 |
| ✅ `notifications/{id}` | uid, orgId, kind(reminder/job/approval/law/budget/system), title, body, href, read, readAt, push{sent, failed} | 알림 ID 고정(중복 발송 방지) | 서버 생성, 본인은 read·readAt만 |
| ✅ `pushSubscriptions/{sha256(endpoint)}` | uid, endpoint, keys, device, failures | | 서버만(클라이언트 읽기·쓰기 금지) |
| ✅ `approvalRecords/{id}` | projectId, projectName, action(start/requestReview/requestRevision/approve/complete/publish/archive/reopen), from, to, note, userName, role | → projects | 서버만(위·변조 방지) |
| ✅ `systemStatus/cron` | lastTickAt, lastRunAt, lastSource, lastCronAt, lastResult | | 서버만(관리자 읽기) |
| ✅ `contents.pendingProposal` | {source:"schedule", jobId, scheduleName, api, data, model, createdAt} — 예약 작업이 만든 AI 초안(사용자가 불러와 [적용]해야 반영) | | 서버 저장, 클라이언트는 삭제만 |

### 3.3 인덱스
`firestore.indexes.json` 참조 — `projects(orgId, updatedAt desc)`, `projectVersions(orgId, projectId, versionNo desc)`,
`aiUsageLogs(orgId, month, createdAt desc)`, `auditLogs(orgId, createdAt desc)`, (6단계) `jobs(orgId, createdAt desc)`, `jobs(status, runAfter)`, `jobs(status, lockedUntil)`, `schedules(enabled, nextRunAt)`, `notifications(uid, createdAt desc)`, `approvalRecords(orgId[, projectId], createdAt desc)`. 배포: `firebase deploy --only firestore:indexes`.
**원소스 연결 규칙**: 결과물의 원본 참조는 `projects.sourceRef`에만 둔다. `sourceRef.version < topics.version`이면 '변경 확인 필요'를 표시하고, 사용자가 [변경 확인 완료]를 누르면 `sourceRef.version`만 갱신한다(결과물 내용은 자동 변경하지 않음).

2~4단계 컬렉션은 등호 조건(`orgId`, `episodeId`, `projectId`, `sourceRef.id`)만 사용하고 정렬은 클라이언트에서 하므로 추가 복합 인덱스가 필요 없다.

### 3.4 Storage 경로
```
orgs/{orgId}/settings/{file}                  서비스 로고 (최고관리자)
orgs/{orgId}/brands/{brandId}/{file}          브랜드 로고 (관리자)
orgs/{orgId}/projects/{projectId}/**          프로젝트 자료·생성 이미지 (프로젝트 소유자 또는 관리자)
  └ webtoon/{episodeId}/{panelId}/{ts}_{generate|edit|upload}.png   컷 이미지 버전(서버 생성분 포함)
  └ contents/{contentId}/{ts}_{target}.png   포스터·카드뉴스 페이지·썸네일 이미지(AI 생성·업로드)
orgs/{orgId}/knowledge/{col}/{docId}/{ts}/** (4단계) 재해사례 첨부·수집 자료 파일 (제작자 이상, 삭제는 관리자)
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
| (4단계) 재해사례·법령·수칙·위험요인·수집 자료 등록·수정(knowledge.edit) | ✅ | ✅ | 본인 것 | | |
| (4단계) 출처 검증 상태 '검증 완료' 지정(knowledge.verify) | ✅ | ✅ | | ✅ | |
| (4단계) AI 콘텐츠 검토 실행·처리 상태 기록(review.run) | ✅ | ✅ | ✅ | ✅ | |
| (6단계) 예약 작업 등록·실행·작업 취소(schedule.create, 본인 것) | ✅ | ✅ | ✅ | | |
| (6단계) 모든 예약·작업 관리, [지금 처리](ops.manage) | ✅ | ✅ | | | |
| 설정·사용자 권한·비용 한도 | ✅ | | | | |
| 감사 로그 열람 | ✅ | | | | |

- 매트릭스 소스: `src/lib/auth/roles.ts` ↔ `firestore.rules` ↔ `storage.rules` (항상 함께 수정, `tests/rules`로 검증).
- **최초 관리자**: `INITIAL_SUPER_ADMIN_EMAILS`에 있고 **이메일 인증된** 계정만 서버에서 최고관리자로 지정. 그 외 신규 가입자는 열람자.
- 비활성화: Firestore `disabled` + Firebase Auth 계정 비활성화 + 리프레시 토큰 폐기. 서버는 `verifyIdToken(token, checkRevoked=true)`.
- 클라이언트 쓰기 금지: users(역할), settings, aiUsage*, aiJobs, auditLogs.
- 민감정보: (2·4단계) 외부 AI 전송 전 익명화 미리보기 → 사용자 확인 후 전송. 전송 원문은 저장하지 않고 익명화본만 저장. 4단계 사고경위서·기획 입력·검토 대상도 서버에서 고위험 정보 재검사(422).
- (4단계) 외부 수집: https + 허용 도메인(공식기관, `INTEL_ALLOWED_HOSTS`)만, 사설·루프백 주소 차단(DNS 확인·리다이렉트 재검사), 2MB·15초 제한. 사용자가 [지금 수집]을 누를 때만 실행.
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
| POST | `/api/ai/estimate` | ai.generate 또는 review.run | 생성 전 예상 비용·월 한도 초과 여부 계산(과금 없음) | ✅2 |
| GET | `/api/storage/file?path=` | project.read | 같은 조직 Storage 파일 프록시(편집기·출력 캔버스용, nosniff) | ✅2 |
| POST | `/api/webtoon/{episodeId}/analyze` | ai.generate + 편집 권한 | `{text, consent:true}` 익명화된 자료 분석. 고위험 개인정보 잔존 시 422 `PII_DETECTED` | ✅2 |
| POST | `/api/webtoon/{episodeId}/story` | ai.generate + 편집 권한 | `{mode:create|revise, instruction, confirm:true}` 스토리·컷 구성 **제안** 반환(자동 저장 안 함) | ✅2 |
| POST | `/api/webtoon/panels/{panelId}/image` | ai.generate + 편집 권한 | `{mode:generate|edit, quality, useReferences, referencePanelId, mask, confirmedEstimateUsd}` 컷 이미지 생성 또는 마스크 부분 수정(선택 영역 외부 원본 합성) → 새 버전 | ✅2 |
| POST | `/api/characters/{id}/image` | ai.generate + 편집 권한 | `{view, style, quality, confirmedEstimateUsd}` 캐릭터 참조 이미지 생성(정면 이미지 참조) | ✅2 |
| POST | `/api/contents/{id}/copy` | ai.generate + 편집 권한 | `{mode:create\|revise, instruction?, pageIndex?, current?, force}` 포스터 문구 / 카드뉴스 전체·한 페이지 / 게시글 **제안** 반환(저장 안 함). 원소스 주제를 문맥에 포함, 개인정보 잔존 시 422 | ✅3 |
| POST | `/api/contents/{id}/image` | ai.generate + 편집 권한 | `{target(main·페이지 ID·썸네일 ID), prompt, quality, useReferences, confirmedEstimateUsd}` 이미지 생성(캐릭터 참조 최대 2장, 로고는 사용 안 함) → `images`에 추가. 409(비용 미확인)·402(한도) | ✅3 |
| POST | `/api/contents/{id}/generate` | ai.generate + 편집 권한 | `{mode:create\|revise, instruction?, current?, confirm:true, force}` 교육자료(교안·슬라이드·강사 설명·위험성평가·재해사례·법령·문제·실습·배포용) / TBM / 퀴즈 / 전자책 머리말 **제안** 반환(저장 안 함). 재해사례·법령·수칙·위험요인 DB를 근거로 제공, 법령은 검증된 조문과 정확히 일치할 때만 verified(시행일은 DB 값), 제공하지 않은 사례는 `[가상 예시]`로 강등. 개인정보 잔존 422, confirm 누락 400 | ✅5 |
| POST | `/api/contents/{id}/image` (5단계 확장) | ai.generate + 편집 권한 | 교육 슬라이드(페이지 ID, 슬라이드 이미지 프롬프트 + 올바른 보호구 문장)·전자책 표지 이미지 | ✅5 |
| POST | `/api/accidents/extract` | ai.generate | `{text(익명화본), fileName, consent:true}` 사고경위서 → 재해사례 항목 **제안**(자료에 없는 항목은 빈 값=미확인, 날짜 형식 검증). 개인정보 잔존 422 | ✅4 |
| GET | `/api/laws/search?q=` / `?status=1` | 로그인 | 국가법령정보센터 법령 검색 / 설정 여부. 미설정 503 `LAW_API_NOT_CONFIGURED`(설정 안내) | ✅4 |
| GET | `/api/laws/law?mst=` | 로그인 | 법령 본문 조문 목록(편·장 제목 제외) | ✅4 |
| POST | `/api/laws/import` | knowledge.edit | `{mst, articles[≤30], obligation, industries, keywords}` 조문을 법령 DB에 '검증 완료'로 저장(이미 있는 조문 건너뜀, 감사 로그) | ✅4 |
| POST | `/api/laws/{id}/check` | knowledge.edit 또는 verify | `{apply}` 현행 법령과 비교(전후·시행일) → apply 시 개정 이력 추가·원문 갱신 또는 '개정·폐지됨' | ✅4 |
| POST | `/api/intel/sources/{id}/collect` | knowledge.edit | RSS/Atom 수동 수집(허용 도메인·SSRF 방지), 같은 URL 건너뜀·유사 제목 중복 표시·키워드 일치 | ✅4 |
| GET/POST | `/api/intel/items` | 로그인 / knowledge.edit | 허용 도메인 조회 / URL 등록·자료 업로드(조직 경로 검증), `{id, duplicate}` | ✅4 |
| POST | `/api/planner/recommend` | ai.generate | `{criteria[], userTopic, industry, count}` DB(재해사례·법령·수집 자료·기존 콘텐츠)·계절 이슈 기반 주제 추천. 존재하지 않는 근거 ID 제거 | ✅4 |
| POST | `/api/planner/plan` | ai.generate | 14개 항목 계획서 **제안**. 법령 후보를 법령 DB와 대조(검증 조문과 정확히 일치할 때만 verified) | ✅4 |
| POST | `/api/reviews` | review.run | `{projectId, images[≤4]}` 17개 항목 검토 + 서버 규칙 점검(개인정보·로고·법령 DB 대조·저작권·이미지 미포함) → `reviewRecords` 저장(콘텐츠는 수정하지 않음) | ✅4 |

AI 호출 공통 순서: 모델 확인 → 예상 비용 계산 → 사용자가 확인한 금액과 비교(불일치 409 `COST_CONFIRMATION_REQUIRED`) → 월 한도(402) → 중복 실행 방지(`aiJobs`) → 호출 → 저장 → 사용량 기록.
출력(PNG/JPG/PDF/ZIP/JSON)은 서버 비용 없이 브라우저에서 생성한다.
| — | (PPTX·DOCX·PDF·EPUB) | — | 서버 API 없이 브라우저에서 생성(pptxgenjs·docx·jsPDF·JSZip). 서버 비용·파일 보관 없음 | ✅5 |
| GET | `/api/cron/tick` | `Authorization: Bearer CRON_SECRET`(16자 이상, 상수 시간 비교) | Vercel Cron 진입점: 예약 도래분 작업 생성 → 작업 실행(50초 예산) → 일정 알림 → 월 비용 경고 | ✅6 |
| POST | `/api/ops/tick` | ops.manage | `{parts?}` 크론을 기다리지 않고 지금 처리(Hobby 요금제·크론 미설정 대비), 감사 로그 | ✅6 |
| GET | `/api/ops/status` | schedule.create | 크론 설정 여부·마지막 실행·크론 주기 | ✅6 |
| POST | `/api/schedules` | schedule.create | 예약 작업 등록(zod, 유료 작업은 `consentPaid` 필수 400 `CONSENT_REQUIRED`, 1회 비용 상한) | ✅6 |
| PUT/PATCH/DELETE | `/api/schedules/{id}` | 소유자 또는 ops.manage | 수정 / 사용 켜기·끄기 / 삭제(대기 작업 취소) | ✅6 |
| POST | `/api/schedules/{id}/run` | 소유자 또는 ops.manage | `{confirmPaid}` 지금 실행(대기·실행 중이면 409 `DUPLICATE_RUNNING`) | ✅6 |
| POST | `/api/jobs/{id}/cancel`, `/retry` | 소유자 또는 ops.manage | 취소(대기 중 즉시, 실행 중은 단계 사이에서 중단) / 실패·취소 작업 다시 대기열 | ✅6 |
| GET | `/api/push/config` | 공개 | VAPID 공개키·설정 여부(개인키 미노출) | ✅6 |
| POST/DELETE | `/api/push/subscribe` | 로그인 | 이 기기 구독 저장(https 엔드포인트만, 20대까지) / 해제 | ✅6 |
| POST | `/api/push/test` | 로그인 | 테스트 알림(앱 안 알림 + Web Push) | ✅6 |
| POST | `/api/projects/{id}/workflow` | 동작별(아래 4장) | `{action, note, publishedUrl}` 상태 전이 검증(트랜잭션) → 승인 이력·알림·감사 로그. 수정 요청은 의견 필수 | ✅6 |
| GET | `/api/usage/openai-costs` | usage.read | `OPENAI_ADMIN_KEY`가 있을 때만 OpenAI Costs API로 이번 달 실제 비용(조직 전체) 조회 | ✅6 |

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
| 국가법령정보센터 Open API | 법령 검색·원문·개정 확인 | 선택(4단계) | open.law.go.kr에서 OPEN API 신청 → 발급 ID(OC)를 `LAW_API_OC`에. 신청 시 서버 도메인·IP 등록 필요. 미설정 시 직접 등록만 |
| 공식기관 RSS(고용노동부·안전보건공단 등) | 보도자료·사례·지침 수집 | 선택(4단계) | 기관이 제공하는 RSS만 수집. 그 외는 URL 등록·수동 업로드 |
| Web Push(VAPID) | PC·모바일 알림 | 선택(6단계) | 별도 가입 없음(`npx web-push generate-vapid-keys`로 키 생성). Chrome·Edge·Firefox·Safari 16.4+(macOS), iOS/iPadOS 16.4+는 **홈 화면에 추가한 PWA에서만** |
| Vercel Cron | 예약 작업·알림 정기 실행 | 선택(6단계) | Hobby: 하루 1회만(정확한 시각 보장 안 됨) / Pro: 분 단위 가능. 미사용 시 관리자 [지금 처리] |
| OpenAI Costs API(관리자 키) | 실제 청구 기준 비용 조회 | 선택(6단계) | 조직 관리자만 발급 가능한 Admin key 필요 |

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
| `LAW_API_OC` | 서버 | (4단계) 국가법령정보센터 Open API 발급 ID. 비우면 법령 API 기능 대신 설정 안내 표시 |
| `LAW_API_BASE_URL` | 서버 | (4단계) 기본 `https://www.law.go.kr/DRF`(테스트용 모의 서버 지정에만 변경) |
| `INTEL_ALLOWED_HOSTS` | 서버 | (4단계) 자동 수집 허용 도메인(쉼표). 비우면 law.go.kr, moel.go.kr, kosha.or.kr, data.go.kr, korea.kr, mois.go.kr, safekorea.go.kr |
| `CRON_SECRET` | **비밀** | (6단계) Vercel Cron 인증(16자 이상 임의 문자열). 없으면 `/api/cron/tick`은 503 안내 |
| `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT` | 공개키·서버 | (6단계) Web Push. 공개키는 브라우저 구독에 필요해 `/api/push/config`로 제공 |
| `VAPID_PRIVATE_KEY` | **비밀** | (6단계) Web Push 서명 |
| `OPENAI_ADMIN_KEY` | **비밀** | (6단계, 선택) OpenAI 조직 Admin key — 실제 비용 조회 전용 |
| `OPENAI_ADMIN_BASE_URL` | 서버 | (6단계) 기본 `https://api.openai.com/v1`(테스트용 모의 서버 지정에만 변경) |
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
| (6단계) Vercel Cron | Hobby 무료(하루 1회) / Pro 요금제는 분 단위·함수 실행 시간 과금 | 크론 1회 실행은 수 초~50초 |
| (6단계) 예약 작업 AI 호출 | 예약한 유료 작업(주제 추천·AI 초안)만 실행 시 과금 | 1회 예상 비용을 등록 시 표시·동의, 1회 상한·월 한도 적용 |
| (6단계) Web Push | 무료(브라우저 푸시 서비스) | - |

비용 통제 수단: 월 한도·경고 비율·초과 시 차단(1단계 구현), 경고·한도 도달 알림(6단계), 예약 작업 1회 상한·동의(6단계), 생성 전 예상 비용 확인(2단계), 품질·해상도 선택, 중복 실행 방지, 동일 요청 결과 재사용.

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

### 4단계: 안전보건 전문 기능 — ✅ 완료 (2026-12-13)
1. 공통 출처·검증 메타데이터(출처 기관·원문 URL·게시일·시행일·수집일·최종 검증일·검증 상태), 미검증 경고, '검증 완료'는 검토 권한만
2. 산업재해 사례 DB: 전 항목, 사고경위서(TXT·PDF·DOCX·PPTX) → 익명화·동의 → AI 추출 제안 → 적용(항목별 미확인/AI 추출/확인됨), 첨부, 원소스 연결
3. 법령 DB: 국가법령정보센터 Open API 검색·조문 가져오기·개정 확인(전후 비교·시행일)·개정 이력, 직접 등록(원문 붙여넣기·URL)
4. 안전수칙 DB, 업종별 유해·위험요인(가능성×중대성)
5. 정보수집센터: 공식기관 RSS 수동 수집(허용 도메인·SSRF 방지), URL 등록·자료 업로드, 중복 제거, 관심 키워드, 재해사례·법령·기획으로 전환
6. AI 콘텐츠 기획실: 추천 기준 14개 + 직접 입력, DB 근거 기반 주제 추천, 14개 항목 계획서, 중복 검사(이유 표시·5가지 선택), 제작 시작(원소스)
7. AI 콘텐츠 검토: 17개 항목·5단계 판정, 규칙 점검 병합, 디자인 이미지 포함 선택, 면책 문구, 처리 상태 기록(자동 수정 없음)
8. 대시보드: 최근 재해사례·법령 개정·AI 추천 주제 카드

### 5단계: 교육 콘텐츠 제작 — ✅ 완료 (2026-12-13)
1. 안전보건교육자료 제작소: 교육 유형 10종(사용자 지정 포함), 교육명·대상·시간·목적·업종·재해 유형·난이도·방식·슬라이드 수·관련 법령·주제·제외 장비·디자인 템플릿·브랜드, 재해사례 DB 선택(≤3), 참고자료 첨부(텍스트 추출 → 익명화 → 확인 후 익명화본만 저장)
2. AI 교육자료 **제안** → 적용 → 직접 편집: 교안(학습목표·준비물·시간 계획), 슬라이드(본문과 강사 설명 분리, 12개 레이아웃), 위험요인↔감소대책(5×4 위험성평가), 올바른/불안전 작업 비교, 재해사례(DB 사례/가상 예시 구분), 관련 법령(법적 의무/권고·조문·시행일·적용대상, DB 검증/미검증), 객관식·OX, 실습·토론, 핵심 요약, 근로자 배포용 요약. 교육시간 충족(±15%) 표시
3. 슬라이드 자동 구성(16:9, Noto Sans KR, 표지 외 하단 중앙 로고, 위험요인=빨강·대책=초록) → 공용 편집기 + 슬라이드별 강사 설명 + 이미지 생성
4. 최종 검토(법정 교육시간·내용, 법령, 사례, 보호구, 현장 적합성 — 담당자 확인 전 출력 차단, 내용 변경 시 해제), AI 검토(17개 항목)
5. 출력: PPTX(편집 가능한 글상자·도형·실제 표·발표자 노트), DOCX 5종(교안·강사용·배포용·평가문제/정답·실습토론), PDF·PNG·JPG·JSON, 이 문제로 퀴즈 만들기(AI 호출 없음)
6. TBM 제작소: 3·5·10분, 작업명·내용·위험요인·확인사항·감소대책·보호구·비상조치·토의사항·핵심 메시지·진행 대본, 참여자 확인란 포함 A4 1장 양식(템플릿 2종) → PDF·DOCX
7. 퀴즈 제작소: 객관식·OX AI 출제/교육자료에서 가져오기/직접 작성 → 문제지·정답지(A4) PDF·DOCX
8. 전자책 제작소: 책 정보(제목·부제목·저자·발행기관·판형·머리글/바닥글·쪽 번호·로고·판권), 표지(템플릿·AI 이미지·편집기), 챕터 CRUD·순서 변경, 웹툰·포스터·카드뉴스·교육자료·TBM·퀴즈·재해사례 불러오기(이미지/텍스트/둘 다), 새 글 페이지, AI 머리말 초안, 참고문헌·출처(불러온 자료 출처 자동), 자동 목차·쪽 번호 → 미리보기 → PDF(판형 크기)·EPUB 3. 외부 서점 등록 없음
9. 연계: 원소스 멀티유즈에서 교육자료·TBM·퀴즈·전자책 생성(주제 자동 입력), 대시보드 빠른 제작, 템플릿(교육 PPT 3·TBM 2·전자책 표지 2 + 사용자 저장), 프롬프트 라이브러리(교육·TBM·퀴즈 수정 지시) 불러오기

### 6단계: 운영 자동화 — ✅ 완료 (2026-12-14)
1. 콘텐츠 캘린더: 월·주·목록 보기, 일정 유형 9종(기획·제작·검토·게시·정기교육·안전 캠페인·법령 시행·계절·기타), 반복(매일·매주 요일·매월 날짜/n번째 요일·매년, 간격·종료일), 이 날짜만 제외, 알림(일정 시각·1시간·1일·3일·1주 전), 프리셋(매주 월요일 웹툰 기획·매월 첫째 주 정기교육자료), 프로젝트 마감·게시일, 법령 시행일(미검증 표시), 계절 이슈 자동 표시
2. 정기 콘텐츠 주제 추천: 이번 달·다음 달 계절 이슈, 시행 예정 법령, 예약 추천 결과(기획실 초안) → 기획실로 이어서 작성, 매월 추천 예약
3. 예약 제작: Firestore 작업 큐 + Vercel Cron(`/api/cron/tick`) + 관리자 [지금 처리]. 작업 종류 4종(공식기관 자료 수집, 법령 개정 확인(원문 자동 변경 없음), 주제 추천(유료), 콘텐츠 초안 생성(무료 / AI 초안 유료 → ‘적용 대기’)). 중복 방지(작업 ID = 예약+시각), 임대 잠금, 재시도(2·4·8분, 3회, 재시도 불가 오류는 즉시 실패), 취소, 실행 이력·로그, 실패 알림, 놓친 시각은 최근 1회만 실행, 실행 시 소유자 권한 재확인, 유료 작업은 비용 동의·1회 상한
4. 알림: 앱 안 알림(벨·알림 센터, 읽음 처리), Web Push(VAPID, 지원 여부·권한 확인, iOS는 홈 화면 PWA 안내, 테스트 발송, 만료 구독 자동 삭제)
5. 검토·승인 관리: 상태 전이 규칙(기획 예정 → 기획 중 → 제작 중 → 검토 대기 → 수정 요청 → 승인 → 제작 완료 → 게시 완료 → 보관), 역할별 권한 서버 검증, 수정 요청 의견 필수, 담당자·검토자·승인자 지정·알림, 승인 이력, 검토 센터(대기·수정 요청·승인 완료·이력·AI 검토)
6. API 비용 관리: 모델·프로젝트·기능·일별·월별(12개월) 예상 비용, 사용 기록 CSV, 월 한도 경고·도달 알림, OpenAI Costs API(관리자 키) 실제 비용 카드(예상치와 구분)
7. 통계·분석: 월별 제작·게시, 유형·상태·담당자별, 검토 소요일(평균·중앙값)·1회 승인율·검토자별 처리, 월별 AI 비용, CSV(엑셀 호환·수식 주입 방지)
8. 대시보드: 다가오는 일정(14일), 전체 캘린더 연결

---

## 11. 주요 기술적 제약사항과 대체 방안

| 제약 | 영향 | 대응 |
|---|---|---|
| 이미지 모델의 캐릭터 일관성 한계 | 컷마다 외형이 달라질 수 있음 | 캐릭터 참조 이미지·고정 설정 프롬프트 자동 주입, 기존 컷 참조, 결과 비교·버전 복원, 수동 편집기 제공. 한계를 화면에 안내 |
| 부분 수정 시 영역 외부 완벽 보존 불가 | 모델이 전체를 미세하게 재생성 가능 | 마스크 편집 후 **선택 영역만 원본에 합성**(클라이언트 캔버스 합성)으로 외부 픽셀 보존. 지원 여부는 사용 모델 문서 확인(일부 모델은 마스크 미지원) |
| 이미지 내 한글 텍스트 품질 | 오탈자 | 텍스트 없는 이미지 생성 + 편집기 텍스트 레이어(기본 정책) |
| 300DPI 인쇄 | 생성 해상도(약 1~1.5K px)로는 A4 300DPI(2480×3508) 미달 | 출력 시 DPI 계산·경고, 업스케일은 별도 선택 기능으로 제공 검토 |
| Vercel 함수 실행 시간 | 이미지 생성이 오래 걸릴 수 있음 | 컷 단위 개별 요청 + 진행률 표시, 필요 시 `maxDuration` 설정(요금제 한도 확인), 장시간 일괄 작업은 작업 큐로 분리 |
| Vercel Cron 빈도 | Hobby는 하루 1회(시각 오차 최대 1시간), Pro는 분 단위 | 기본 `0 0 * * *`(09:00 KST). 작업은 Firestore 큐(임대 잠금·재시도·중복 방지)로 실행하고, 관리자 [지금 처리]·[지금 실행]으로 즉시 실행 가능. Pro 요금제는 `vercel.json`을 `*/10 * * * *`로 바꾸면 10분 단위 |
| 공공기관 정보 수집 | API 미제공 사이트 크롤링은 약관 위반 가능 | 공식 API 우선, 미제공 기관은 URL 등록·수동 업로드. 검증상태·출처 필수 |
| 법령·사실 정확성 | AI 생성 오류 가능 | 출처 없는 조문·사례는 "미검증" 경고, 최종 검토·전문가 검토 판정 단계 |
| 실제 API 사용량 조회 | Costs API는 조직 Admin key 필요, 조직 전체(다른 앱 포함) 금액 | 응답 usage 기반 예상 비용을 기본으로 표시하고, `OPENAI_ADMIN_KEY`가 있으면 실제 비용 카드를 별도로 표시(예상치를 실제로 대체하지 않음) |
| Web Push | iOS/iPadOS는 16.4+에서 홈 화면에 추가한 PWA만, 브라우저가 꺼져 있으면 OS별로 지연 | 지원 여부·권한 상태를 확인해 안내, 앱 안 알림은 항상 남김 |
| 서버리스 실행 시간 | 크론 1회 60초, [지금 실행] 180초 | 크론은 50초 예산 안에서 처리하고 남은 작업은 다음 실행, 임대 만료 작업은 재시도 |
| EPUB 생성 | 이미지 중심 전자책은 리플로우 제약 | 리플로우 EPUB 3에 그림(긴 웹툰은 쪽 비율로 분할)을 넣고, 판형 그대로 보려면 PDF 권장 |
| PPTX 편집성 | 편집기 레이어를 PowerPoint 개체로 1:1 변환하기 어려움(말풍선 꼬리·회전·글자 맞춤) | 글상자·사각형·이미지·표는 편집 가능한 개체로, 표 셀 레이어는 실제 PowerPoint 표로 재구성. 말풍선은 사각형+글상자로 근사 |
| Firestore 배열 제약 | 배열 안의 배열 저장 불가 | 슬라이드 표 행을 `{cells}` 객체로 저장(AI 출력은 서버·클라이언트에서 변환) |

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
| 통합 대시보드: 8개 현황 카드(클릭 이동), 최근 프로젝트, 제작 예정, 월별·유형별 차트, 미니 캘린더, 계절 이슈, AI 비용 카드, 빠른 제작 | ✅ | 🧪 E2E | AI 추천 주제·재해사례·법령 카드는 4단계에서 실제 데이터로 교체 |
| 프로젝트(콘텐츠 제작 이력): 생성·자동저장·검색·상태/유형 필터·태그·즐겨찾기·복제·휴지통·복원·영구삭제 | ✅ | 🧪 E2E·Rules | |
| 버전 저장·이전 버전 복원(복원 전 자동 백업) | ✅ | 🧪 E2E·Rules | |
| 검토 의견·상태 변경·승인 | ✅ | 🧪 E2E·Rules | AI 검토는 4단계에서 추가 |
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

### 4단계 (완료)
| 기능 | 상태 | 테스트 | 비고 |
|---|:-:|:-:|---|
| 공통 출처·검증 메타데이터, 검증 상태 배지·미검증 경고, 검증 완료/재확인 필요/개정·폐지됨 지정(메모·검증자·최종 검증일) | ✅ | 🧪 E2E·Rules | 제작자가 검증 항목 내용을 바꾸면 '재확인 필요'로 자동 변경(Rules로 강제) |
| 재해사례 DB: 사고명·발생일·장소·업종·재해유형·작업·개요·결과·직접/간접/근본원인·인적/물적/관리적 요인·위험요인·예방대책·관련 법령, 출처, 첨부, 검색·필터 | ✅ | 🧪 E2E·Rules | |
| 사고경위서 → AI 추출: 파일 텍스트 추출 → 자동 익명화(추가 단어) → 동의 → 비용 확인 → 제안 표 → 적용(덮어쓰기 선택), 미확인 항목 표시, 확인 처리 | ✅ | 🧪 E2E(모의 API, 외부 전송 내용에 개인정보 없음 확인) + 단위 | 스캔 PDF·이미지 OCR 미지원 |
| 재해사례 → 원소스 주제 / 기획실로 연결 | ✅ | 수동 | 원소스 생성 버튼은 E2E 미포함 |
| 법령 Open API: 검색 → 조문 선택 → 가져오기(검증 완료), 개정 확인(전후 단어 비교) → 반영(개정 이력·시행일), 조문 삭제 시 '개정·폐지됨' | ✅ | 🧪 E2E(모의 DRF 서버) + 단위(XML 해석) | 실제 law.go.kr 응답은 이 환경에서 접속 불가로 **미검증** |
| 법령 직접 등록(원문·URL·의무/권고/참고·업종·키워드), 수정 시 개정 이력, 이력 간 비교 | ✅ | 🧪 E2E(등록) | 이력 비교 화면은 수동 확인 |
| 안전수칙 DB, 업종별 유해·위험요인(가능성 0~5 × 중대성 0~4, 위험 수준, 계절) | ✅ | 🧪 E2E·Rules | |
| 정보수집센터: RSS/Atom 수집(허용 도메인·사설 주소 차단·리다이렉트 재검사·크기/시간 제한), 같은 URL 건너뜀·유사 제목 중복 표시, 관심 키워드 일치, 처리 상태, 재해사례·법령·기획 전환 | ✅ | 🧪 E2E(모의 RSS·차단 확인) + 단위(SSRF·피드 해석) + Rules | 정기 자동 수집은 6단계 |
| URL 등록·자료 업로드(PDF·DOCX·PPTX·TXT·이미지, 텍스트 추출) | ✅ | 🧪 E2E(URL 등록·중복) | 파일 업로드 경로는 수동 확인 |
| AI 콘텐츠 기획실: 추천 기준 14개 + 직접 입력, 업종, 추천 개수, DB 근거 링크(없는 근거 제거), 직접 기획 | ✅ | 🧪 E2E(모의 API) | |
| 제작 계획서 14개 항목(제목·목적·배경·독자·핵심 메시지·재해 유형·법령 후보·콘텐츠 유형·분량·등장인물·스토리·핵심 수칙·슬로건·배포 방법), 편집·저장, 법령 후보 DB 검증/미검증 표시 | ✅ | 🧪 E2E | |
| 중복 검사(제목·주제·내용·위험요인·재해유형·업종 비교, 이유 표시) + 5가지 진행 방법, '새로운 주제로 변경' 시 제작 시작 차단 → 원소스 생성 | ✅ | 🧪 단위 + E2E | 글자 2-gram 유사도(의미 유사도 아님) |
| AI 콘텐츠 검토(웹툰·포스터·카드뉴스·게시자료): 17개 항목, 5단계 판정, 서버 규칙 점검(개인정보·로고·법령 DB 대조·저작권·이미지 미포함), 디자인 이미지(최대 4장) 포함, 면책 문구, 항목별 처리 상태, 검토 기록 목록 | ✅ | 🧪 E2E(모의 API, 이미지 전송 확인) + 단위 + Rules | AI는 콘텐츠를 수정하지 않음. 교육자료·TBM은 5단계 |
| 대시보드: 등록 재해사례 수, 최근 재해사례, 최근 확인된 법령 개정, AI 추천 주제 | ✅ | 🧪 E2E | |

### 5단계 (완료)
| 기능 | 상태 | 테스트 | 비고 |
|---|:-:|:-:|---|
| 교육자료 기본정보: 교육 유형 10종·대상·시간·목적·업종·재해 유형·난이도·방식·슬라이드 수·관련 법령·주제·제외 장비·템플릿·디자인·브랜드, 재해사례 DB 선택 | ✅ | 🧪 E2E | |
| 참고자료 첨부: 파일 텍스트 추출(TXT·PDF·DOCX·PPTX) → 자동 익명화 → 사용자 확인 → 익명화본만 저장, 고위험 개인정보 잔존 시 적용·저장 차단 | ✅ | 단위(익명화) | 파일 선택 경로는 E2E 미포함(수동 확인 대상) |
| AI 교육자료 생성·수정 지시(비용 확인 → 제안 → 적용), DB 근거 제공, 법령 DB 대조(정확 일치만 검증·시행일 DB 값), 제공하지 않은 사례는 [가상 예시] | ✅ | 🧪 E2E(모의 API: 근거 전달·검증/미검증·가상 예시 확인) + 단위 | |
| 교육자료 편집(슬라이드·위험성평가 5×4 점수·비교·사례·법령·문제·실습·교안·배포용), 교육시간 충족 표시, 법령 수정 시 검증 해제 | ✅ | 🧪 E2E(일부 탭) + 단위 | 모든 입력 칸의 E2E는 미포함 |
| 슬라이드 자동 구성(12개 레이아웃, 위험/대책 색 구분, 표지 외 하단 중앙 로고, 이전 이미지 유지) → 편집기·강사 설명·슬라이드 이미지 생성 | ✅ | 🧪 E2E + 단위 | 슬라이드 AI 이미지 생성 버튼은 E2E 미포함(3단계 이미지 경로와 동일 API) |
| 최종 검토 5개 항목(담당자 확인 전 출력 차단, 내용 변경 시 해제), AI 검토(교육 목적 적합성 포함 17개 항목) | ✅ | 🧪 E2E | AI 검토의 교육자료 대상은 단위(본문 추출)로만 확인 |
| PPTX(편집 가능한 글상자·도형·표·이미지·발표자 노트, Noto Sans KR) | ✅ | 🧪 E2E(파일 구조) + 단위 | 실제 PowerPoint·Keynote 열기는 이 환경에서 **미검증** |
| DOCX 5종(교안·강사용·배포용·평가문제/정답·실습토론), TBM·퀴즈 DOCX | ✅ | 🧪 E2E(내용) + 단위 | 실제 Word 열기는 **미검증** |
| 교육자료 → 퀴즈 만들기(AI 호출 없음) | ✅ | 🧪 E2E | |
| TBM: 3/5/10분, 10개 항목 + 진행 대본, A4 양식(참여자 확인란 12칸)·템플릿 2종, PDF·DOCX | ✅ | 🧪 E2E + 단위 | |
| 퀴즈: AI 출제·직접 편집·교육자료에서 가져오기, 문제지·정답지 PDF·DOCX(정답 분리) | ✅ | 🧪 E2E + 단위 | |
| 전자책: 책 정보·표지(템플릿·편집·AI 이미지)·챕터·순서 변경·불러오기 7종·새 글 페이지·AI 머리말·참고문헌, 자동 목차·쪽 번호·머리글/바닥글·로고·판권, 미리보기 | ✅ | 🧪 E2E + 단위 | 웹툰·포스터·카드뉴스 불러오기는 단위·수동 확인(E2E는 교육자료·재해사례·글 페이지) |
| 전자책 PDF(판형 크기, 미리보기와 쪽 수 일치)·EPUB 3(mimetype 무압축·OPF·nav·NCX·표지·그림·출처) | ✅ | 🧪 E2E + 단위 | EPUB 검사기(epubcheck)·실제 리더 앱 확인 **미실시** |
| 원소스 → 교육자료·TBM·퀴즈·전자책(주제 자동 입력), 대시보드 빠른 제작, 템플릿 갤러리·저장, 프롬프트 라이브러리 불러오기 | ✅ | 🧪 E2E(원소스 진입) | 템플릿 저장·프롬프트 불러오기는 수동 확인 |
| 보안: Rules(새 유형은 같은 유형 프로젝트에만, 슬라이드 ≤60), 서버 권한(ai.generate·편집 권한), 개인정보 422, 비용 확인 누락 400, 열람자 403 | ✅ | 🧪 Rules + E2E | |

### 6단계 (완료)
| 기능 | 상태 | 테스트 | 비고 |
|---|:-:|---|---|
| 반복 규칙(KST, 매일·매주 요일·매월 날짜/n번째·마지막 요일·매년, 간격·종료·제외일, 월말 보정) | ✅ | 🧪 단위 | |
| 콘텐츠 캘린더 월·주·목록, 프리셋, 이 날짜만 제외, 프로젝트·법령 시행·계절 표시 | ✅ | 🧪 E2E + 단위 | 드래그 이동 미제공(수정 화면에서 날짜 변경) |
| 일정 알림(크론 시점 발송, 고정 ID로 중복 없음, 늦은 발송 표시) | ✅ | 🧪 E2E + 단위 | 발송 정확도는 크론 주기에 따름 |
| 정기 주제 추천 탭(계절·법령 시행·예약 추천 결과 → 기획실) | ✅ | 수동 | |
| 예약 작업 등록·수정·켜기/끄기·삭제, 비용 동의·1회 상한 | ✅ | 🧪 E2E | |
| 작업 큐: 중복 방지·임대·재시도·취소·이력·실패 알림, 크론 인증 | ✅ | 🧪 E2E + 단위 | 실행 중 취소는 단계 사이에서 중단 |
| 예약 AI 초안 → ‘적용 대기’ → 사용자 적용(포스터·카드뉴스·교육자료·TBM·퀴즈) | ✅ | 🧪 E2E(포스터) | 웹툰·게시자료·전자책은 프로젝트·기본정보만 생성 |
| 알림 벨·알림 센터·Web Push(구독·테스트·만료 정리, 서비스 워커 수신) | ✅ | 🧪 E2E(모의 푸시 서버) | 실제 브라우저 푸시 서비스(FCM·APNs·Mozilla) 수신은 **미검증** |
| 검토·승인 워크플로·승인 이력·검토 센터 | ✅ | 🧪 E2E + 단위 + Rules | 프로젝트 상태는 상세 화면 폼에서 직접 바꾸지 않음 |
| API 사용량: 모델·프로젝트·기능·일별·12개월, CSV, 경고·도달 알림, 실제 비용 카드 | ✅ | 🧪 E2E(모의 Costs API) + 단위 | 실제 Costs API 응답은 **미검증** |
| 통계·분석·CSV | ✅ | 🧪 E2E + 단위 | |
| 보안: Rules(일정 검증, 서버 전용 컬렉션, 알림 읽음만), 서버 권한, 열람자 403 | ✅ | 🧪 Rules + E2E | |

### 6단계 미검증·제약 사항
- (로컬 설치판) 실행기가 앱이 켜져 있는 동안 1시간마다 `/api/cron/tick`을 호출한다. 앱이 꺼져 있던 동안의 작업은 다음 실행 때 처리된다. 아래는 이전 클라우드 운영 기준 기록이다.
- **Vercel Cron은 배포 환경에서만 동작**한다. 로컬·E2E에서는 `CRON_SECRET`으로 `/api/cron/tick`을 직접 호출해 검증했다. Hobby 요금제는 하루 1회(09:00 KST 전후 최대 1시간 오차)라 알림·예약이 최대 하루 늦을 수 있다(늦게 발송된 알림은 표시). Pro 요금제는 `vercel.json`의 주기를 줄일 수 있다.
- Web Push는 자체 서명 HTTPS 모의 푸시 서버로 요청 형식(aes128gcm 암호화·VAPID 서명·410 정리)만 검증했다. 실제 기기 수신, 서비스 워커 알림 표시·클릭 이동은 배포 후 PC·안드로이드·iOS(홈 화면 PWA)에서 확인이 필요하다.
- OpenAI Costs API는 공개 문서 형식 기준 모의 서버로만 검증했다. 형식이 다르면 ‘해석 불가’로 표시하고 추정치로 대체하지 않는다.
- 예약 작업은 등록자 권한으로 실행되며 실행 시점에 권한을 다시 확인한다(권한이 낮아지면 실패 처리). 예약된 법령 확인은 원문을 바꾸지 않고 ‘재확인 필요’만 표시한다.
- 크론 1회 실행 시간(약 50초)을 넘는 작업량은 다음 실행으로 넘어간다. 대량 예약은 권장하지 않는다.
- 캘린더 드래그 이동, 외부 캘린더(구글·아웃룩) 연동, 이메일 알림은 제공하지 않는다.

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
- 교육 PPT·TBM·전자책 템플릿은 5단계에서 제공 완료.

### 4단계 미검증·제약 사항
- **실제 국가법령정보센터 Open API**는 이 개발 환경에서 law.go.kr 접속이 차단되어 응답 구조를 공개 문서 기준 모의 서버로만 검증했다. 운영 전 `LAW_API_OC` 설정 후 법령 1건 검색·가져오기로 확인 필요(필드명이 다르면 `src/server/law-api.ts` 해석부 조정).
- 실제 기관 RSS 주소·형식은 기관마다 달라 모의 RSS로만 검증했다. RSS를 제공하지 않는 기관은 URL 등록·업로드를 사용한다(크롤링 미구현 — 이용약관 준수).
- 실제 OpenAI 호출(추출·추천·계획서·검토 품질)은 모의 서버로만 검증했다. AI가 법령 조문·사실을 틀릴 수 있어 모든 결과는 제안·미검증으로 표시된다.
- 중복 검사는 글자 단위 유사도라 표현이 다른 같은 주제를 놓칠 수 있다(이유를 보고 사용자가 판단).
- 검토 이미지는 편집(디자인) 단계까지 진행한 콘텐츠만 포함된다(포스터·카드뉴스·게시자료 썸네일·웹툰 편집본, 최대 4장, 긴 변 1024px).
- 정기 수집·정기 주제 추천·법령 개정 자동 확인은 6단계(예약 작업)에서 제공한다. 현재는 사용자가 버튼을 눌러 실행한다.
- 재해사례 → 원소스 생성, 법령 개정 이력 간 비교, 수집 자료 파일 업로드, 사고경위서 파일 선택은 E2E에 포함하지 않았다(화면 수동 확인 대상).

### 5단계 미검증·제약 사항
- 실제 OpenAI 호출(교육자료·TBM·퀴즈·머리말 품질, 교육시간에 맞는 분량)은 **모의 서버로만 검증**했다. 운영 전 30분 교육자료 1건으로 확인 필요. AI는 법정 교육시간·교육내용 충족 여부를 확정하지 않으며, 최종 검토는 담당자가 한다.
- PPTX·DOCX·EPUB는 파일 구조·내용을 프로그램으로 검사했으나 **PowerPoint·Word·전자책 리더에서 직접 열어 보지 못했다**. 운영 전 각 1개씩 열어 확인 필요. 글꼴은 Noto Sans KR로 지정되며 설치되지 않은 PC에서는 대체 글꼴로 보인다(파일에 글꼴 포함 안 함).
- PPTX에서 말풍선·회전·그림자는 단순 도형으로 근사되고, 편집기 글자 자동 맞춤은 고정 글자 크기로 저장된다.
- 교육 슬라이드 표는 행이 많으면 최소 글자 크기에서도 넘칠 수 있어 편집기에서 나누어야 한다(자동 분할 없음).
- 전자책 이미지 중심 구성은 수록 디자인을 그림으로 넣으므로 EPUB에서 글자 검색·크기 조절이 되지 않는다(텍스트 중심 또는 '그림+글' 선택 가능). 매우 큰 책(수십 개 콘텐츠)은 브라우저 메모리·시간이 많이 든다.
- 전자책은 출력할 때 수록 콘텐츠의 **최신 내용**을 불러온다(전자책 안에 사본을 저장하지 않음). 삭제된 콘텐츠는 경고 후 빠진다.
- 정기 교육 일정·예약 제작은 6단계.

---

## 13. 테스트 계획

| 종류 | 명령 | 내용 | 최신 결과(6단계 완료 시점) |
|---|---|---|---|
| 정적 검사 | `npm run lint`, `npm run typecheck` | ESLint(react-hooks 포함), TypeScript | 통과 |
| 단위 테스트 | `npm run test:unit` | 권한 매트릭스, 비용 계산·한도 판정, 설정 병합, 업로드 검증, 멱등키, 입력 스키마, (2단계) 익명화·프롬프트 구성·편집기 자동 배치, (3단계) 규격·DPI, 템플릿 슬롯·글자 맞춤·비례 조정, 포스터·카드 구성, 게시 HTML 이스케이프·URL, 원소스 버전 비교, 웹툰 격자 배치, (4단계) 조문 번호·법령 대조·전후 비교, AI 추출 적용·미확인 상태, URL 정규화·키워드·제목 유사도, RSS/Atom·법령 XML 해석, SSRF(허용 도메인·사설 주소), 중복 검사, 검토 판정 병합·법령 언급 추출, 위험 수준, (5단계) 위험성평가·AI 출력 보정·교육시간, 슬라이드 구성(로고·색·배지·표 넘침), PPTX·DOCX 구조, TBM·퀴즈 양식, 전자책 쪽 배치·자동 목차·EPUB 구조, Firestore 저장 형식(배열 중첩 없음), (6단계) 반복 규칙(KST·월말·n번째/마지막 요일·제외일)·작업 상태 전이·재시도·알림 시점·워크플로 권한·예상 비용·통계·CSV·Costs API 해석·캘린더 표시 항목, 배포 설정 오류 안내 | 129개 통과 |
| 보안 규칙 | `npm run test:rules` | Firestore/Storage 에뮬레이터 + `@firebase/rules-unit-testing` (2단계: 캐릭터 공식 지정, 라이브러리 소유권, 에피소드·컷 소유권, 프로젝트 Storage 소유권 / 3단계: 콘텐츠·템플릿·원소스·변경 확인 / 4단계: 재해사례·법령 검증 권한, 수집 자료 서버 생성, 출처 수집 결과, 키워드, 기획 소유권, 검토 기록 위·변조 방지, 안전보건 자료 Storage / 5단계: 교육자료·TBM·퀴즈·전자책 유형 일치, 퀴즈 프로젝트, 교육·TBM·전자책 템플릿) / 6단계: 일정 검증·서버 전용 컬렉션(schedules·jobs·approvalRecords·pushSubscriptions)·알림 읽음만 | 44개 통과 |
| E2E | `npm run test:e2e` | 1단계(`e2e/stage1.e2e.mjs`): 가입→프로젝트→버전→브랜드→설정→권한→API 차단→모바일·다크 / 2단계(`e2e/stage2.e2e.mjs`): OpenAI 모의 서버로 캐릭터→배경→프롬프트→웹툰 STEP 1~8 전체, 마스크 합성 픽셀 검증, 출력 파일 검증, 409·402·403·422 / 3단계(`e2e/stage3.e2e.mjs`): 원소스(익명화)→A3 포스터(AI 문구·이미지·AI 편집·템플릿 저장·PDF/PNG 크기)→카드뉴스 8쪽(일괄 이미지·페이지 재생성·ZIP/PDF)→템플릿 재사용→게시자료(ZIP 내용)→원소스 변경 확인→원소스 웹툰, 409·422·403 / 4단계(`e2e/stage4.e2e.mjs`, 모의 OpenAI·법령 DRF·RSS 서버): 키워드→RSS 수집(중복)→SSRF 차단→URL 등록(중복)→사고경위서 익명화·AI 추출→검증→법령 API 가져오기·개정 반영→직접 등록(미검증)→수칙·위험요인→주제 추천(가짜 근거 제거)→계획서(법령 검증 표시)→중복 검사·5가지 선택→제작 시작→포스터 AI 검토(17항목·이미지)→처리 상태→대시보드→열람자 403 / 5단계(`e2e/stage5.e2e.mjs`, 모의 OpenAI): 재해사례·법령 DB→교육자료 AI 생성(근거 전달·법령 검증·가상 예시)→슬라이드·강사 설명→최종 검토 전 차단→PPTX(표·노트·글꼴)·DOCX 5종·PDF→퀴즈 가져오기→TBM A4 PDF·DOCX→퀴즈 AI→전자책(표지·불러오기·머리말·목차)→PDF(A5·쪽 수)·EPUB→원소스 진입→400·422·403 / 6단계(`e2e/stage6.e2e.mjs`, 모의 OpenAI·Costs API·HTTPS 푸시 서버): 반복 일정·제외→크론 인증·알림 중복 방지→알림 센터→Web Push(구독·암호화·410 정리)→유료 예약 동의→AI 초안 예약·실행→적용 대기→사용자 적용→무료 초안→실패·재실행·중복 실행 409·취소→예약 도래 중복 방지→검토·승인 전 과정→검토 센터→통계·사용량 CSV·실제 비용→대시보드→열람자 403 | 1단계 24개 + 2단계 21개 + 3단계 20개 + 4단계 20개 + 5단계 19개 + 6단계 23개 통과 |
| 빌드 | `npm run build` | 프로덕션 빌드(프리렌더 검증) | 통과 |
| 수동 | 실제 Firebase/OpenAI 프로젝트 | Google 로그인, 실제 AI 연결 테스트, Vercel 배포 | 사용자 환경 설정 후 수행 필요 |

단계별 추가 계획:
- 2단계(수행): OpenAI 모의 서버 기반 E2E, 편집기 레이어·실행취소 E2E, 출력 파일 검증(PNG 크기·PDF 페이지 수·ZIP·JSON). 실제 키 수동 테스트는 운영 환경에서 필요.
- 3단계(수행): 모의 API 기반 E2E, 출력 파일 검증(PDF 용지 크기·PNG 픽셀·ZIP 구성·HTML 내용).
- 4단계(수행): 모의 OpenAI·국가법령정보센터·RSS 서버 기반 E2E, 단위(해석·유사도·SSRF), Rules(검증 권한·서버 전용 쓰기).
- 5단계(수행): 모의 API 기반 E2E, PPTX/DOCX/EPUB/PDF 산출물 파싱 검증(슬라이드 수·표·노트·문서 내용·용지 크기·쪽 수·EPUB 구조).
- 6단계(수행): 모의 OpenAI·Costs API·HTTPS 푸시 서버 기반 E2E(`e2e/stage6.e2e.mjs`: 캘린더 반복·제외, 크론 인증·알림 중복 방지, Web Push, 예약 작업 비용 동의·실행·적용 대기·실패·재실행·중복 방지·취소, 승인 워크플로, 통계·사용량 CSV, 열람자 403), 단위(반복 규칙·작업 상태 전이·알림 시점·워크플로·통계·CSV·Costs 해석), Rules(6단계 컬렉션).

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

### 4단계 테스트 중 발견·수정한 결함
| 결함 | 원인 | 조치 |
|---|---|---|
| 「산업안전보건법」 제38조처럼 낫표로 감싼 법령 언급을 검토 시 놓치고, 연속된 언급에서 "조와 …규칙"처럼 앞 문장이 붙음 | 법령명 정규식이 닫는 낫표·단어 경계를 처리하지 못함 | 닫는 낫표 허용, 법령명 시작 경계 지정, 앞에 붙은 조사 포함 단어 제거(단위 테스트 추가) |
| 제작자가 검증된 법령을 수정해도 '검증 완료'가 유지될 수 있음 | 저장 시 검증 상태 처리 누락 | 내용이 바뀌면 '재확인 필요'로 낮추고 Rules에서도 검토 권한 없는 '검증 완료' 저장 차단 |
| 법령 상세 화면 안내 문구 lint 오류(따옴표) | JSX 이스케이프 | 문구 수정 |
| 개발용 모의 RSS(http://127.0.0.1) 출처를 등록할 수 없음 | 클라이언트가 https만 허용 | 개발 모드의 로컬 주소만 예외(서버는 `INTEL_TEST_ALLOW_LOOPBACK=1`일 때만 수집, 운영 빌드에서는 불가) |

### 5단계 테스트 중 발견·수정한 결함
| 결함 | 원인 | 조치 |
|---|---|---|
| AI 교육자료 [적용]이 저장되지 않음(제안이 그대로 남음) | 슬라이드 표 행(`string[][]`)이 Firestore에서 금지된 '배열 안의 배열' | 표 행을 `{cells}` 객체로 저장, AI 출력·수정 요청 입력을 서버에서 변환, 저장 형식 단위 테스트 추가 |
| 표 행이 많으면 최소 글자 크기에서도 슬라이드 밖으로 넘침 | 행 높이 자동 축소 한계 | 넘침 여부(`overflow`)를 계산해 표시(단위 테스트), 편집기에서 조정 안내 |
| PPTX 이미지 맞춤 옵션 타입 오류, 템플릿 헬퍼 생성 오류, 쪽 배치 필터 타입 오류 | 라이브러리 타입·코드 생성 실수 | 로고는 contain·그림은 cover로 단순화, 헬퍼 정리 |
| 1단계 E2E가 '교육자료 빠른 제작 = 프로젝트 대화상자', '교육자료 = 개발 예정'을 전제 | 5단계로 교육자료가 실제 제작소가 됨 | 빠른 제작 링크(/education?new=1) 확인 후 프로젝트 관리 경로로 생성, 개발 예정 확인은 통계(6단계) 기준으로 변경 |
| E2E에서 같은 test-id가 2개 잡힘(숨김 상태의 이전 화면), 한글 다운로드 파일명이 'download'로 보고됨 | Next.js 16 라우트 보존(Activity), 헤드리스 Chromium의 파일명 보고 방식 | 테스트는 보이는 요소만 선택하고 파일은 이름 대신 내용으로 검증(앱 동작 문제 아님) |

### 6단계 테스트 중 발견·수정한 결함
| 결함 | 원인 | 조치 |
|---|---|---|
| 반복 규칙 테스트에서 '2027년 1월 첫째 월요일' 기대값 오류 | 테스트 작성 실수(1월 4일이 맞음) | 기대값 수정, n번째·마지막 요일 경계 테스트 추가 |
| 열람자가 승인 API를 호출하면 403 대신 409(상태 전이 오류)가 반환되어 프로젝트 상태가 드러남 | 전이 규칙을 권한보다 먼저 검사 | 권한을 먼저 확인하도록 순서 변경 |
| 대화상자 초기화 effect가 lint 규칙(react-hooks/set-state-in-effect) 위반 | 열릴 때마다 상태를 effect로 초기화 | 열릴 때만 마운트해 초기값으로 생성 |
| 프로젝트 상세 폼에서 상태를 직접 바꾸면 승인 이력·알림이 남지 않음 | 1단계 폼이 status를 직접 저장 | 상태 선택을 잠그고 [검토 및 승인] 패널(서버 API)로만 변경 |
| 1단계 E2E의 '개발 예정 메뉴' 확인 대상(통계)이 실제 기능이 됨 | 6단계로 모든 메뉴 구현 | 통계 화면 진입 확인으로 변경 |
| E2E에서 '모두 읽음' 직후 DB에 읽지 않은 알림이 남은 것으로 보임 | 화면이 서버 반영 전에 먼저 갱신(지연 보정) | 테스트가 서버 반영을 기다리도록 수정(앱 동작은 정상) |
| E2E 상태 대기 함수가 실제로 기다리지 않음 | Playwright `waitForFunction`에 async 함수를 주면 Promise가 참으로 평가됨 | Node 측에서 DB 상태를 폴링 |

### 배포 후 발견·수정한 결함
| 결함 | 원인 | 조치 |
|---|---|---|
| 배포 환경에서 로그인 버튼을 눌러도 아무 반응이 없음 | Firebase 로그인 후 서버 프로필 확인(`/api/me`)이 실패하면 인증 상태가 '오류'가 되는데, 로그인 화면은 이 상태를 처리하지 않아 아무것도 표시하지 않음. 확인 중에도 로딩 표시가 없었음 | 로그인 화면에 오류 화면(원인·해결 방법·다시 시도·로그아웃) 표시, 확인 중 로딩 표시, 서버 응답의 해결 방법(hint)을 화면까지 전달. E2E에 서버 확인 실패 시나리오 추가 |
| 배포 설정 오류가 '서버 내부 오류'로만 표시됨 | 비공개 키 형식·서비스 계정 인증·Firestore 미생성·권한·웹/서버 프로젝트 불일치를 구분하지 않음 | `src/lib/infra-errors.ts`에서 원인별 안내(원본 오류는 서버 로그에만)로 변환, 단위 테스트 추가 |
| 로그인 시 '요청 실패 (500)'만 표시되고 원인이 안 보임 | 서버 함수가 앱 코드 밖에서 실패하면 JSON 오류가 아니어서 화면에 원인이 전달되지 않음 | 비JSON 오류도 Vercel 오류 코드·요청 ID와 함께 안내(`src/lib/platform-errors.ts`), `/api/health?check=1`로 서비스 계정 인증·Firestore 읽기를 값 노출 없이 직접 점검 |
| Vercel에서 firebase-admin 로드 실패(`ERR_REQUIRE_ESM`) | Vercel 함수 실행 환경이 jwks-rsa가 `require()`하는 ESM 전용 jose 6을 불러오지 못함(로컬 Node에서는 정상이라 개발 중 발견 불가) | `package.json` `overrides`로 jwks-rsa의 jose를 CommonJS를 제공하는 5.x로 고정, `engines.node` 24.x 지정. `require(esm)`을 끈 standalone 빌드로 재현·해결 확인. 헬스체크는 라이브러리를 동적으로 불러와 실패해도 응답 |
| 헬스체크가 `FIREBASE_ADMIN_PROJECT_ID` 누락으로 연결 점검을 건너뜀 | 서버는 웹 설정의 프로젝트 ID로 대체하는데 헬스체크는 다른 기준을 사용 | 서버와 같은 기준으로 판단, 대체 사용 여부 표시. 비공개 키 앞뒤 따옴표·공백 자동 보정 |

---

## 14. 로컬 전용 설치판 (2026-12-15)

사용자 요청: 개인 PC에서만 사용, GitHub 배포·Firebase 저장 없이 결과물만 내려받아 별도 관리. 선택: Windows 10/11, 설치 마법사 EXE, 로컬 전용으로 완전 전환.

### 구조
| 구성 | 내용 |
|---|---|
| 실행기 `local/launcher.mjs` | Node 기본 모듈만 사용. 저장소(에뮬레이터) → 앱 서버(127.0.0.1 전용) 순서로 시작, 브라우저 열기, 자동 저장(기본 5분)·종료 시 저장(`data/current`, 직전본 `data/prev`), 1시간마다 예약 작업 처리, 중복 실행 방지, `--stop`(저장 후 종료) |
| 저장소 | Firebase Emulator Suite(auth·firestore·storage), 프로젝트 ID `demo-scs-local`(demo- 접두사 = 실제 클라우드 연결 불가), 포트 19099·18080·18081·19199·14400·14500 |
| 앱 | Next.js standalone 빌드(`LOCAL_BUILD=1`), `NEXT_PUBLIC_LOCAL_MODE=true`, 포트 3939(설정 가능) |
| 첫 관리자 | `LOCAL_MODE=1` + 에뮬레이터일 때만, 저장소에 최고관리자가 없으면 첫 가입자를 최고관리자로 지정(서버 `/api/me`에서 판단) |
| AI 연결 화면 | [환경설정 → AI 모델 → AI 서비스 연결 (이 PC)] (최고관리자, 로컬 설치판만): 주소·키·방식 입력, `GET /models`로 모델 목록 조회(생성 비용 없음), 저장 시 `config.env` 갱신 + 즉시 적용(재시작 불필요). 키는 응답에 포함하지 않음(설정 여부만), 감사 로그에는 키 변경 여부만 기록 |
| 설정 | `%LOCALAPPDATA%\SafetyContentStudio\config.env` — AI 주소·키·모델(유진GPT 등 OpenAI 호환), `LAW_API_OC`, 포트, 자동 저장 주기. 실행기 내부 값(포트·에뮬레이터·CRON_SECRET 등)은 덮어쓸 수 없음 |
| 설치 파일 | `npm run build:local` → NSIS 설치 마법사(사용자 권한 설치, 한국어, 바로가기·제거 프로그램, 제거 시 데이터 삭제 여부 확인(기본: 보존)). Windows용 Node.js 24와 Java 21(Temurin JRE) 포함, 약 195MB |

### 제약
- PC 알림(Web Push), 이메일 인증·Google 로그인·비밀번호 재설정 메일, OpenAI 조직 실제 비용 카드는 사용하지 않는다.
- 예약 작업은 앱이 켜져 있을 때만 실행된다. 정전·강제 종료 시 마지막 자동 저장 이후 변경분은 사라질 수 있다.
- 다른 PC에서 접속할 수 없다(127.0.0.1 전용). 백업은 사용자가 `data` 폴더를 복사한다.
- 코드 서명이 없어 SmartScreen 경고가 나올 수 있다.
- AI 텍스트 호출은 Responses API(기본) 또는 Chat Completions(`OPENAI_API_MODE=chat`, 관리자 설정 우선) 중 선택한다. Chat Completions의 JSON 출력은 json_schema / json_object / prompt(지시문만, 코드 블록 자동 제거) 중 선택하며, 결과는 항상 서버에서 스키마 검증한다. 이미지는 `/images/*` 엔드포인트만 지원한다.
- 기존 클라우드 데이터는 자동 이전되지 않는다.
- 로컬 저장소(Firebase Auth 에뮬레이터)는 비밀번호를 암호화하지 않고 내보내기 파일(`data/*/auth_export/accounts.json`)에 저장한다. 다른 곳에서 쓰지 않는 비밀번호를 쓰도록 로그인 화면·안내서에 표시했다.
- 로그인 유지 정보(갱신 토큰)는 재시작 시 보관되지 않는다. 앱 재시작 후 이전 로그인이 무효이면 오류 화면 대신 자동 로그아웃 후 "다시 로그인" 안내를 표시한다(설치판으로 재현·확인).

### 검증
| 항목 | 결과 |
|---|---|
| Linux 스테이지(같은 실행기·앱·에뮬레이터)로 시작 → 로컬 모드 안내 표시 → 첫 가입자 최고관리자 → 프로젝트 생성 → 저장 후 종료 → 재시작 → 로그인·프로젝트 유지 | ✅ Playwright로 확인 |
| 두 번째 가입자는 일반 열람자로 시작 | ✅ |
| Windows 스테이지의 앱·에뮬레이터 패키지(win32 의존성)를 Linux Node로 기동·저장·종료 | ✅ |
| Setup.exe 생성(NSIS, PE32) | ✅ 빌드만 확인 |
| 실제 Windows 10/11에서 설치·실행·제거 | ⬜ 미검증(이 개발 환경에 Windows 없음) — SETUP_CHECKLIST §6 |
| Chat Completions 방식: 환경설정 전환, 3가지 JSON 출력 방식으로 자료 분석, 기본값 복원 | ✅ E2E(2단계, 모의 서버) |
| `OPENAI_API_MODE=chat`, `OPENAI_CHAT_JSON_MODE=prompt`로 3~5단계 E2E 전체(포스터·카드뉴스·재해사례·법령·기획·검토(이미지 입력)·교육자료·TBM·퀴즈·전자책) | ✅ 59/59 |
| 설치판(Linux 스테이지)에서 화면으로 AI 연결: 잘못된 키 안내 → 모델 목록 → 저장 → 즉시 Chat Completions 적용 → 연결 테스트 성공, 키 미노출, 재시작 후 유지 | ✅ Playwright + 모의 서버 |
| 사내 AI 서비스(유진GPT) 실제 호출 | ⬜ 미검증(연결 정보 없음) |

