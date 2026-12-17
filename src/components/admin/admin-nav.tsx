"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { hasPermission } from "@/lib/permissions";

export const ADMIN_NAV: { href: string; label: string; permission?: string }[] = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/inquiries", label: "Custom inquiries", permission: "bookings:read" },
  { href: "/admin/quotations", label: "Quotations", permission: "quotations:read" },
  { href: "/admin/bookings", label: "Group bookings", permission: "bookings:read" },
  { href: "/admin/tours", label: "Upcoming tours", permission: "tours:read" },
  { href: "/admin/packages", label: "Tour packages", permission: "packages:read" },
  { href: "/admin/destinations", label: "Destinations", permission: "destinations:read" },
  { href: "/admin/hotels", label: "Hotels", permission: "hotels:read" },
  { href: "/admin/vehicles", label: "Transportation", permission: "transportation:read" },
  { href: "/admin/services", label: "Services", permission: "services:read" },
  { href: "/admin/pricing", label: "Pricing rules", permission: "pricing:read" },
  { href: "/admin/content", label: "Website content", permission: "content:read" },
  { href: "/admin/customers", label: "Customers", permission: "customers:read" },
  { href: "/admin/users", label: "Staff accounts", permission: "admin_users:read" },
  { href: "/admin/settings", label: "Company settings", permission: "settings:read" },
  { href: "/admin/notifications", label: "E-mail notifications", permission: "notifications:read" },
  { href: "/admin/audit", label: "Audit log", permission: "audit:read" },
  { href: "/admin/account", label: "My account" },
];

/** Hides areas the role cannot open. This is tidiness only: every page and service checks permission itself. */
export function AdminNav({ permissions }: { permissions: readonly string[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Admin" className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
      {ADMIN_NAV.filter((i) => !i.permission || hasPermission(permissions, i.permission)).map((i) => {
        const active = i.href === "/admin" ? path === "/admin" : path === i.href || path.startsWith(`${i.href}/`);
        return (
          <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined}
            className={cn("whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium transition-colors", active ? "bg-brand-soft text-brand" : "text-muted hover:bg-surface-alt hover:text-foreground")}>
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
