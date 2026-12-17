import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="text-neutral-600">The page you are looking for does not exist.</p>
      <Link href="/" className="rounded-full bg-emerald-900 px-6 py-2.5 text-white transition hover:bg-emerald-800">
        Back to home
      </Link>
    </main>
  );
}
