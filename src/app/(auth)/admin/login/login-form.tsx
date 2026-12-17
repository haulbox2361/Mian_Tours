"use client";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { loginAction, type LoginState } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, null);
  return (
    <form action={action} className="space-y-4">
      {state && <p role="alert" className="rounded-md bg-surface-alt px-4 py-3 text-sm font-medium text-danger">{state.error}</p>}
      <input type="hidden" name="next" value={next} />
      <label className="block text-sm font-medium">Email
        <Input className="mt-1" type="email" name="email" autoComplete="username" required maxLength={254} defaultValue={state?.email ?? ""} />
      </label>
      <label className="block text-sm font-medium">Password
        <Input className="mt-1" type="password" name="password" autoComplete="current-password" required maxLength={128} />
      </label>
      <Button type="submit" loading={pending} className="w-full">Sign in</Button>
    </form>
  );
}
