import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Firestore Timestamp | Date | number | string → Date (or null) */
export function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === "number" || typeof value === "string") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === "object" && value !== null) {
    const v = value as { toDate?: () => Date; seconds?: number };
    if (typeof v.toDate === "function") return v.toDate();
    if (typeof v.seconds === "number") return new Date(v.seconds * 1000);
  }
  return null;
}

export function formatDate(value: unknown, withTime = false): string {
  const d = toDate(value);
  if (!d) return "-";
  return d.toLocaleString("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

/** YYYY-MM-DD (input[type=date] 값) */
export function toDateInput(value: unknown): string {
  const d = toDate(value);
  if (!d) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function formatUsd(v: number): string {
  return `$${(Math.round(v * 10000) / 10000).toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
}

export function yyyymm(d = new Date()): string {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function splitTags(input: string): string[] {
  return Array.from(
    new Set(
      input
        .split(/[,#\s]+/)
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ).slice(0, 30);
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  return "알 수 없는 오류가 발생했습니다.";
}
