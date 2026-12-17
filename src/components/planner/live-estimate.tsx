"use client";

import { useEffect, useState } from "react";
import { estimateTripAction } from "@/app/(site)/plan-your-trip/actions";
import { formatMoney } from "@/lib/format";
import type { Estimate } from "@/lib/planner-estimate";
import type { TripPlan } from "@/lib/planner";

/**
 * "Estimated so far": the price follows the customer's choices as they make them. Every number comes from the server
 * (never computed here); while a new figure is on its way the last one stays visible, dimmed, so the bar does not jump.
 */
export function LiveEstimate({ plan, enabled }: { plan: TripPlan; enabled: boolean }) {
  const key = JSON.stringify(plan);
  const [shown, setShown] = useState<{ key: string; estimate: Estimate } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const res = await estimateTripAction(JSON.parse(key));
      if (!stale && res.ok) setShown({ key, estimate: res.data });
    }, 450);
    return () => { stale = true; clearTimeout(timer); };
  }, [key, enabled]);

  const e = shown?.estimate;
  if (!enabled || !e) return null;
  const priced = e.lines.some((l) => l.totalMinor !== null);
  if (!priced && !e.hasQuoteItems) return null;
  const fresh = shown.key === key;

  return (
    <aside aria-label="Estimated cost so far" aria-busy={!fresh} className={`sticky bottom-3 z-10 mt-8 rounded-lg border border-border bg-surface/95 p-4 shadow-md backdrop-blur transition-opacity ${fresh ? "opacity-100" : "opacity-60"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <p className="text-sm text-muted">Estimated so far</p>
        <p className="text-lg font-semibold tabular-nums" role="status">{priced ? formatMoney(e.grandTotalMinor, e.currency) : "To be quoted"}</p>
      </div>
      <p className="mt-1 text-xs text-muted">
        {e.perPersonMinor !== null && <>About {formatMoney(e.perPersonMinor, e.currency)} per person. </>}
        {e.hasQuoteItems && "Some items will be quoted by our team. "}
        Updates as you choose. Final price confirmed by our team.
      </p>
    </aside>
  );
}
