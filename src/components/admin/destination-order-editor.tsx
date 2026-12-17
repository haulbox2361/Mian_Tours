"use client";
import { ReadOnlyGuard } from "./access";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Select } from "@/components/ui";
import type { ActionResult } from "@/lib/errors";

type Opt = { id: string; name: string };

/** Ordered destination list of a package. Every change saves the whole new list; the server checks it again. */
function Editor({ current, options, save }: { current: Opt[]; options: Opt[]; save: (ids: string[]) => Promise<ActionResult<unknown>> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState("");
  const free = options.filter((o) => !current.some((c) => c.id === o.id));

  function run(next: Opt[]) {
    setError(null);
    start(async () => {
      const res = await save(next.map((d) => d.id));
      if (res.ok) { setPick(""); router.refresh(); } else setError(res.error);
    });
  }
  const move = (i: number, by: -1 | 1) => { const n = [...current]; const t = i + by; if (t < 0 || t >= n.length) return; [n[i], n[t]] = [n[t], n[i]]; run(n); };

  return (
    <div className="space-y-4">
      {current.length === 0 ? <p className="text-sm text-muted">No destinations yet.</p> : (
        <ol className="divide-y divide-border rounded-md border border-border">
          {current.map((d, i) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 p-3 text-sm">
              <span className="w-6 tabular-nums text-muted">{i + 1}.</span><span className="min-w-0 flex-1 font-medium">{d.name}</span>
              <Button size="sm" variant="secondary" disabled={pending || i === 0} onClick={() => move(i, -1)} aria-label={`Move ${d.name} up`}>↑</Button>
              <Button size="sm" variant="secondary" disabled={pending || i === current.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${d.name} down`}>↓</Button>
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(current.filter((c) => c.id !== d.id))} aria-label={`Remove ${d.name}`}>Remove</Button>
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-56 text-sm font-medium">Add a destination
          <Select value={pick} onChange={(e) => setPick(e.target.value)} className="mt-1"><option value="">Choose…</option>{free.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>
        </label>
        <Button size="sm" disabled={!pick || pending} loading={pending} onClick={() => { const o = free.find((f) => f.id === pick); if (o) run([...current, o]); }}>Add</Button>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}

export function DestinationOrderEditor(props: React.ComponentProps<typeof Editor>) {
  return <ReadOnlyGuard><Editor {...props} /></ReadOnlyGuard>;
}
