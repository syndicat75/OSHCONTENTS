# 설치·설정 체크리스트 (SETUP_CHECKLIST) — 로컬 전용 버전

> SAFETY CONTENT STUDIO를 **개인 PC(Windows 10/11)에서만** 쓰기 위해 관리자·사용자가 직접 해야 하는 일을 모았습니다.
> 자세한 방법은 [README.md](README.md), 설치판 안내서는 [local/README-LOCAL.txt](local/README-LOCAL.txt), 기능별 제약은 [DEVELOPMENT_PLAN.md §12](DEVELOPMENT_PLAN.md#12-구현-현황-기능별-완료미완료테스트)를 참고하세요.
>
> 앱이 켜져 있을 때 `http://127.0.0.1:3939/api/health`에서 설정 상태를 확인할 수 있습니다. 값은 표시되지 않고 설정 여부만 나옵니다.

---

## 1. 설치
- [ ] 설치 파일 만들기(관리자): `npm run build:local` → `dist/local/SafetyContentStudio-Setup-<버전>.exe` (README "설치 파일 만들기" 참고)
- [ ] 설치 파일 실행 → SmartScreen 경고가 나오면 [추가 정보] → [실행] (코드 서명이 없어 나타남. 회사 정책으로 막히면 IT 담당자 문의)
- [ ] 관리자 권한 없이 사용자 폴더(`%LOCALAPPDATA%\Programs\SafetyContentStudio`)에 설치됨
- [ ] 바탕화면 [Safety Content Studio] 실행 → 브라우저에 로그인 화면과 "로컬 전용 모드" 안내가 보이는지 확인
- [ ] [회원가입]으로 첫 계정 생성 → 오른쪽 위 사용자 메뉴에 **최고관리자** 표시 확인(이 PC의 첫 계정만 해당, 이후 계정은 일반 권한)
- [ ] **다른 곳에서 쓰지 않는 비밀번호 사용**: 로컬 저장소(Firebase 에뮬레이터)는 비밀번호를 암호화하지 않고 `data` 폴더에 저장함
- [ ] 비밀번호를 따로 기록(복구 메일이 없음. 분실 시 최고관리자가 새 계정에 권한을 줘야 함)

---

## 2. AI 서비스 (유진GPT 등 OpenAI 호환 서비스)
- [ ] **유진GPT**: 회사 메일로 받은 API 키(`sk-br-`로 시작)만 있으면 됩니다. 앱 [AI 서비스 연결 (이 PC)]에 키를 넣으면 주소(`https://api.bizrouter.ai/v1`, 사내 '스마트 법규관리'와 같은 주소)와 Chat Completions 방식이 자동으로 들어갑니다([빠른 설정 → 유진GPT] 버튼도 같음)
- [ ] 그 밖의 사내·호환 서비스: IT 담당자에게 **API 주소(Base URL)와 API 키** 받기(모델은 앱에서 목록으로 선택)
- [ ] 회사 AI 서비스가 지원하는 형식 확인: Responses API(`/v1/responses`)면 기본값 그대로, Chat Completions(`/v1/chat/completions`)만 지원하면 `OPENAI_API_MODE=chat`(또는 앱 [환경설정 → AI 모델 → API 호출 방식])
- [ ] chat 방식에서 연결 테스트는 되는데 AI 분석·생성이 400 오류면 `OPENAI_CHAT_JSON_MODE`를 `json_object` → `prompt` 순으로 바꿔 보기
- [ ] 회사 서비스가 이미지 생성(`/v1/images/generations`)·편집(`/v1/images/edits`)을 지원하는지 확인(미지원이면 웹툰·포스터 이미지 기능만 사용 불가)
- [ ] OpenAI 키(`sk-`로 시작)면 주소는 비워 둠(OpenAI 공식 서버, 회사 OpenAI 계정에 요금 청구). 사내·호환 서비스 키면 그 서비스의 API 주소 필요
- [ ] 앱 **환경설정 → AI 모델 → AI 서비스 연결 (이 PC)**: (필요 시 주소)·API 키 입력 → [모델 목록 불러오기(무료)] → 텍스트·이미지 모델 선택 → [연결 저장] (바로 적용, `config.env`에 저장)
  - 또는 시작 메뉴 [설정 열기]로 `config.env`에 `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_TEXT_MODEL`, `OPENAI_IMAGE_MODEL`, `OPENAI_API_MODE` 직접 입력 후 앱 재시작
  - **API 키는 이 화면이나 파일에만 넣고 채팅·메일·메신저에 붙여넣지 않기**
- [ ] 이미지 모델이 참조 이미지 입력·마스크 편집을 지원하는지 확인(웹툰 부분 수정에 필요). 지원하지 않으면 해당 기능에 오류와 안내가 표시됨
- [ ] 앱 **환경설정 → AI 비용 기준**: 회사 서비스 단가 입력 후 "확인했습니다" 켜기(기본값은 예시)
- [ ] 같은 화면에서 월 비용 한도·경고 비율·초과 시 차단 설정
- [ ] **환경설정 → AI 모델 → 연결 테스트**로 실제 호출 1회 확인(유료 1회, 확인 후 실행)
- [ ] 회사 정책상 사내자료·사고경위서를 이 AI 서비스로 보내도 되는지 확인(앱은 전송 전 익명화·확인 절차 제공)

---

## 3. 선택 기능 — 설정하지 않으면 해당 화면에 안내만 표시

| 기능 | 할 일 (`config.env`에 입력 후 앱 재시작) |
|---|---|
| 법령 자동 검색·개정 확인 | [open.law.go.kr](https://open.law.go.kr)에서 OPEN API 신청 → 승인 후 발급 ID를 `LAW_API_OC`에 입력. 신청 시 등록한 IP 등과 이 PC의 요청 정보가 맞아야 함 |
| 정보 수집 허용 도메인 | 기본 공식기관 목록 외 도메인이 필요할 때만 `INTEL_ALLOWED_HOSTS` 추가 |
| 포트 변경 | 3939가 다른 프로그램과 겹치면 `APP_PORT=3940` 등 |
| 자동 저장 주기 | `AUTOSAVE_MINUTES` (기본 5분) |

로컬 버전에서 쓰지 않는 기능: PC 알림(Web Push), OpenAI 조직 실제 비용 카드(`OPENAI_ADMIN_KEY`), 이메일 인증·Google 로그인·비밀번호 재설정 메일.

---

## 4. 데이터 관리 (사용자 책임)
- [ ] 데이터 위치 확인: 시작 메뉴 [데이터 폴더 열기] = `%LOCALAPPDATA%\SafetyContentStudio\data` (`current` 최신, `prev` 직전)
- [ ] **정기 백업**: 앱을 종료한 뒤 `data` 폴더 전체를 USB·NAS 등에 복사
- [ ] 결과물(PPTX·DOCX·PDF·EPUB·이미지)은 앱에서 내려받아 별도 보관
- [ ] PC 분실·공유에 대비해 Windows 계정 암호·디스크 암호화(BitLocker 등) 사용 권장
- [ ] 제거할 때 데이터 삭제 여부를 묻는 창에서 [아니요]를 누르면 데이터가 보존됨

---

## 5. 이전 클라우드 배포 정리 (직접 해야 함)
이 버전은 클라우드를 사용하지 않습니다. 이전에 만든 서비스를 더 쓰지 않는다면:
- [ ] Vercel 프로젝트 삭제(Settings → General → Delete Project) — 환경변수에 넣었던 키도 함께 삭제됨
- [ ] Firebase 프로젝트 삭제(프로젝트 설정 → 일반 → 프로젝트 삭제) 또는 최소한 서비스 계정 키 폐기(IAM → 서비스 계정 → 키 삭제)
- [ ] Firebase에 남은 데이터가 필요하면 삭제 전에 내려받기(이 버전으로 자동 이전되지 않음)
- [ ] 클라우드에 넣었던 OpenAI 키를 더 쓰지 않으면 OpenAI Platform에서 키 폐기

---

## 6. 설치 후 직접 확인 (개발 환경에서 검증하지 못한 항목)
- [ ] 실제 Windows 10/11 PC에서 설치 → 실행 → 종료 → 다시 실행 후 데이터 유지 (같은 구성을 Linux에서 검증함. Windows 실기기는 미검증)
- [ ] 회사 AI 서비스로 실제 생성: 웹툰 컷 1장(마스크 부분 수정 포함), 포스터 1장, 30분 교육자료 1건
- [ ] (`LAW_API_OC` 설정 시) 법령 1건 검색·가져오기
- [ ] 내려받은 PPTX·DOCX·EPUB을 PowerPoint·Word·전자책 앱에서 열어 확인. [Noto Sans KR](https://fonts.google.com/noto/specimen/Noto+Sans+KR) 글꼴 설치 권장
- [ ] 회사 백신·보안 프로그램이 `java.exe`·`node.exe` 실행이나 127.0.0.1 포트 사용을 막지 않는지

---

## 7. 문제 해결

| 증상 | 원인 | 해결 |
|---|---|---|
| 실행 창에 "포트 …를 다른 프로그램이 사용 중" | 3939 또는 내부 포트(19099·18080·18081·19199·14400·14500·39391) 충돌 | 앱 포트면 `APP_PORT` 변경. 내부 포트면 해당 프로그램 종료 또는 PC 재시작 |
| "이미 실행 중입니다" | 앱이 이미 켜져 있음 | 브라우저가 자동으로 열림. 이상하면 시작 메뉴 [종료] 후 다시 시작 |
| AI 기능에 "설정 필요" 안내 | 주소·키 미설정 | [환경설정 → AI 모델 → AI 서비스 연결]에서 입력·저장 |
| [모델 목록 불러오기] 실패 | 401/403: 키 오류, 404: 주소 오류 또는 목록 기능 없음, 접속 불가: VPN·사내망·방화벽 | 화면 안내에 따라 수정. 목록 기능이 없으면 모델 이름 직접 입력 |
| 연결 테스트 실패(404 등) | 주소 끝 `/v1` 누락, 서비스가 Responses API 미지원, 모델명 오류 | 주소·모델명 확인, API 호출 방식을 Chat Completions로 변경 |
| AI 분석·생성만 400 오류 / "JSON 형식이 아닙니다" | 서비스가 구조화 출력(json_schema)을 지원하지 않음 | JSON 출력 방식을 JSON 모드 → 지시문만 순으로 변경 |
| 앱 재시작 후 "로그인 유지 기간이 끝났습니다" | 로컬 저장소는 재시작 시 로그인 유지 정보를 보관하지 않음 | 다시 로그인(정상 동작) |
| 저장된 데이터가 안 보임 | `current` 손상 | 앱 종료 → `data\current`를 다른 이름으로 바꾸고 `prev`를 `current`로 변경 → 다시 시작 |
| 그 밖의 오류 | — | `%LOCALAPPDATA%\SafetyContentStudio\logs`의 `launcher.log`, `app.log`, `emulators.log` 확인 |
