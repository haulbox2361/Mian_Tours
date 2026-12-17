import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

/** Scrolls horizontally inside its own container so the page never scrolls sideways on mobile. */
export function Table({ className, wrapperClassName, caption, ...props }: ComponentProps<"table"> & { wrapperClassName?: string; caption?: string }) {
  return (
    <div className={cn("relative w-full overflow-x-auto rounded-lg border border-border bg-surface", wrapperClassName)}>
      <table className={cn("w-full min-w-max border-collapse text-left text-sm", className)} {...props}>
        {caption && <caption className="sr-only">{caption}</caption>}
        {props.children}
      </table>
    </div>
  );
}
export const THead = (p: ComponentProps<"thead">) => <thead className="bg-surface-alt" {...p} />;
export const TBody = (p: ComponentProps<"tbody">) => <tbody className="divide-y divide-border" {...p} />;
export const TR = ({ className, ...p }: ComponentProps<"tr">) => <tr className={cn("transition-colors hover:bg-surface-warm", className)} {...p} />;
export const TH = ({ className, ...p }: ComponentProps<"th">) => (
  <th scope="col" className={cn("whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted", className)} {...p} />
);
export const TD = ({ className, ...p }: ComponentProps<"td">) => <td className={cn("px-4 py-3 align-middle text-foreground", className)} {...p} />;
