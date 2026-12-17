import { cn } from "@/lib/cn";
import { seatsLabel } from "@/lib/format";

/** Seat availability: text for everyone, plus a progress bar (announced as "seats booked"). */
export function SeatMeter({ remaining, total, className, showBar = true }: { remaining: number; total: number; className?: string; showBar?: boolean }) {
  const booked = Math.max(0, total - remaining);
  const pct = total > 0 ? Math.min(100, Math.round((booked / total) * 100)) : 0;
  const tone = remaining === 0 ? "text-danger" : remaining <= 5 ? "text-warning" : "text-foreground";
  return (
    <div className={className}>
      <p className={cn("text-sm font-medium", tone)}>{seatsLabel(remaining, total)}</p>
      {showBar && (
        <div role="progressbar" aria-label="Seats booked" aria-valuemin={0} aria-valuemax={total} aria-valuenow={booked} aria-valuetext={`${booked} of ${total} seats booked`}
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-alt">
          <div className={cn("h-full rounded-full transition-all duration-500", remaining === 0 ? "bg-danger" : remaining <= 5 ? "bg-warning" : "bg-brand")} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}
