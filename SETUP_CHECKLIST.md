# 운영 설정 체크리스트 (SETUP_CHECKLIST)

> SAFETY CONTENT STUDIO를 실제로 운영하기 전에 **관리자가 직접 해야 하는 설정과 확인 항목**입니다.
> 코드로는 처리할 수 없는 외부 서비스 가입·키 발급·배포·실기기 확인을 모았습니다. 자세한 방법은 [README.md](README.md), 기능별 제약은 [DEVELOPMENT_PLAN.md §12](DEVELOPMENT_PLAN.md#12-구현-현황-기능별-완료미완료테스트)를 참고하세요.
>
> 현재 설정 상태는 배포 주소의 `/api/health`(예: `https://oshcontents.vercel.app/api/health`)에서 확인할 수 있습니다. 값은 표시되지 않고 설정 여부만 나옵니다.

---

## 1. 필수 — 하지 않으면 앱이 동작하지 않음

### Firebase 콘솔
- [ ] 프로젝트 생성
- [ ] Authentication → 로그인 방법에서 `이메일/비밀번호`, `Google` 사용 설정
- [ ] Authentication → 설정 → 승인된 도메인에 배포 도메인(`oshcontents.vercel.app`, 이후 사용할 도메인) 추가
- [ ] Firestore Database 생성(프로덕션 모드, 서울 `asia-northeast3` 권장)
- [ ] Storage 시작(Blaze 종량제 요금제를 요구할 수 있음)
- [ ] 프로젝트 설정 → 내 앱 → 웹 앱 추가 → 구성 값 6개 확인
- [ ] 프로젝트 설정 → 서비스 계정 → 새 비공개 키(JSON) 발급 — **절대 커밋하거나 공유하지 않기**

### Vercel 프로젝트 설정
- [ ] Settings → Build and Deployment → **Node.js Version: 24.x** (낮으면 로그인 시 `요청 실패 (500)`. package.json `engines`로도 지정됨)

### Vercel 환경변수 (Production·Preview 모두 입력 후 재배포)
- [ ] `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`
- [ ] `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY`
  - 개인키는 줄바꿈을 `\n`으로 바꾸고 전체를 큰따옴표로 감쌉니다.
- [ ] `INITIAL_SUPER_ADMIN_EMAILS`: 최고관리자가 될 이메일(쉼표로 구분)
  - **이메일 인증을 마친 계정만** 최고관리자로 지정됩니다. Google 로그인 계정은 인증된 상태입니다.
- [ ] `NEXT_PUBLIC_USE_FIREBASE_EMULATOR`, `FIREBASE_*_EMULATOR_HOST`는 **입력하지 않음**(개발용)

### 보안 규칙·인덱스 배포
배포하지 않으면 앱이 동작하지 않거나, 테스트 모드 규칙이면 데이터가 노출될 수 있습니다.
```bash
npx firebase login
```
```bash
npx firebase use --add
```
```bash
npx firebase deploy --only firestore:rules,firestore:indexes,storage
```

---

## 2. AI 기능 사용 시 (OpenAI)
- [ ] OpenAI Platform에서 API Key 발급, 결제 수단 등록, **사용 한도(Usage limits)** 설정
- [ ] Vercel 환경변수 `OPENAI_API_KEY` 입력(`NEXT_PUBLIC_` 접두사 금지)
- [ ] 모델 지정: `OPENAI_TEXT_MODEL`, `OPENAI_IMAGE_MODEL` 환경변수 또는 앱 **환경설정 → AI 모델**
  - 이미지 모델이 **참조 이미지 입력·마스크 편집**을 지원하는지 공식 문서에서 확인(웹툰 부분 수정에 필요)
- [ ] 앱 **환경설정 → AI 비용 기준**: 공식 요금표 단가 입력 후 "확인했습니다" 켜기(기본값은 예시)
- [ ] 같은 화면에서 월 비용 한도·경고 비율·초과 시 차단 설정
- [ ] **환경설정 → AI 모델 → 연결 테스트**로 실제 호출 1회 확인(유료 1회)

---

## 3. 선택 기능 — 설정하지 않으면 해당 화면에 안내만 표시

| 기능 | 할 일 |
|---|---|
| 법령 자동 검색·개정 확인 | [open.law.go.kr](https://open.law.go.kr)에서 OPEN API 신청 → 승인 후 발급 ID를 `LAW_API_OC`에 입력. 신청 시 서버 도메인을 등록합니다. 신청서가 고정 IP를 요구하면 Vercel 기본 배포에는 고정 IP가 없으므로 승인 조건을 확인하세요. |
| 예약 작업·일정 알림 자동 실행 | `openssl rand -hex 32` 등으로 만든 16자 이상 값을 `CRON_SECRET`에 입력. 미설정 시에도 관리자 [지금 처리]로 실행 가능 |
| Web Push 알림 | `npx web-push generate-vapid-keys`로 키 생성 → `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`(비밀), `VAPID_SUBJECT`(`mailto:관리자메일`) 입력 |
| OpenAI 실제 비용 표시 | OpenAI 조직의 **Admin key**를 `OPENAI_ADMIN_KEY`에 입력(일반 API 키로는 조회 불가). 조직 전체 금액입니다. |
| 정보 수집 허용 도메인 | 기본 공식기관 목록 외 도메인이 필요할 때만 `INTEL_ALLOWED_HOSTS` 변경 |

---

## 4. 결정할 사항
- [ ] **Vercel 요금제**
  - Hobby: 크론이 하루 1회(09:00 KST 전후, 최대 1시간 오차)만 실행되어 알림·예약 작업이 최대 하루 늦을 수 있습니다. 회사 업무용은 약관상 Pro 대상일 수 있습니다.
  - Pro: `vercel.json`의 `schedule`을 `*/10 * * * *`(10분마다) 등으로 줄일 수 있습니다.

---

## 5. GitHub
- [ ] PR 검토·병합(승인과 병합은 직접)
- [ ] 병합 후 Settings → General → **Default branch를 `main`으로 변경**

---

## 6. 배포 후 직접 확인 (개발 환경에서 검증하지 못한 항목)
- [ ] `/api/health`에서 필요한 항목이 모두 설정됨으로 표시되는지
- [ ] Google 로그인 → 최고관리자 표시
- [ ] 실제 OpenAI 생성: 웹툰 컷 1장(마스크 부분 수정 포함), 포스터 1장, 30분 교육자료 1건
- [ ] (`LAW_API_OC` 설정 시) 법령 1건 검색·가져오기 — 응답 형식이 다르면 오류와 해결 방법이 표시됩니다
- [ ] 사용할 기관 RSS 주소로 수집이 되는지
- [ ] 내려받은 PPTX·DOCX·EPUB을 PowerPoint·Word·전자책 앱에서 열어 확인. 발표 PC에는 [Noto Sans KR](https://fonts.google.com/noto/specimen/Noto+Sans+KR) 글꼴 설치 권장
- [ ] (`CRON_SECRET` 설정 시) 다음 날 09:00 이후 [콘텐츠 캘린더·예약 → 예약 작업]에서 크론 실행 기록 확인
- [ ] (VAPID 설정 시) PC·안드로이드·iPhone에서 [알림 → 테스트 알림] 수신 확인 — iPhone·iPad(iOS 16.4+)는 Safari [공유 → 홈 화면에 추가]로 설치한 앱에서만 가능
- [ ] (`OPENAI_ADMIN_KEY` 설정 시) 실제 비용 카드 금액이 OpenAI 대시보드와 맞는지

---

## 7. 문제 해결

### 로그인 후 "초기화 중 오류가 발생했습니다"가 나올 때
Firebase 로그인은 되었지만 서버가 사용자 정보를 확인하지 못한 경우입니다. 화면에 나온 **해결 방법**을 따르세요. 대표적인 원인은 아래와 같습니다.

| 화면 메시지 | 원인 | 해결 |
|---|---|---|
| Firebase Admin 서비스 계정 환경변수… | `FIREBASE_ADMIN_*` 누락 | 서비스 계정 JSON 값 3개 입력 후 재배포 |
| 비공개 키 형식이 올바르지 않습니다 | `FIREBASE_ADMIN_PRIVATE_KEY` 형식 오류 | `-----BEGIN PRIVATE KEY-----`부터 끝까지 전체, 줄바꿈은 `\n` |
| 서비스 계정으로 인증하지 못했습니다 | 키 삭제·이메일과 키 불일치 | 새 비공개 키 발급 후 3개 값을 같은 JSON으로 다시 입력 |
| Firestore 데이터베이스가 아직 만들어지지 않았습니다 | Firestore 미생성 | Firebase 콘솔 → Firestore Database → 데이터베이스 만들기, 규칙·인덱스 배포 |
| Firestore에 접근할 권한이 없습니다 | 다른 프로젝트의 서비스 계정, Firestore API 비활성 | 같은 프로젝트의 서비스 계정 사용, Firestore 생성 후 몇 분 대기 |
| 웹 앱과 서버가 서로 다른 Firebase 프로젝트 | `NEXT_PUBLIC_FIREBASE_PROJECT_ID` ≠ `FIREBASE_ADMIN_PROJECT_ID` | 같은 프로젝트 값으로 맞추고 재배포 |
| 서버 함수가 비정상 종료되었습니다 (500, FUNCTION_INVOCATION_FAILED) / 요청 실패 (500) | 서버 함수가 앱 코드 밖에서 중단됨 | 아래 `/api/health?check=1` 결과와 Vercel → 프로젝트 → **Logs**의 해당 시각 오류 확인 |
| 요청 실패 (500), Vercel Logs에 `ERR_REQUIRE_ESM` / `Failed to load external module firebase-admin` | Vercel의 Node.js 버전이 낮음(Firebase Admin은 Node.js 22.12 이상 필요) | Vercel → Settings → Build and Deployment → **Node.js Version 24.x** 선택 후 재배포(package.json `engines`에도 24.x 지정) |
| 서버 응답 시간이 초과되었습니다 (504) | 서버가 Firebase에 연결하지 못함 | 서비스 계정 값·Firestore 생성 여부 확인 |

**서버 연결 직접 점검:** 배포 주소 뒤에 `/api/health?check=1`을 열면 서버가 실제로 Firebase에 인증·접속되는지 점검합니다(값은 표시되지 않음).

- `firebaseAdmin.sameProjectAsClient: false` → 웹 설정과 서버 설정이 서로 다른 프로젝트
- `firebaseAdmin.privateKeyLooksValid: false` → 비공개 키 값이 잘림·형식 오류
- `serverCheck.credential.ok: false` → 서비스 계정 인증 실패(`code`·`hint` 참고)
- `serverCheck.firestore.ok: false` → Firestore 미생성 또는 권한 문제(`code`·`hint` 참고)
- 둘 다 `ok: true`인데 로그인이 실패하면 Vercel Logs의 오류 내용을 확인하세요.

`/api/health`에서 `firebaseAdmin.configured`가 `false`이면 `missing`에 빠진 변수 이름이 나옵니다. 환경변수를 바꾼 뒤에는 **반드시 재배포**해야 반영됩니다(`NEXT_PUBLIC_*`는 빌드 시 포함).
