import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { safeNextPath } from "@/lib/auth-shared";
import { getCurrentUser } from "@/server/admin/guard";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Admin sign in", robots: { index: false, follow: false } };

async function Content({ searchParams }: { searchParams: Promise<{ next?: string | string[]; changed?: string }> }) {
  const sp = await searchParams;
  const next = safeNextPath(sp.next);
  if (await getCurrentUser()) redirect(next);
  return (
    <>
      {sp.changed === "1" && <p role="status" className="mb-4 rounded-md bg-surface-alt px-4 py-3 text-sm text-success">Password set. Sign in with it now.</p>}
      <LoginForm next={next} />
    </>
  );
}

export default function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[]; changed?: string }> }) {
  return (
    <main id="main" className="flex min-h-screen items-center justify-center bg-surface-warm px-4 py-10">
      <div className="w-full max-w-sm rounded-lg border border-border bg-surface p-6 shadow-sm">
        <h1 className="text-xl font-semibold tracking-tight">Mian Tours <span className="text-muted">Admin</span></h1>
        <p className="mb-6 mt-1 text-sm text-muted">Sign in with your staff account.</p>
        <Suspense fallback={<div className="h-52" aria-busy="true" />}><Content searchParams={searchParams} /></Suspense>
      </div>
    </main>
  );
}
