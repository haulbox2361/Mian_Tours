import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

export function Container({ className, size = "default", ...props }: ComponentProps<"div"> & { size?: "narrow" | "default" | "wide" }) {
  return (
    <div
      className={cn("mx-auto w-full px-5 sm:px-8", size === "narrow" ? "max-w-3xl" : size === "wide" ? "max-w-[88rem]" : "max-w-7xl", className)}
      {...props}
    />
  );
}

/** Vertical rhythm for page sections. */
export function Section({ tone = "default", className, children, ...props }: ComponentProps<"section"> & { tone?: "default" | "alt" | "warm" }) {
  return (
    <section
      className={cn("py-16 sm:py-24", tone === "alt" && "bg-surface-alt", tone === "warm" && "bg-surface-warm", className)}
      {...props}
    >
      {children}
    </section>
  );
}

export function SectionHeading({ eyebrow, title, description, align = "left", className, as: Heading = "h2" }: {
  eyebrow?: string; title: string; description?: string; align?: "left" | "center"; className?: string; as?: "h1" | "h2";
}) {
  return (
    <div className={cn("mb-10 max-w-2xl sm:mb-14", align === "center" && "mx-auto text-center", className)}>
      {eyebrow && <p className="mb-3 text-sm font-semibold uppercase tracking-[0.14em] text-brand">{eyebrow}</p>}
      <Heading className="text-h2 font-semibold">{title}</Heading>
      {description && <p className="mt-4 text-lead text-muted">{description}</p>}
    </div>
  );
}
