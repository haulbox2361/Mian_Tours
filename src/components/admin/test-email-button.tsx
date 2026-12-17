"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import type { ActionResult } from "@/lib/errors";
import { useCanWrite } from "./access";

type Msg = ActionResult<{ message?: string } | undefined>;

/** Runs a server action and shows its outcome in words (ActionButton only shows errors). */
export function MessageActionButton({ action, label, variant = "secondary" }: { action: () => Promise<Msg>; label: string; variant?: "primary" | "secondary" }) {
  const router = useRouter();
  const canWrite = useCanWrite();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  if (!canWrite) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-3">
      <Button size="sm" variant={variant} loading={pending} onClick={() => { setResult(null); start(async () => {
        const res = await action();
        setResult(res.ok ? { ok: true, text: res.data?.message ?? "Done." } : { ok: false, text: res.error });
        router.refresh();
      }); }}>{label}</Button>
      {result && <span role={result.ok ? "status" : "alert"} className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>{result.text}</span>}
    </span>
  );
}
