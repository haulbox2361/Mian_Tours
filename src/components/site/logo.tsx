import Link from "next/link";
import { cn } from "@/lib/cn";

/** The Mian Tours.pk emblem redrawn as vectors: gold ring, silver peaks, swoosh and plane. */
function Emblem({ className }: { className: string }) {
  return (
    <svg viewBox="200 225 630 390" fill="none" aria-hidden="true" className={className}>
      <path d="M290 525C270 480 265 420 290 365C330 285 412 244 505 244C650 244 745 370 728 500" stroke="#d69b3f" strokeWidth="15" strokeLinecap="round" />
      <path d="M292 524 397 415 425 444 512 340 598 444 624 388 716 500M397 415l-20 70M425 444l-47 73M490 420l42 50M624 388l-25 62M660 490l25 66" stroke="#e8eaee" strokeWidth="8" strokeLinejoin="round" />
      <path d="M300 508C170 560 250 602 385 590C560 572 690 470 745 366C672 462 550 545 400 564C285 578 215 555 300 508Z" fill="#e8eaee" />
      <path d="M290 540C350 570 540 525 665 440" stroke="#aab1bd" strokeWidth="5" />
      <path d="M811 313c-9-6-22 4-32 12l-37-6-7 6 29 16-17 17-13-2-5 5 17 8 7 18 5-5-2-13 17-16 14 30 7-7-5-37c9-9 26-20 22-26Z" fill="#d69b3f" />
    </svg>
  );
}

function Wordmark({ className }: { className: string }) {
  return (
    <span className={cn("font-extrabold uppercase leading-none tracking-tight text-foreground print:text-black", className)}>
      Mian <span className="text-brand">Tours<span className="lowercase">.pk</span></span>
    </span>
  );
}

/** Site logo. An image uploaded in Company Settings replaces the drawn one. `full` is the stacked version with the tagline. */
export function Logo({ name = "Mian Tours & Travels", logoUrl, href = "/", className, variant = "compact" }: {
  name?: string; logoUrl?: string | null; href?: string; className?: string; variant?: "compact" | "full";
}) {
  const full = variant === "full";
  return (
    <Link href={href} aria-label={`${name} home`} className={cn("inline-flex rounded-md", full ? "flex-col items-center gap-1" : "items-center gap-2", className)}>
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- admin-supplied URL, dimensions unknown
        <img src={logoUrl} alt={name} className="h-9 w-auto max-w-[11rem] object-contain" />
      ) : (
        <>
          <Emblem className={full ? "h-32 w-52" : "h-9 w-14 shrink-0"} />
          {full && (
            <svg width="30" height="20" viewBox="0 0 30 20" role="img" aria-label="Pakistan flag" className="self-end">
              <path fill="#01411c" d="M0 0h30v20H0z" /><path fill="#fff" d="M0 0h8v20H0z" />
              <circle cx="19" cy="10" r="6" fill="#fff" /><circle cx="21" cy="8.5" r="5" fill="#01411c" />
              <path fill="#fff" d="m23 4 .7 2 2 .1-1.6 1.200.6 2-1.7-1.200-1.700 1.200.6-2-1.600-1.200 2-.1z" />
            </svg>
          )}
          <Wordmark className={full ? "text-3xl" : "text-base sm:text-xl"} />
          {full && <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">Committed to Happiness</span>}
        </>
      )}
    </Link>
  );
}
