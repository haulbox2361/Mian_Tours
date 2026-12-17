/** Small dependency-free charts. Heights come from the data; a text table fallback is always present for screen readers. */
export function barPercent(value: number, max: number): number {
  if (max <= 0 || value <= 0) return 0;
  return Math.max(4, Math.round((value / max) * 100));
}

export function MonthlyBars({ data, label }: { data: { month: string; inquiries: number; bookings: number }[]; label: string }) {
  const max = Math.max(0, ...data.flatMap((d) => [d.inquiries, d.bookings]));
  return (
    <figure aria-label={label}>
      <div className="flex h-40 items-end gap-3" aria-hidden="true">
        {data.map((d) => (
          <div key={d.month} className="flex h-full flex-1 flex-col justify-end">
            <div className="flex flex-1 items-end justify-center gap-1">
              <div className="w-1/2 max-w-6 rounded-t bg-brand" style={{ height: `${barPercent(d.inquiries, max)}%` }} title={`${d.inquiries} custom inquiries`} />
              <div className="w-1/2 max-w-6 rounded-t bg-accent" style={{ height: `${barPercent(d.bookings, max)}%` }} title={`${d.bookings} group bookings`} />
            </div>
            <div className="mt-1 text-center text-xs text-muted">{d.month.slice(5)}/{d.month.slice(2, 4)}</div>
          </div>
        ))}
      </div>
      <figcaption className="mt-3 flex gap-4 text-xs text-muted"><span><span className="mr-1 inline-block size-2 rounded-sm bg-brand" />Custom inquiries</span><span><span className="mr-1 inline-block size-2 rounded-sm bg-accent" />Group bookings</span></figcaption>
      <table className="sr-only"><caption>{label}</caption><thead><tr><th>Month</th><th>Custom inquiries</th><th>Group bookings</th></tr></thead>
        <tbody>{data.map((d) => <tr key={d.month}><td>{d.month}</td><td>{d.inquiries}</td><td>{d.bookings}</td></tr>)}</tbody></table>
    </figure>
  );
}

export function HorizontalBars({ items, label }: { items: { label: string; value: number }[]; label: string }) {
  const max = Math.max(0, ...items.map((i) => i.value));
  return (
    <ul aria-label={label} className="space-y-2">
      {items.map((i) => (
        <li key={i.label} className="text-sm">
          <div className="mb-1 flex justify-between gap-2"><span className="truncate">{i.label}</span><span className="tabular-nums text-muted">{i.value}</span></div>
          <div className="h-2 rounded bg-surface-alt"><div className="h-2 rounded bg-brand" style={{ width: `${barPercent(i.value, max)}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}
