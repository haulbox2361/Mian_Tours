"use client";

import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { STEPS } from "@/lib/planner";

/** Compact progress indicator. Completed steps are buttons so the customer can go back; later steps are not reachable. */
export function Stepper({ current, reached, onGo }: { current: number; reached: number; onGo: (step: number) => void }) {
  const label = STEPS.find((s) => s.id === current)?.label;
  return (
    <nav aria-label="Trip planner progress" className="mb-8">
      <p className="mb-3 text-sm font-medium text-muted" aria-live="polite">Step {current} of {STEPS.length} · <span className="text-foreground">{label}</span></p>
      <ol className="flex gap-1.5">
        {STEPS.map((s) => {
          const done = s.id < current || s.id <= reached;
          const canGo = s.id <= reached && s.id !== current;
          return (
            <li key={s.id} className="flex-1">
              <button
                type="button" disabled={!canGo} onClick={() => onGo(s.id)}
                aria-current={s.id === current ? "step" : undefined} aria-label={`Step ${s.id}: ${s.label}${s.id === current ? " (current)" : done ? " (done)" : ""}`}
                className={cn(
                  "block h-1.5 w-full rounded-full transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
                  s.id === current ? "bg-brand" : done ? "bg-brand/45 hover:bg-brand/70" : "bg-border-strong/60",
                  !canGo && "cursor-default",
                )}
              />
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Whole-number control with + and − buttons (large tap targets for phones). */
export function Qty({ label, value, min = 0, max = 99, onChange, className }: {
  label: string; value: number; min?: number; max?: number; onChange: (n: number) => void; className?: string;
}) {
  const btn = "flex size-10 items-center justify-center rounded-full border border-control-border bg-surface text-lg leading-none transition hover:bg-surface-alt active:scale-95 disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
  return (
    <div role="group" aria-label={label} className={cn("inline-flex items-center gap-3", className)}>
      <button type="button" className={btn} aria-label={`Decrease ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>−</button>
      <output aria-live="polite" className="min-w-8 text-center text-base font-semibold tabular-nums">{value}</output>
      <button type="button" className={btn} aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>+</button>
    </div>
  );
}

/** A card that is really a radio button or checkbox underneath, so keyboard and screen readers work natively. */
export function ChoiceCard({ type, name, checked, onChange, disabled, children, className }: {
  type: "radio" | "checkbox"; name?: string; checked: boolean; onChange: () => void; disabled?: boolean; children: ReactNode; className?: string;
}) {
  return (
    <label className={cn(
      "relative block cursor-pointer rounded-lg border bg-surface transition duration-200",
      "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand",
      checked ? "border-brand ring-2 ring-brand/25" : "border-border hover:border-border-strong hover:shadow-sm",
      disabled && "cursor-not-allowed opacity-60", className,
    )}>
      <input type={type} name={name} checked={checked} onChange={onChange} disabled={disabled} className="sr-only" />
      {children}
    </label>
  );
}

export function StepHeading({ title, description, headingRef }: { title: string; description?: string; headingRef?: React.Ref<HTMLHeadingElement> }) {
  return (
    <div className="mb-6">
      <h2 ref={headingRef} tabIndex={-1} className="text-h2 font-semibold tracking-tight outline-none">{title}</h2>
      {description && <p className="mt-2 max-w-2xl text-muted">{description}</p>}
    </div>
  );
}

export function Notice({ tone = "info", children, className, ...rest }: { tone?: "info" | "warning" | "danger" | "success"; children: ReactNode } & ComponentProps<"div">) {
  const tones = { info: "bg-info-soft text-info", warning: "bg-warning-soft text-warning", danger: "bg-danger-soft text-danger", success: "bg-success-soft text-success" };
  return <div className={cn("rounded-md px-4 py-3 text-sm", tones[tone], className)} {...rest}>{children}</div>;
}

export function FieldError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <p role="alert" className="mt-2 text-sm text-danger">{children}</p>;
}
