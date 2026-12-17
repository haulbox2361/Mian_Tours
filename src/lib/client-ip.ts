import { isIP } from "node:net";

/**
 * Caller's IP from proxy headers, or null. Validated because it is stored in `inet` columns.
 * The header is only trustworthy behind a host that overwrites it (e.g. Vercel).
 */
export function clientIp(h: { get(name: string): string | null }): string | null {
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || "";
  return isIP(ip) && !ip.includes("%") ? ip : null;
}
