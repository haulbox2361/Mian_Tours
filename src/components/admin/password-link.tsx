"use client";
import { useState, useTransition } from "react";
import { Button, Input } from "@/components/ui";
import type { ActionResult } from "@/lib/errors";

/** Creates a one-time password link and shows it once, for the Super Admin to send by WhatsApp or in person. */
export function PasswordLink({ action, hours }: { action: () => Promise<ActionResult<{ path: string; expiresAt: string }>>; hours: number }) {
  const [pending, start] = useTransition();
  const [link, setLink] = useState("");
  const [status, setStatus] = useState<{ error?: boolean; text: string } | null>(null);
  function create() {
    setStatus(null);
    start(async () => {
      const res = await action();
      if (res.ok) setLink(window.location.origin + res.data.path);
      else { setLink(""); setStatus({ error: true, text: res.error }); }
    });
  }
  async function copy() {
    try { await navigator.clipboard.writeText(link); setStatus({ text: "Copied." }); }
    catch { setStatus({ error: true, text: "Could not copy. Select the link and copy it." }); }
  }
  return (
    <div className="space-y-3">
      <Button size="sm" loading={pending} onClick={create}>{link ? "Create another link" : "Create password link"}</Button>
      {link && (
        <>
          <label className="block text-sm font-medium">Password link
            <Input className="mt-1" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" variant="secondary" onClick={copy}>Copy link</Button>
            <p className="text-sm text-muted">Works once, for {hours} hours. Send it only to this person. It will not be shown again.</p>
          </div>
        </>
      )}
      <p role={status?.error ? "alert" : "status"} className={`text-sm ${status?.error ? "text-danger" : "text-success"}`}>{status?.text}</p>
    </div>
  );
}
