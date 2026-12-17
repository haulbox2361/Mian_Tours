/** Single source of truth for role permissions. Enforcement happens on the server (Part 09). */
export const ROLE_KEYS = ["super_admin", "manager", "booking_staff"] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

const catalog = ["destinations", "hotels", "transportation", "services", "packages", "tours"] as const;

export const ROLE_PERMISSIONS: Record<RoleKey, string[]> = {
  super_admin: ["*"],
  manager: [
    ...catalog.flatMap((r) => [`${r}:read`, `${r}:write`, `${r}:delete`]),
    "bookings:read", "bookings:update", "bookings:assign",
    "quotations:read", "quotations:write",
    "pricing:read", "pricing:write",
    "customers:read", "customers:write",
    "content:read", "content:write",
    "settings:read",
    "notes:write",
  ],
  booking_staff: [
    "bookings:read", "bookings:update",
    "quotations:read", "quotations:write",
    "customers:read",
    "notes:write",
    "tours:read", "destinations:read", "hotels:read", "transportation:read", "services:read", "packages:read",
  ],
};

export function hasPermission(permissions: readonly string[], needed: string): boolean {
  return permissions.includes("*") || permissions.includes(needed);
}
