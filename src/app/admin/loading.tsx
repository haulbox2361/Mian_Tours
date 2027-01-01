export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="mx-auto w-full max-w-6xl animate-pulse space-y-6 p-6">
      <div className="h-48 rounded-lg bg-surface-alt" />
      <div className="grid gap-6 sm:grid-cols-3">
        {[1, 2, 3].map((i) => <div key={i} className="h-40 rounded-lg bg-surface-alt" />)}
      </div>
    </div>
  );
}
