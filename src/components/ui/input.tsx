import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

const control =
  "w-full rounded-md border border-control-border bg-surface px-4 text-[0.9375rem] text-foreground " +
  "placeholder:text-subtle transition duration-150 " +
  "hover:border-foreground/40 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25 " +
  "aria-[invalid=true]:border-danger aria-[invalid=true]:focus:ring-danger/25 " +
  "disabled:cursor-not-allowed disabled:bg-surface-alt disabled:text-subtle";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(control, "h-11", className)} {...props} />;
}

export function Textarea({ className, rows = 4, ...props }: ComponentProps<"textarea">) {
  return <textarea rows={rows} className={cn(control, "min-h-24 py-3", className)} {...props} />;
}

export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <select className={cn(control, "h-11 appearance-none bg-no-repeat pr-10", className)}
      style={{
        backgroundImage:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%235f6368' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m4 6 4 4 4-4'/%3E%3C/svg%3E\")",
        backgroundPosition: "right 0.9rem center",
      }}
      {...props}>
      {children}
    </select>
  );
}
