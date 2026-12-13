import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { ApiError } from "./api";

/* =====================================================================
 * 외부 자료 수집용 안전한 fetch (SSRF 방지)
 *  - https만 허용, 허용 도메인 목록(공식기관)만 접속
 *  - DNS 결과가 사설·예약 주소이면 차단, 리다이렉트도 매번 재검사(최대 3회)
 *  - 응답 크기·시간 제한
 *  - 테스트 전용: NODE_ENV가 production이 아니고 INTEL_TEST_ALLOW_LOOPBACK=1이면 127.0.0.1(http) 허용
 * ===================================================================== */

export const DEFAULT_INTEL_HOSTS = ["law.go.kr", "moel.go.kr", "kosha.or.kr", "data.go.kr", "korea.kr", "mois.go.kr", "safekorea.go.kr"];

export function allowedHosts(): string[] {
  const env = (process.env.INTEL_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return env.length ? env : DEFAULT_INTEL_HOSTS;
}

function testLoopback() {
  return process.env.NODE_ENV !== "production" && process.env.INTEL_TEST_ALLOW_LOOPBACK === "1";
}

export function hostAllowed(host: string, list = allowedHosts()): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return list.some((d) => h === d || h.endsWith(`.${d}`));
}

/** 사설·루프백·링크로컬·예약 주소 */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return isPrivateAddress(v.slice(7));
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
}

export function checkUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new ApiError(400, "INVALID_URL", "주소 형식이 올바르지 않습니다.", "https://로 시작하는 전체 주소를 입력하세요.");
  }
  const loop = testLoopback() && (u.hostname === "127.0.0.1" || u.hostname === "localhost");
  if (u.protocol !== "https:" && !loop) throw new ApiError(400, "HTTPS_REQUIRED", "https 주소만 수집할 수 있습니다.");
  if (u.username || u.password) throw new ApiError(400, "INVALID_URL", "인증 정보가 포함된 주소는 사용할 수 없습니다.");
  if (!loop && !hostAllowed(u.hostname)) {
    throw new ApiError(
      403,
      "HOST_NOT_ALLOWED",
      `허용되지 않은 출처입니다: ${u.hostname}`,
      `자동 수집은 공식기관 도메인(${allowedHosts().join(", ")})만 허용합니다. 다른 사이트 자료는 [URL 등록·수동 업로드]로 추가하거나, 관리자가 서버 환경변수 INTEL_ALLOWED_HOSTS에 도메인을 추가하세요.`,
    );
  }
  return u;
}

async function assertPublicHost(u: URL) {
  if (testLoopback() && (u.hostname === "127.0.0.1" || u.hostname === "localhost")) return;
  if (isIP(u.hostname)) {
    if (isPrivateAddress(u.hostname)) throw new ApiError(403, "PRIVATE_ADDRESS", "내부망 주소에는 접속할 수 없습니다.");
    return;
  }
  let addrs: { address: string }[];
  try {
    addrs = await lookup(u.hostname, { all: true });
  } catch {
    throw new ApiError(502, "DNS_FAILED", `주소를 찾을 수 없습니다: ${u.hostname}`, "주소가 정확한지 확인하세요.");
  }
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new ApiError(403, "PRIVATE_ADDRESS", "내부망 주소로 연결되는 주소는 사용할 수 없습니다.");
}

export async function safeFetchText(raw: string, opts: { maxBytes?: number; timeoutMs?: number } = {}): Promise<{ text: string; finalUrl: string; contentType: string }> {
  const maxBytes = opts.maxBytes ?? 2 * 1024 * 1024;
  let url = checkUrl(raw);
  for (let hop = 0; hop < 4; hop++) {
    await assertPublicHost(url);
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
        headers: { accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5", "user-agent": "SafetyContentStudio-Collector/1.0" },
        cache: "no-store",
      });
    } catch (e) {
      throw new ApiError(502, "FETCH_FAILED", `자료를 가져오지 못했습니다: ${(e as Error).message}`, "주소와 네트워크 상태를 확인하세요.");
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) throw new ApiError(502, "FETCH_FAILED", "리다이렉트 주소가 없습니다.");
      url = checkUrl(new URL(loc, url).toString());
      continue;
    }
    if (!res.ok) throw new ApiError(502, "FETCH_FAILED", `출처 응답 오류(${res.status})`, "주소가 바뀌었거나 일시적인 오류일 수 있습니다.");
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel();
          throw new ApiError(413, "TOO_LARGE", `응답이 너무 큽니다(${Math.round(maxBytes / 1024 / 1024)}MB 초과).`);
        }
        chunks.push(value);
      }
    }
    const buf = Buffer.concat(chunks);
    return { text: buf.toString("utf8"), finalUrl: url.toString(), contentType: res.headers.get("content-type") ?? "" };
  }
  throw new ApiError(502, "TOO_MANY_REDIRECTS", "리다이렉트가 너무 많습니다.");
}
