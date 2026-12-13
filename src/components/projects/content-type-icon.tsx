import * as React from "react";
import { BookImage, BookOpen, FileText, GalleryHorizontalEnd, Globe, GraduationCap, Image as ImageIcon, MessagesSquare, type LucideIcon } from "lucide-react";

const MAP: Record<string, LucideIcon> = {
  webtoon: BookImage,
  poster: ImageIcon,
  cardnews: GalleryHorizontalEnd,
  education: GraduationCap,
  tbm: MessagesSquare,
  ebook: BookOpen,
  publishing: Globe,
};

export function ContentTypeIcon({ type, className }: { type: string; className?: string }) {
  return React.createElement(MAP[type] ?? FileText, { className });
}
