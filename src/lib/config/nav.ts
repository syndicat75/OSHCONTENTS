import {
  LayoutDashboard,
  Lightbulb,
  BookImage,
  Image as ImageIcon,
  GalleryHorizontalEnd,
  GraduationCap,
  MessagesSquare,
  BookOpen,
  Globe,
  Users,
  Mountain,
  Images,
  LayoutTemplate,
  Palette,
  ScrollText,
  Siren,
  Scale,
  ShieldCheck,
  Factory,
  Radar,
  History,
  CalendarDays,
  ClipboardCheck,
  BarChart3,
  Coins,
  Settings,
  Shuffle,
  ListChecks,
  type LucideIcon,
} from "lucide-react";
import type { Permission } from "@/lib/auth/roles";

export type ModuleStatus = "available" | "partial" | "planned";

export interface NavItem {
  key: string;
  label: string;
  href: string;
  icon: LucideIcon;
  /** 개발 단계(DEVELOPMENT_PLAN.md 참조) */
  stage: 1 | 2 | 3 | 4 | 5 | 6;
  status: ModuleStatus;
  summary: string;
  /** 메뉴 노출에 필요한 권한(없으면 모든 로그인 사용자) */
  permission?: Permission;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "콘텐츠 제작",
    items: [
      { key: "dashboard", label: "통합 대시보드", href: "/dashboard", icon: LayoutDashboard, stage: 1, status: "available", summary: "전체 콘텐츠 제작 및 운영 현황" },
      { key: "planner", label: "AI 콘텐츠 기획실", href: "/planner", icon: Lightbulb, stage: 4, status: "available", summary: "AI 주제 추천, 제작 계획 수립, 콘텐츠 중복 확인" },
      { key: "osmu", label: "원소스 멀티유즈", href: "/osmu", icon: Shuffle, stage: 3, status: "available", summary: "주제 하나를 등록해 웹툰·포스터·카드뉴스·게시자료로 활용, 원본 변경 시 업데이트 필요 표시" },
      { key: "webtoon", label: "AI 웹툰 제작소", href: "/webtoon", icon: BookImage, stage: 2, status: "available", summary: "기본정보 → 자료 → 캐릭터 → 스토리 → 콘티 → 이미지 → 편집 → 출력" },
      { key: "poster", label: "AI 포스터 제작소", href: "/poster", icon: ImageIcon, stage: 3, status: "available", summary: "안전보건 포스터 AI 제안 및 편집, A3·A4 출력" },
      { key: "cardnews", label: "AI 카드뉴스 제작소", href: "/cardnews", icon: GalleryHorizontalEnd, stage: 3, status: "available", summary: "주제 하나로 여러 장의 카드뉴스 제작" },
      { key: "education", label: "안전보건교육자료 제작소", href: "/education", icon: GraduationCap, stage: 5, status: "available", summary: "교안·슬라이드·강사 설명·평가문제 생성, PPTX·DOCX·PDF 출력" },
      { key: "tbm", label: "TBM 자료 제작소", href: "/tbm", icon: MessagesSquare, stage: 5, status: "available", summary: "3·5·10분 TBM 내용·진행 대본, 참여자 확인란 A4 출력" },
      { key: "quiz", label: "안전보건 퀴즈 제작소", href: "/quiz", icon: ListChecks, stage: 5, status: "available", summary: "객관식·OX 문제 출제·편집, 문제지·정답지 출력" },
      { key: "ebook", label: "안전보건 전자책 제작소", href: "/ebook", icon: BookOpen, stage: 5, status: "available", summary: "기존 콘텐츠를 묶어 PDF·EPUB 전자책 생성" },
      { key: "publishing", label: "홈페이지 게시자료 제작소", href: "/publishing", icon: Globe, stage: 3, status: "available", summary: "게시글·썸네일·HTML·ZIP 패키지 생성" },
    ],
  },
  {
    label: "콘텐츠 자산 관리",
    items: [
      { key: "characters", label: "캐릭터 라이브러리", href: "/characters", icon: Users, stage: 2, status: "available", summary: "캐릭터 설정·참조 이미지 관리" },
      { key: "backgrounds", label: "배경 라이브러리", href: "/backgrounds", icon: Mountain, stage: 2, status: "available", summary: "사업장 배경 및 참조 사진 관리" },
      { key: "images", label: "이미지 라이브러리", href: "/images", icon: Images, stage: 2, status: "partial", summary: "이미지 태그·검색·이용권한 관리" },
      { key: "templates", label: "디자인 템플릿", href: "/templates", icon: LayoutTemplate, stage: 3, status: "available", summary: "웹툰·포스터·카드뉴스·교육자료 템플릿" },
      { key: "brands", label: "브랜드 관리", href: "/brands", icon: Palette, stage: 1, status: "available", summary: "회사 로고·색상·폰트·문구 관리", permission: "project.read" },
      { key: "prompts", label: "프롬프트 라이브러리", href: "/prompts", icon: ScrollText, stage: 2, status: "available", summary: "프롬프트 버전·이력 관리" },
    ],
  },
  {
    label: "안전보건 정보 관리",
    items: [
      { key: "accidents", label: "산업재해 사례 데이터베이스", href: "/accidents", icon: Siren, stage: 4, status: "available", summary: "재해사례 등록·AI 추출·원소스 멀티유즈" },
      { key: "laws", label: "안전보건 법령 데이터베이스", href: "/laws", icon: Scale, stage: 4, status: "available", summary: "법령 원문·개정·시행일·검증상태 관리" },
      { key: "rules", label: "안전수칙 데이터베이스", href: "/safety-rules", icon: ShieldCheck, stage: 4, status: "available", summary: "작업별 안전수칙 관리" },
      { key: "hazards", label: "업종별 유해·위험요인", href: "/hazards", icon: Factory, stage: 4, status: "available", summary: "레미콘·석산 등 업종별 위험요인" },
      { key: "intel", label: "안전보건 정보수집센터", href: "/intel", icon: Radar, stage: 4, status: "available", summary: "공식기관 자료 수집·URL 등록·중복 제거" },
    ],
  },
  {
    label: "운영 관리",
    items: [
      { key: "projects", label: "콘텐츠 제작 이력", href: "/projects", icon: History, stage: 1, status: "available", summary: "프로젝트·버전·휴지통 관리" },
      { key: "calendar", label: "콘텐츠 캘린더·예약", href: "/calendar", icon: CalendarDays, stage: 6, status: "available", summary: "월간·주간·목록 캘린더, 반복 일정·알림, 예약 제작(서버 스케줄러)·실행 이력" },
      { key: "reviews", label: "검토 및 승인 관리", href: "/reviews", icon: ClipboardCheck, stage: 6, status: "available", summary: "검토 대기·수정 요청 목록, 승인 이력, AI 검토 기록" },
      { key: "analytics", label: "통계 및 분석", href: "/analytics", icon: BarChart3, stage: 6, status: "available", summary: "월별 제작 실적·유형·상태·담당자별 통계, 검토 소요기간, AI 비용, CSV" },
      { key: "usage", label: "AI 사용량 및 비용 관리", href: "/usage", icon: Coins, stage: 6, status: "available", summary: "모델·프로젝트·기능·일·월별 사용량, 예상/실제 비용, 월 한도·경고·차단", permission: "usage.read" },
      { key: "settings", label: "환경설정", href: "/settings", icon: Settings, stage: 1, status: "available", summary: "서비스 정보·사용자 권한·AI 모델·비용 기준" },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

export function findNavItem(pathname: string): NavItem | undefined {
  return NAV_ITEMS.find((i) => pathname === i.href || pathname.startsWith(i.href + "/"));
}

export const STAGE_LABEL: Record<number, string> = {
  1: "1단계 · 기본 시스템",
  2: "2단계 · 핵심 웹툰 제작",
  3: "3단계 · 콘텐츠 제작 확장",
  4: "4단계 · 안전보건 전문 기능",
  5: "5단계 · 교육 콘텐츠",
  6: "6단계 · 운영 자동화",
};
