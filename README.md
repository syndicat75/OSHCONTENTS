# SAFETY CONTENT STUDIO · AI 안전보건 콘텐츠 통합 제작소

산업안전보건 콘텐츠의 **기획 → 제작 → 편집 → 검토 → 저장 → 배포자료 준비**를 하나의 웹앱에서 수행하는 AI 기반 콘텐츠 통합 제작 플랫폼입니다.

- 기술 스택: Next.js 16 (App Router, TypeScript) · Tailwind CSS v4 · shadcn/ui 스타일 컴포넌트 · Firebase (Auth / Firestore / Storage) · OpenAI API · Recharts · Vercel · PWA
- 현재 상태: **1단계(기본 시스템)·2단계(웹툰)·3단계(포스터·카드뉴스·템플릿·홈페이지 게시자료·원소스 멀티유즈)·4단계(재해사례·법령·안전수칙·위험요인·정보수집·AI 기획·AI 검토) 완료** — 상세 현황은 [DEVELOPMENT_PLAN.md §12](DEVELOPMENT_PLAN.md#12-구현-현황-기능별-완료미완료테스트)
- 전체 설계(아키텍처·DB·API·비용·단계 계획·제약사항·테스트 계획): [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md)

> ⚠️ AI가 생성하거나 검토한 결과는 법적 적합성이나 안전성을 보증하지 않습니다. 모든 콘텐츠는 사용자의 최종 검토를 거쳐 확정합니다.

---

## 1단계에서 동작하는 기능

| 영역 | 기능 |
|---|---|
| 인증 | 이메일 회원가입·로그인·비밀번호 재설정, Google 로그인, 이메일 인증, 계정 비활성화 |
| 권한 | 최고관리자 / 콘텐츠 관리자 / 제작자 / 검토자 / 열람자 — 화면 + 서버 API + Firebase Security Rules 3중 적용 |
| 대시보드 | 8개 현황 카드(클릭 이동), 최근 프로젝트, 제작 예정, 월별·유형별 차트, 미니 캘린더, 계절별 안전보건 이슈, AI 예상 비용, 빠른 제작 |
| 콘텐츠 제작 이력 | 프로젝트 생성·**자동 저장**·검색·필터·태그·즐겨찾기·복제·휴지통·복원·영구 삭제, **버전 저장·복원**, 검토 의견·승인 |
| 브랜드 관리 | 다중 브랜드, 원본 로고 업로드(AI 변형 없음), 색상·폰트·슬로건·하단 문구·저작권, 기본 브랜드 |
| 환경설정 | 서비스명·로고, 사용자 역할 관리, AI 모델(환경변수/관리자 설정), 월 비용 한도·단가, 시스템 상태 점검 |
| AI 기반 | 서버 전용 AI 게이트웨이(예상 비용 → 월 한도 → 중복 실행 방지 → 호출 → 사용량 기록), AI 사용량 화면 |
| 기타 | 사이드바 접기·모바일 메뉴, 라이트/다크 모드, 반응형, PWA 설치, 미구현 메뉴의 단계 안내 |

## 2~4단계에서 추가된 기능

| 영역 | 기능 |
|---|---|
| AI 웹툰 제작소(2단계) | 캐릭터·배경·프롬프트 라이브러리, 자료 익명화·AI 분석, 스토리·콘티, 컷 이미지 생성·마스크 부분 수정, 편집기, PNG/PDF/ZIP 출력 |
| AI 포스터 제작소 | 포스터 유형 14종·디자인 9종, A4/A3/사용자 지정 규격(150DPI 편집·2배 출력 시 300DPI), AI 문구(제목·부제·슬로건·수칙·원인·이미지 설명) 제안 → 적용, 대표 이미지 AI 생성·업로드, 편집기 + **AI 편집 패널**, PNG/JPG/PDF(실제 용지 크기)/JSON |
| AI 카드뉴스 제작소 | 기본 8쪽 구성(표지→문제 제기→사례→위험요인→원인→올바른 방법→안전수칙→마무리), 3~20쪽, 1:1·4:5·9:16, AI 전체 구성, 빈 페이지 이미지 일괄 생성, 페이지별 편집·AI 다시 생성·AI 편집, PNG ZIP·PDF |
| 디자인 템플릿 | 웹툰 세로형·4/6/8/12컷, 포스터 4종·사고사례 안내문·안전수칙 안내문·캠페인, 카드뉴스 3종, 썸네일 2종 미리보기, 편집기에서 **우리 회사 템플릿으로 저장**·재사용·이름 변경·삭제 |
| 홈페이지 게시자료 | 완성된 웹툰·포스터·카드뉴스 → AI 게시글(도입·배경·사례·원인·위험요인·관련 법령(미검증 표시)·예방대책·수칙·마무리·해시태그·대체 텍스트·SEO), 썸네일(1.91:1·16:9·1:1·4:3·사용자 지정), 안전한 HTML 미리보기, ZIP(HTML·텍스트·SEO·법령/예방대책·이미지·썸네일), 게시 완료 수동 기록(**자동 게시 없음**) |
| 원소스 멀티유즈 | 주제·재해사례 등록(개인정보 점검·익명화) → 사고 발생편/안전수칙편 웹툰·A3 포스터·8쪽 카드뉴스·게시자료 생성, 결과물별 독립 관리, 원본 수정 시 버전·이력 기록과 결과물 **'변경 확인 필요' 표시(자동 변경 없음)** |

| 산업재해 사례 DB(4단계) | 전 항목(원인·요인·위험요인·예방대책·법령), 출처·검증 상태, 사고경위서 → 익명화·동의 → AI 추출 **제안** → 적용, 자료에 없는 항목은 **'미확인'** 표시, 첨부, 원소스·기획 연결 |
| 안전보건 법령 DB | **국가법령정보센터 Open API** 검색·조문 가져오기(검증 완료)·**개정 확인(전후 비교·시행일)**·개정 이력, 직접 등록(원문·URL), 의무/권고 구분, 미검증 경고 |
| 안전수칙 DB · 업종별 유해·위험요인 | 작업별 수칙, 레미콘·석산 등 업종별 위험요인(가능성×중대성, 계절, 대책) |
| 안전보건 정보수집센터 | 공식기관 RSS **수동 수집**(허용 도메인만·SSRF 방지), URL 등록·자료 업로드, 같은 URL·유사 제목 중복 처리, 관심 키워드, 재해사례·법령·기획으로 전환 |
| AI 콘텐츠 기획실 | 추천 기준 14개 + 직접 입력 → DB 근거 기반 주제 추천(없는 근거 자동 제거) → 14개 항목 제작 계획서(법령 후보 DB 검증 표시) → **중복 검사(이유·5가지 선택)** → 제작 시작(원소스) |
| AI 콘텐츠 검토 | 웹툰·포스터·카드뉴스·게시자료를 17개 항목·5단계 판정(이상 없음/확인 필요/수정 권장/전문가 검토 필요/중요 오류)으로 검토, 디자인 이미지 포함 선택, **면책 문구**, 항목별 처리 상태 기록(**자동 수정 없음**) |
| 대시보드 | 최근 재해사례·최근 확인된 법령 개정·AI 추천 주제 카드 |

교육자료·TBM·전자책·퀴즈(5단계), 캘린더·예약 제작·승인 워크플로(6단계)는 사이드바에 단계가 표시됩니다.

---

## 빠른 시작 (로컬)

요구사항: Node.js 20.9+ (22 권장), npm. 에뮬레이터 사용 시 Java 21+.

```bash
npm install
```

```bash
cp .env.example .env.local
```

`.env.local`을 채운 뒤(아래 Firebase/OpenAI 설정 참고):

```bash
npm run dev
```

http://localhost:3000 접속 → 회원가입. `INITIAL_SUPER_ADMIN_EMAILS`에 등록한 이메일은 **이메일 인증 후 다시 로그인**하면 최고관리자가 됩니다(Google 로그인은 즉시).

### Firebase 없이 로컬 에뮬레이터로 실행

`.env.local`:
```
NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true
NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-scs
FIREBASE_ADMIN_PROJECT_ID=demo-scs
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
FIREBASE_STORAGE_EMULATOR_HOST=127.0.0.1:9199
INITIAL_SUPER_ADMIN_EMAILS=admin@test.local
```

터미널 1:
```bash
npm run dev:emulator
```

터미널 2:
```bash
npm run dev
```

에뮬레이터 모드에서는 이메일 인증 없이 `INITIAL_SUPER_ADMIN_EMAILS` 계정이 최고관리자가 됩니다(테스트 전용).

---

## Firebase 설정

1. [Firebase 콘솔](https://console.firebase.google.com)에서 프로젝트 생성.
2. **Authentication** → 로그인 방법 → `이메일/비밀번호`, `Google` 사용 설정. 설정 → 승인된 도메인에 Vercel 도메인 추가.
3. **Firestore Database** 생성(프로덕션 모드, 서울 `asia-northeast3` 권장).
4. **Storage** 시작(필요 시 Blaze 요금제로 업그레이드 — 콘솔 안내 확인).
5. 프로젝트 설정 → 일반 → 내 앱 → **웹 앱 추가** → 구성 값을 `NEXT_PUBLIC_FIREBASE_*`에 입력.
6. 프로젝트 설정 → **서비스 계정** → 새 비공개 키 생성 → JSON의 `project_id`, `client_email`, `private_key`를
   `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY`에 입력
   (줄바꿈은 `\n`으로, 전체를 큰따옴표로 감쌈). **이 키는 절대 커밋하거나 클라이언트에 노출하지 마세요.**
7. 보안 규칙·인덱스 배포 (Firebase CLI 로그인 필요):

```bash
npx firebase login
```

```bash
npx firebase use --add
```

```bash
npx firebase deploy --only firestore:rules,firestore:indexes,storage
```

> 규칙을 배포하지 않으면 기본 규칙 때문에 앱이 동작하지 않거나, 반대로 테스트 모드 규칙이면 데이터가 노출될 수 있습니다. 반드시 저장소의 `firestore.rules`, `storage.rules`를 배포하세요.

## OpenAI API 설정

1. [OpenAI Platform](https://platform.openai.com)에서 API Key 발급, 결제 수단 등록, **사용 한도(Usage limits)** 설정 권장.
2. 서버 환경변수 `OPENAI_API_KEY` 설정 (`NEXT_PUBLIC_` 접두사 금지).
3. 모델명: `OPENAI_TEXT_MODEL`, `OPENAI_IMAGE_MODEL`에 입력하거나 앱의 **환경설정 → AI 모델**에서 지정합니다.
   `.env.example`의 값은 예시이므로 OpenAI 공식 문서에서 현재 지원 모델과 기능(예: 이미지 마스크 편집 지원 여부)을 확인하세요.
4. **환경설정 → AI 비용 기준**에서 공식 요금표를 확인해 단가를 입력하고 "확인했습니다"를 켭니다(기본 단가는 예시값).
5. **환경설정 → AI 모델 → 연결 테스트**로 실제 호출을 확인합니다(유료 1회, 확인 후 실행).
6. (선택) `OPENAI_BASE_URL`: 사내 프록시 등 호환 엔드포인트를 쓸 때만 지정합니다.

### 웹툰 제작(2단계) 사용 시 참고
- 모든 AI 호출(자료 분석·스토리·컷 이미지·부분 수정·캐릭터 이미지)은 실행 전 **예상 비용 확인 창**이 뜨며, 확인한 금액과 서버 계산이 다르거나 월 한도를 넘으면 서버에서 차단합니다.
- 자료(사고경위서 등)는 브라우저에서 먼저 익명화되고, 사용자가 검토·동의한 익명화본만 서버·OpenAI로 전송됩니다. 원문은 저장하지 않습니다. 스캔 이미지(OCR)는 지원하지 않습니다.
- 이미지 모델은 참조 이미지 입력(편집 API)과 **마스크 편집**을 지원해야 캐릭터 참조·부분 수정이 동작합니다. 사용하는 모델의 공식 문서에서 지원 여부를 확인하세요. 부분 수정 결과는 서버에서 선택 영역만 원본에 합성해 영역 밖 픽셀을 보존합니다.
- 생성 이미지에는 글자를 넣지 않도록 지시하고, 말풍선·텍스트·로고는 편집기에서 레이어로 넣습니다. 회사 로고는 브랜드 관리에 등록한 원본 이미지를 그대로 사용합니다.
- 생성 해상도로는 A4 300DPI 인쇄에 부족할 수 있어 출력 화면에 DPI와 경고를 표시합니다.

### 포스터·카드뉴스·게시자료(3단계) 사용 시 참고
- AI 문구·이미지·게시글은 모두 **제안**으로 표시되고 [적용]을 눌러야 반영됩니다. AI 편집 패널도 수정안과 변경 내용을 먼저 보여 줍니다.
- 관련 법령·사고 사례는 항상 '미검증'으로 표시되며 ZIP의 `laws_and_preventions.txt`에도 원문 확인 안내가 들어갑니다.
- 회사 로고는 브랜드에 등록된 원본 파일을 그대로 넣고(비율 유지) AI 이미지 생성에는 사용하지 않습니다.
- A3 포스터의 300DPI 출력(3508×4960px)은 템플릿·글자 기준이며, AI 생성 이미지 자체 해상도(최대 1536px)는 확대되어 인쇄 시 흐릴 수 있습니다.
- 홈페이지 게시는 자동으로 하지 않습니다. ZIP·HTML·텍스트를 받아 직접 게시한 뒤 [게시 완료 기록]에 주소를 남기세요.

### 안전보건 정보·기획·검토(4단계) 사용 시 참고
- **법령 Open API(선택)**: [국가법령정보센터 OPEN API](https://open.law.go.kr)에서 사용 신청 → 승인 후 발급된 ID(OC)를 서버 환경변수 `LAW_API_OC`에 입력하고 재배포합니다. 신청 시 서버 도메인(예: Vercel 도메인)을 등록해야 하며, 등록 정보가 다르면 앱에 "안내 페이지를 반환했습니다" 오류와 해결 방법이 표시됩니다. 설정 전에는 법령 화면에 설정 안내가 뜨고 직접 등록만 가능합니다.
- **정보 수집**: 자동 수집은 `INTEL_ALLOWED_HOSTS`(기본: law.go.kr, moel.go.kr, kosha.or.kr, data.go.kr, korea.kr, mois.go.kr, safekorea.go.kr)의 https RSS/Atom만, 사용자가 [지금 수집]을 누를 때만 실행됩니다. RSS가 없는 자료는 [URL 등록·자료 업로드]를 사용하세요(사이트 크롤링은 하지 않음).
- 법령·사례는 출처와 검증 상태를 함께 저장합니다. '검증 완료'는 관리자·검토자만 지정할 수 있고, 제작자가 검증된 내용을 고치면 '재확인 필요'로 바뀝니다.
- 사고경위서·기획 주제·검토 대상은 외부 AI 전송 전 익명화·확인 절차를 거치며, 서버에서 주민번호·연락처 등이 남아 있으면 전송을 차단합니다.
- AI 검토 결과는 참고용이며 법적 적합성·안전성을 보증하지 않습니다. AI는 콘텐츠를 수정하지 않으며, 담당자가 제작 화면에서 직접 고친 뒤 처리 상태를 기록합니다.

## Vercel 배포

1. GitHub 저장소를 Vercel에 Import (Framework: Next.js, 기본 빌드 명령 그대로).
2. Project → Settings → **Environment Variables**에 `.env.example`의 값을 Production/Preview별로 입력.
   - `NEXT_PUBLIC_USE_FIREBASE_EMULATOR`는 설정하지 않거나 `false`.
   - `FIREBASE_*_EMULATOR_HOST` 변수는 **설정하지 않음**.
3. 배포 후 도메인을 Firebase Authentication → 승인된 도메인에 추가.
4. `https://<도메인>/api/health`에서 설정 상태(값은 노출되지 않음)를 확인.
5. 환경변수 변경 시 재배포 필요(`NEXT_PUBLIC_*`는 빌드 시 번들에 포함됨).

> 회사 업무용 사용은 Vercel Hobby가 아닌 Pro 요금제 대상일 수 있습니다. 최신 약관을 확인하세요.

---

## 스크립트

| 명령 | 설명 |
|---|---|
| `npm run dev` | 개발 서버 |
| `npm run dev:emulator` | Firebase 에뮬레이터(auth·firestore·storage) |
| `npm run build` / `npm start` | 프로덕션 빌드 / 실행 |
| `npm run lint` / `npm run typecheck` | 정적 검사 |
| `npm run test:unit` | 단위 테스트 |
| `npm run test:rules` | Firestore·Storage 보안 규칙 테스트(에뮬레이터 자동 실행, Java 필요) |
| `npm test` | 단위 + 규칙 테스트 |
| `npm run test:e2e` | E2E(에뮬레이터 + dev 서버 + Chromium, 1~4단계. 2~4단계는 OpenAI·국가법령정보센터·RSS 모의 서버 사용·과금 없음. `E2E_ONLY=stage4`처럼 단계 지정). `playwright` 패키지와 Chromium이 필요: `npm i -D playwright && npx playwright install chromium` |

---

## 프로젝트 구조 요약

```
src/app/(app)/*      인증 후 화면 (dashboard, projects, webtoon, poster, cardnews, publishing, templates, osmu, accidents, laws, safety-rules, hazards, intel, planner, reviews, …, [module])
src/app/api/*        서버 API (토큰·권한 검증)
src/components/*     UI·레이아웃·공용 컴포넌트, design/(공용 디자인 편집기·렌더러), content/(포스터·카드뉴스·게시자료 공용)
src/lib/*            권한 매트릭스, 메뉴, 데이터 계층, 도메인 상수, 검증, design/(템플릿·슬롯 채우기), content/(AI 스키마·게시 HTML)
src/server/*         서버 전용(Admin SDK, 인증, 감사 로그, AI 게이트웨이, 법령 API, SSRF 방지 수집, 기획·검토)
firestore.rules      Firestore 보안 규칙     storage.rules   Storage 보안 규칙
tests/ e2e/          단위·규칙·E2E 테스트
```

## 보안 체크리스트

- [ ] `firestore.rules`, `storage.rules` 배포 완료
- [ ] 서비스 계정 키·OpenAI 키는 Vercel 환경변수에만 저장(저장소·클라이언트 노출 없음)
- [ ] `INITIAL_SUPER_ADMIN_EMAILS` 설정 후 최초 관리자 로그인 확인
- [ ] OpenAI 대시보드의 사용 한도 + 앱의 월 비용 한도 설정
- [ ] (4단계) `LAW_API_OC` 설정 시 Open API 신청 정보(도메인·IP)와 서버 일치 확인, `INTEL_ALLOWED_HOSTS`는 공식기관 도메인만
- [ ] Firebase Authentication 승인된 도메인 정리
