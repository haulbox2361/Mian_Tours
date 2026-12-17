"use client";

export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="text-neutral-600">We could not load this page. Please try again.</p>
      <button onClick={reset} className="rounded-full bg-emerald-900 px-6 py-2.5 text-white transition hover:bg-emerald-800">
        Try again
      </button>
    </main>
  );
}
