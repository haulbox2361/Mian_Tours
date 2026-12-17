"use client";

import { Badge } from "@/components/ui";
import { formatDate } from "@/lib/format";
import type { Itinerary } from "@/lib/planner";
import { Notice, StepHeading } from "./bits";

export function StepItinerary({ itinerary, headingRef }: { itinerary: Itinerary; headingRef: React.Ref<HTMLHeadingElement> }) {
  return (
    <section>
      <StepHeading headingRef={headingRef} title="Your suggested itinerary" description="A day-by-day outline built from your choices. You can still go back and change anything." />
      <Notice tone="warning" className="mb-6"><strong>Suggested plan, not a confirmed booking.</strong> {itinerary.disclaimer.replace(/^This is a suggested plan, not a confirmed booking\.\s*/, "")}</Notice>

      <ol className="space-y-4">
        {itinerary.days.map((d) => (
          <li key={d.day} className="rounded-lg border border-border bg-surface p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-lg font-semibold tracking-tight"><span className="text-brand">Day {d.day}</span> · {d.title}</h3>
              <time dateTime={d.date} className="text-sm text-muted">{formatDate(d.date, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</time>
            </div>
            {d.items.length > 0 && <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm">{d.items.map((it, i) => <li key={i}>{it}</li>)}</ul>}
            {d.overnight && (
              <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                <Badge tone="info">Overnight</Badge>
                <span>{d.overnight.destination}</span>
                {d.overnight.hotel ? <span className="text-muted">· {d.overnight.hotel} ({d.overnight.rooms} room{d.overnight.rooms === 1 ? "" : "s"}, to be confirmed)</span> : <span className="text-muted">· accommodation not chosen yet</span>}
              </p>
            )}
          </li>
        ))}
      </ol>

      {itinerary.summary.length > 0 && (
        <div className="mt-6 rounded-lg bg-surface-alt p-5">
          <h3 className="text-base font-semibold">Also requested</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{itinerary.summary.map((s) => <li key={s}>{s}</li>)}</ul>
        </div>
      )}
    </section>
  );
}
