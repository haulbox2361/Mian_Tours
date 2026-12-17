"use client";
import { useActionState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { redeemResetAction, type ResetState } from "./actions";

const subscribe = (cb: () => void) => { window.addEventListener("hashchange", cb); return () => window.removeEventListener("hashchange", cb); };

export function ResetForm() {
  const token = useSyncExternalStore(subscribe, () => window.location.hash.slice(1), () => null);
  const [state, action, pending] = useActionState<ResetState, FormData>(redeemResetAction, null);
  if (token === null) return <div className="h-52" aria-busy="true" />;
  if (!token) return <p role="alert" className="text-sm">This link is incomplete. Copy the whole link, or ask a Super Admin for a new one.</p>;
  return (
    <form action={action} className="space-y-4">
      {state && <p role="alert" className="rounded-md bg-surface-alt px-4 py-3 text-sm font-medium text-danger">{state.error}</p>}
      <input type="hidden" name="token" value={token} />
      <label className="block text-sm font-medium">New password
        <Input className="mt-1" type="password" name="password" autoComplete="new-password" required minLength={12} maxLength={128} />
      </label>
      <label className="block text-sm font-medium">Repeat the new password
        <Input className="mt-1" type="password" name="repeat" autoComplete="new-password" required maxLength={128} />
      </label>
      <p className="text-sm text-muted">At least 12 characters.</p>
      <Button type="submit" loading={pending} className="w-full">Set password</Button>
    </form>
  );
}
