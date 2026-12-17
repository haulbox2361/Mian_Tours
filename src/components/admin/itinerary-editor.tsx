"use client";
import { ReadOnlyGuard } from "./access";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Field, Input, Textarea } from "@/components/ui";
import type { ActionResult } from "@/lib/errors";

type Day = { title: string; description: string };
export type ItineraryDay = { dayNumber: number; title: string; description: string | null };

/**
 * Day-by-day itinerary. Day numbers are never typed: they follow the order of the rows, so gaps and repeats cannot happen.
 * Saving replaces the whole itinerary; the server checks it again (day count against the tour's length).
 */
function Editor({ initial, maxDays, save }: {
  initial: ItineraryDay[];
  maxDays: number;
  save: (days: { dayNumber: number; title: string; description: string | null }[]) => Promise<ActionResult<unknown>>;
}) {
  const router = useRouter();
  const [days, setDays] = useState<Day[]>(initial.map((d) => ({ title: d.title, description: d.description ?? "" })));
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const set = (i: number, patch: Partial<Day>) => setDays((all) => all.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const move = (i: number, by: -1 | 1) => setDays((all) => {
    const t = i + by;
    if (t < 0 || t >= all.length) return all;
    const next = [...all];
    [next[i], next[t]] = [next[t], next[i]];
    return next;
  });

  function submit() {
    setMsg(null);
    const cleaned = days.map((d, i) => ({ dayNumber: i + 1, title: d.title.trim(), description: d.description.trim() || null }));
    if (cleaned.some((d) => !d.title)) { setMsg({ tone: "error", text: "Give every day a title, or remove the empty day." }); return; }
    start(async () => {
      const res = await save(cleaned);
      if (res.ok) { setMsg({ tone: "ok", text: "Itinerary saved." }); router.refresh(); } else setMsg({ tone: "error", text: res.error });
    });
  }

  return (
    <div className="space-y-4">
      {days.length === 0 && <p className="text-sm text-muted">No itinerary yet. Add the first day.</p>}
      {days.map((d, i) => (
        <fieldset key={i} className="space-y-3 rounded-md border border-border bg-surface p-4">
          <legend className="px-1 text-sm font-semibold">Day {i + 1}</legend>
          <Field label="Title"><Input value={d.title} maxLength={150} onChange={(e) => set(i, { title: e.target.value })} /></Field>
          <Field label="What happens (optional)"><Textarea rows={3} value={d.description} maxLength={2000} onChange={(e) => set(i, { description: e.target.value })} /></Field>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move day ${i + 1} up`}>↑ Up</Button>
            <Button size="sm" variant="secondary" disabled={i === days.length - 1} onClick={() => move(i, 1)} aria-label={`Move day ${i + 1} down`}>↓ Down</Button>
            <Button size="sm" variant="ghost" onClick={() => setDays((all) => all.filter((_, j) => j !== i))} aria-label={`Remove day ${i + 1}`}>Remove</Button>
          </div>
        </fieldset>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="sm" disabled={days.length >= maxDays} onClick={() => setDays((all) => [...all, { title: "", description: "" }])}>Add day</Button>
        <Button size="sm" loading={pending} onClick={submit}>Save itinerary</Button>
        {days.length >= maxDays && <span className="text-sm text-muted">This tour lasts {maxDays} day{maxDays === 1 ? "" : "s"}.</span>}
        <p role={msg?.tone === "error" ? "alert" : "status"} className={msg?.tone === "error" ? "text-sm text-danger" : "text-sm text-success"}>{msg?.text}</p>
      </div>
    </div>
  );
}

export function ItineraryEditor(props: React.ComponentProps<typeof Editor>) {
  return <ReadOnlyGuard><Editor {...props} /></ReadOnlyGuard>;
}
