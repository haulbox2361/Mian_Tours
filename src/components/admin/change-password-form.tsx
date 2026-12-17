"use client";
import { useState, useTransition } from "react";
import { Button, Field, Input } from "@/components/ui";
import type { ActionResult } from "@/lib/errors";

const FIELDS = [["current", "Current password", "current-password"], ["next", "New password", "new-password"], ["repeat", "Repeat the new password", "new-password"]] as const;

export function ChangePasswordForm({ action }: { action: (fd: FormData) => Promise<ActionResult<{ message: string }>> }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult<{ message: string }> | null>(null);
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, fd = new FormData(form);
    setResult(null);
    start(async () => { const res = await action(fd); if (res.ok) form.reset(); setResult(res); });
  }
  const errors = result && !result.ok ? result.fieldErrors : undefined;
  return (
    <form onSubmit={submit} className="space-y-4">
      {FIELDS.map(([name, label, autoComplete]) => (
        <Field key={name} label={label} error={errors?.[name]?.[0]} hint={name === "next" ? "At least 12 characters." : undefined} required>
          <Input type="password" name={name} autoComplete={autoComplete} maxLength={128} required />
        </Field>
      ))}
      <Button type="submit" loading={pending}>Change password</Button>
      {result && <p role={result.ok ? "status" : "alert"} className={`text-sm ${result.ok ? "text-success" : "text-danger"}`}>{result.ok ? result.data.message : result.error}</p>}
    </form>
  );
}
