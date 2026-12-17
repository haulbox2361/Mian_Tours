"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export type DropdownItem = { label: string; onSelect?: () => void; href?: string; danger?: boolean; disabled?: boolean };

/** Action menu with keyboard support: Enter/Space/ArrowDown opens, arrows move, Home/End jump, Escape closes. */
export function Dropdown({ label, items, align = "left", className, trigger }: {
  label: string; items: DropdownItem[]; align?: "left" | "right"; className?: string; trigger?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLElement | null)[]>([]);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => { if (open) itemRefs.current[active]?.focus(); }, [open, active]);

  const enabled = items.map((it, i) => (it.disabled ? -1 : i)).filter((i) => i >= 0);

  function move(delta: number) {
    const pos = enabled.indexOf(active);
    setActive(enabled[(pos + delta + enabled.length) % enabled.length]);
  }

  function close(returnFocus = true) {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }

  function onMenuKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Home") { e.preventDefault(); setActive(enabled[0]); }
    else if (e.key === "End") { e.preventDefault(); setActive(enabled[enabled.length - 1]); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Tab") { setOpen(false); }
  }

  return (
    <div ref={rootRef} className={cn("relative inline-block", className)}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => { setActive(enabled[0] ?? 0); setOpen((o) => !o); }}
        onKeyDown={(e) => { if (e.key === "ArrowDown" && !open) { e.preventDefault(); setActive(enabled[0] ?? 0); setOpen(true); } }}
        className="inline-flex h-10 items-center gap-2 rounded-full border border-control-border bg-surface px-4 text-sm font-medium transition hover:bg-surface-alt"
      >
        {trigger ?? label}
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          className={cn("absolute z-40 mt-2 min-w-48 rounded-md border border-border bg-surface p-1.5 shadow-lg", align === "right" ? "right-0" : "left-0")}
        >
          {items.map((it, i) => {
            const cls = cn(
              "flex w-full items-center rounded-sm px-3 py-2 text-left text-sm outline-none transition-colors",
              it.danger ? "text-danger focus:bg-danger-soft" : "text-foreground focus:bg-surface-alt",
              it.disabled && "pointer-events-none opacity-50",
            );
            const common = {
              role: "menuitem" as const,
              tabIndex: i === active ? 0 : -1,
              ref: (el: HTMLElement | null) => { itemRefs.current[i] = el; },
              className: cls,
              "aria-disabled": it.disabled || undefined,
            };
            return it.href ? (
              <a key={it.label} href={it.href} {...common} onClick={() => close(false)}>{it.label}</a>
            ) : (
              <button key={it.label} type="button" {...common} onClick={() => { it.onSelect?.(); close(); }}>{it.label}</button>
            );
          })}
        </div>
      )}
    </div>
  );
}
