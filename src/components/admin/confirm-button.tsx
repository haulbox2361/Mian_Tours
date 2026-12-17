"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, type ButtonVariant } from "@/components/ui";
import type { ActionResult } from "@/lib/errors";
import { useCanWrite } from "./access";

type R = ActionResult<{ redirectTo?: string; message?: string } | undefined | unknown>;

/**
 * A button that runs a server action. With `confirm` it asks once inline (no browser dialog) before acting.
 * Shows the server's error message if the action is refused, and refreshes the page after success.
 */
export function ActionButton({ action, label, confirm, variant = "secondary", size = "sm", redirectTo }: {
  action: () => Promise<R>; label: string; confirm?: string; variant?: ButtonVariant; size?: "sm" | "md"; redirectTo?: string;
}) {
  const router = useRouter();
  const canWrite = useCanWrite();
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function run() {
    setError(null); setAsking(false);
    start(async () => {
      const res = await action();
      if (!res.ok) { setError(res.error); return; }
      const to = (res.data as { redirectTo?: string } | undefined)?.redirectTo ?? redirectTo;
      if (to) router.push(to); else router.refresh();
    });
  }
  if (!canWrite) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {asking ? (
        <>
          <span className="text-sm text-muted">{confirm}</span>
          <Button size="sm" variant="danger" onClick={run}>Yes, {label.toLowerCase()}</Button>
          <Button size="sm" variant="secondary" onClick={() => setAsking(false)}>Cancel</Button>
        </>
      ) : (
        <Button size={size} variant={variant} loading={pending} onClick={() => (confirm ? setAsking(true) : run())}>{label}</Button>
      )}
      {error && <span role="alert" className="text-sm text-danger">{error}</span>}
    </span>
  );
}
