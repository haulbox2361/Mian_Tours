import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminNav } from "@/components/admin/admin-nav";
import { Button, Skeleton } from "@/components/ui";
import { AccessProvider } from "@/components/admin/access";
import { getCurrentUser } from "@/server/admin/guard";

export const metadata: Metadata = { title: { default: "Admin", template: "%s | Admin" }, robots: { index: false, follow: false } };

async function Access({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  return <AccessProvider permissions={user?.permissions ?? []}>{children}</AccessProvider>;
}

async function Menu() {
  const user = await getCurrentUser();
  return <AdminNav permissions={user?.permissions ?? []} />;
}

async function AccountBox() {
  const user = await getCurrentUser();
  if (!user) return null;
  return (
    <div className="mt-4 flex items-center justify-between gap-3 border-t border-border px-3 pt-4 lg:block">
      <p className="min-w-0 truncate text-sm font-medium">{user.fullName}<span className="block truncate text-xs font-normal text-muted">{user.email}</span></p>
      <form action="/admin/logout" method="post" className="lg:mt-3"><Button type="submit" variant="secondary" size="sm">Sign out</Button></form>
    </div>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-surface-warm">
      <div className="mx-auto grid max-w-[90rem] grid-cols-[minmax(0,1fr)] gap-6 px-4 py-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:px-8 print:block print:p-0">
        <aside className="min-w-0 print:hidden lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto">
          <p className="mb-3 px-3 text-sm font-semibold tracking-tight">Mian Tours <span className="text-muted">Admin</span></p>
          <Suspense fallback={<div className="h-10 lg:h-96" aria-hidden="true" />}><Menu /></Suspense>
          <Link href="/" className="mt-4 hidden px-3 text-sm text-muted hover:text-foreground lg:block">← View website</Link>
          <Suspense fallback={null}><AccountBox /></Suspense>
        </aside>
        <main id="main" className="min-w-0">
          <Suspense fallback={<div className="space-y-4" aria-busy="true"><Skeleton className="h-9 w-64" /><Skeleton className="h-64" /></div>}><Access>{children}</Access></Suspense>
        </main>
      </div>
    </div>
  );
}
