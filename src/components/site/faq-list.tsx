/** Native <details> accordion: keyboard accessible and works without JavaScript. */
export function FaqList({ faqs }: { faqs: { id: string; question: string; answer: string }[] }) {
  return (
    <div className="divide-y divide-border rounded-lg border border-border bg-surface">
      {faqs.map((f) => (
        <details key={f.id} className="group px-5 py-1 sm:px-6">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-left text-base font-medium [&::-webkit-details-marker]:hidden">
            {f.question}
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-muted transition-transform duration-200 group-open:rotate-45"><path d="M12 5v14M5 12h14" /></svg>
          </summary>
          <p className="pb-5 pr-8 text-muted">{f.answer}</p>
        </details>
      ))}
    </div>
  );
}
