"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import type { NavItem } from "@/lib/navigation";
import { buttonClasses } from "@/components/ui/button";
import { Logo } from "./logo";

/** Translucent sticky header: inline links on large screens, a menu button below `lg`. */
export function SiteHeader({ items, cta, companyName, logoUrl }: {
  items: NavItem[]; cta: NavItem; companyName?: string; logoUrl?: string | null;
}) {
  const pathname = usePathname() ?? "/";
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/"));

  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-xl supports-[backdrop-filter]:bg-white/70">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-6 px-5 sm:px-8">
        <Logo name={companyName} logoUrl={logoUrl} />

        <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
          {items.map((it) => (
            <Link
              key={it.href}
              href={it.href}
              aria-current={isActive(it.href) ? "page" : undefined}
              className={cn(
                "rounded-full px-3.5 py-2 text-sm transition-colors",
                isActive(it.href) ? "bg-brand-soft font-medium text-brand" : "text-muted hover:bg-surface-alt hover:text-foreground",
              )}
            >
              {it.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <Link href={cta.href} className={buttonClasses("primary", "sm", "hidden sm:inline-flex")}>{cta.label}</Link>
          <button
            type="button"
            className="inline-flex size-10 items-center justify-center rounded-full text-foreground transition hover:bg-surface-alt lg:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="mobile-nav"
            onClick={() => setOpen((o) => !o)}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 8h16M4 16h16" />}
            </svg>
          </button>
        </div>
      </div>

      {open && (
        <nav id="mobile-nav" aria-label="Mobile" className="border-t border-border bg-background px-5 pb-6 pt-3 lg:hidden">
          <ul className="flex flex-col">
            {items.map((it) => (
              <li key={it.href}>
                <Link
                  href={it.href}
                  onClick={() => setOpen(false)}
                  aria-current={isActive(it.href) ? "page" : undefined}
                  className={cn("block rounded-md px-3 py-3 text-base", isActive(it.href) ? "font-medium text-brand" : "text-foreground")}
                >
                  {it.label}
                </Link>
              </li>
            ))}
          </ul>
          <Link href={cta.href} onClick={() => setOpen(false)} className={buttonClasses("primary", "lg", "mt-4 w-full")}>{cta.label}</Link>
        </nav>
      )}
    </header>
  );
}
