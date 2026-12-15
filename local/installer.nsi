; SAFETY CONTENT STUDIO 로컬 설치판 설치 마법사 (NSIS 3)
; 빌드: scripts/build-local.mjs 가 STAGE, OUTFILE, VERSION 을 넘겨 실행한다.
Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"

!define APPNAME "Safety Content Studio"
!define APPKEY "SafetyContentStudio"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPKEY}"

Name "${APPNAME}"
OutFile "${OUTFILE}"
; 관리자 권한 없이 사용자 폴더에 설치
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\${APPKEY}"
InstallDirRegKey HKCU "Software\${APPKEY}" "InstallDir"
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "${APPNAME} ${VERSION} (로컬 전용)"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1042 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=1042 "FileDescription" "${APPNAME} 설치"
VIAddVersionKey /LANG=1042 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1042 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1042 "LegalCopyright" ""

!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "${APPNAME} 설치"
!define MUI_WELCOMEPAGE_TEXT "AI 안전보건 콘텐츠 통합 제작소(로컬 전용)를 설치합니다.$\r$\n$\r$\n• 모든 데이터는 이 PC에만 저장됩니다(외부 서버 업로드 없음, AI 호출 제외).$\r$\n• 관리자 권한 없이 현재 사용자 폴더에 설치됩니다.$\r$\n• 설치 후 [설정 열기]에서 AI 서비스(유진GPT 등) 주소·키·모델을 입력하세요."
!define MUI_FINISHPAGE_RUN "$INSTDIR\start.cmd"
!define MUI_FINISHPAGE_RUN_TEXT "지금 실행"
!define MUI_FINISHPAGE_SHOWREADME "$INSTDIR\README.txt"
!define MUI_FINISHPAGE_SHOWREADME_TEXT "사용 안내 보기"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Korean"

Section "Install"
  ; 실행 중이면 저장 후 종료
  ${If} ${FileExists} "$INSTDIR\stop.cmd"
    nsExec::Exec '"$INSTDIR\stop.cmd"'
  ${EndIf}
  ; 이전 버전 프로그램 파일 교체(사용자 데이터는 별도 폴더라 유지됨)
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\emulators"
  RMDir /r "$INSTDIR\runtime"
  RMDir /r "$INSTDIR\launcher"

  SetOutPath "$INSTDIR"
  File /r "${STAGE}\*.*"

  ; 바로가기
  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\start.cmd" "" "$SYSDIR\shell32.dll" 13
  CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME} 시작.lnk" "$INSTDIR\start.cmd" "" "$SYSDIR\shell32.dll" 13
  CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME} 종료(저장 후).lnk" "$INSTDIR\stop.cmd" "" "$SYSDIR\shell32.dll" 27
  CreateShortcut "$SMPROGRAMS\${APPNAME}\데이터 폴더 열기.lnk" "$INSTDIR\open-data.cmd" "" "$SYSDIR\shell32.dll" 4
  CreateShortcut "$SMPROGRAMS\${APPNAME}\설정 열기(AI 서비스 등).lnk" "$INSTDIR\open-config.cmd" "" "$SYSDIR\shell32.dll" 21
  CreateShortcut "$SMPROGRAMS\${APPNAME}\사용 안내.lnk" "$INSTDIR\README.txt"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\제거.lnk" "$INSTDIR\uninstall.exe"

  ; 제거 정보(현재 사용자)
  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKCU "Software\${APPKEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "${APPNAME} (로컬 전용)"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "${APPNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  ${If} ${FileExists} "$INSTDIR\stop.cmd"
    nsExec::Exec '"$INSTDIR\stop.cmd"'
  ${EndIf}
  Delete "$DESKTOP\${APPNAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APPNAME}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTKEY}"
  DeleteRegKey HKCU "Software\${APPKEY}"
  ; 사용자 데이터는 기본 보존. 원할 때만 삭제(확인 후)
  MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "저장된 데이터(프로젝트·이미지·계정·설정)도 삭제할까요?$\r$\n$\r$\n위치: $LOCALAPPDATA\${APPKEY}$\r$\n$\r$\n[아니요]를 누르면 데이터는 남겨 두고 프로그램만 제거합니다.$\r$\n삭제한 데이터는 복구할 수 없습니다." IDNO keepdata
    RMDir /r "$LOCALAPPDATA\${APPKEY}"
  keepdata:
SectionEnd
