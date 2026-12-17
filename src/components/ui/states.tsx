import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

function StateShell({ icon, title, description, action, tone, className }: {
  icon: ReactNode; title: string; description?: string; action?: ReactNode; tone: "neutral" | "danger"; className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed px-6 py-14 text-center",
      tone === "danger" ? "border-danger/30 bg-danger-soft/40" : "border-border-strong bg-surface-warm", className)}>
      <div aria-hidden="true" className={cn("flex size-12 items-center justify-center rounded-full", tone === "danger" ? "bg-danger-soft text-danger" : "bg-brand-soft text-brand")}>
        {icon}
      </div>
      <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
      {description && <p className="max-w-md text-sm text-muted">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

const svg = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function EmptyState(props: { title: string; description?: string; action?: ReactNode; className?: string }) {
  return <StateShell tone="neutral" icon={<svg {...svg}><path d="m3 20 6-10 4 6 3-4 5 8z" /><circle cx="17" cy="6" r="2" /></svg>} {...props} />;
}

export function ErrorState({ title = "Something went wrong", description = "Please try again.", ...rest }: { title?: string; description?: string; action?: ReactNode; className?: string }) {
  return (
    <div role="alert">
      <StateShell tone="danger" icon={<svg {...svg}><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.5v.01" /></svg>} title={title} description={description} {...rest} />
    </div>
  );
}
