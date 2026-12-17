/** Which permission opens each part of /admin and which one is needed to change things there. */
import { hasPermission } from "./permissions";

const SECTIONS: Record<string, { read: string; write?: string }> = {
  inquiries: { read: "bookings:read" }, bookings: { read: "bookings:read" }, quotations: { read: "quotations:read" },
  tours: { read: "tours:read", write: "tours:write" }, packages: { read: "packages:read", write: "packages:write" },
  destinations: { read: "destinations:read", write: "destinations:write" }, hotels: { read: "hotels:read", write: "hotels:write" },
  vehicles: { read: "transportation:read", write: "transportation:write" }, services: { read: "services:read", write: "services:write" },
  pricing: { read: "pricing:read", write: "pricing:write" }, customers: { read: "customers:read", write: "customers:write" },
  users: { read: "admin_users:read", write: "admin_users:write" }, settings: { read: "settings:read", write: "settings:write" },
  content: { read: "content:read", write: "content:write" },
  audit: { read: "audit:read" }, notifications: { read: "notifications:read", write: "notifications:write" },
};
const sectionOf = (path: string) => SECTIONS[path.split("/")[2] ?? ""];

export function canWriteAt(permissions: readonly string[], path: string): boolean {
  const s = sectionOf(path);
  return !s?.write || hasPermission(permissions, s.write);
}
/** False for an area the role cannot read, and for a "new item" screen it cannot save. */
export function canOpen(permissions: readonly string[], path: string): boolean {
  const s = sectionOf(path);
  if (!s) return true;
  return hasPermission(permissions, s.read) && (!path.endsWith("/new") || canWriteAt(permissions, path));
}
