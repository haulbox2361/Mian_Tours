import type { Metadata } from "next";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Set your password", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function ResetPasswordPage() {
  return (
    <main id="main" className="flex min-h-screen items-center justify-center bg-surface-warm px-4 py-10">
      <div className="w-full max-w-sm rounded-lg border border-border bg-surface p-6 shadow-sm">
        <h1 className="mb-6 text-xl font-semibold tracking-tight">Set your password</h1>
        <ResetForm />
      </div>
    </main>
  );
}
