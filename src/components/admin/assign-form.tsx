"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Select } from "@/components/ui";
import type { ActionResult } from "@/lib/errors";

export function AssignForm({ current, people, action }: { current: string | null; people: { id: string; fullName: string }[]; action: (userId: string) => Promise<ActionResult<unknown>> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [value, setValue] = useState(current ?? "");
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null);
  function save() {
    setStatus(null);
    start(async () => {
      const res = await action(value);
      setStatus(res.ok ? { error: false, text: "Saved." } : { error: true, text: res.error });
      if (res.ok) router.refresh();
    });
  }
  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium">Assigned to
        <Select name="assignee" className="mt-1" value={value} onChange={(e) => setValue(e.target.value)}>
          <option value="">Nobody</option>
          {/* A deactivated person keeps their old work until someone reassigns it. */}
          {current && !people.some((p) => p.id === current) && <option value={current}>Deactivated account</option>}
          {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
        </Select>
      </label>
      <div className="flex items-center gap-3">
        <Button size="sm" variant="secondary" loading={pending} onClick={save}>Save</Button>
        <p role={status?.error ? "alert" : "status"} className={`text-sm ${status?.error ? "text-danger" : "text-success"}`}>{status?.text}</p>
      </div>
    </div>
  );
}
