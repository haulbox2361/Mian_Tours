import Link from "next/link";
import { Card, CardBody, CardTitle, ButtonLink, StatusBadge } from "@/components/ui";
import { formatDateRange, formatMoney, plural } from "@/lib/format";
import { SeatMeter } from "./seat-meter";
import { SmartImage } from "./smart-image";

export function DestinationCard({ d }: { d: { slug: string; name: string; summary: string | null; coverImageUrl: string | null; bestSeason: string | null } }) {
  return (
    <Link href={`/destinations/${d.slug}`} className="group block rounded-lg focus-visible:outline-offset-4">
      <Card interactive className="h-full">
        <div className="overflow-hidden">
          <SmartImage src={d.coverImageUrl} alt={`${d.name} landscape`} className="aspect-[4/3] w-full transition duration-500 ease-[var(--ease-out)] group-hover:scale-[1.03]" />
        </div>
        <CardBody>
          <CardTitle>{d.name}</CardTitle>
          {d.summary && <p className="mt-1.5 line-clamp-2 text-sm text-muted">{d.summary}</p>}
          {d.bestSeason && <p className="mt-3 text-xs font-medium uppercase tracking-wide text-brand">Best time: <span className="normal-case tracking-normal text-muted">{d.bestSeason}</span></p>}
        </CardBody>
      </Card>
    </Link>
  );
}

export type TourCardData = {
  slug: string; title: string; destinationName: string; departureCity: string; departureDate: string; returnDate: string;
  durationDays: number; pricePerPersonMinor: number; currencyCode: string; status: string; coverImageUrl: string | null;
  transportationSummary: string | null; accommodationSummary: string | null;
  totalSeats: number; seatsRemaining: number; reservable: boolean;
};

export function TourCard({ t }: { t: TourCardData }) {
  return (
    <Card interactive className="flex h-full flex-col">
      <SmartImage src={t.coverImageUrl} alt={`${t.title}`} className="aspect-[16/10] w-full" />
      <CardBody className="flex flex-1 flex-col">
        <div className="mb-3 flex items-center justify-between gap-2">
          <StatusBadge kind="tour" status={t.status} />
          <span className="text-sm text-muted">{plural(t.durationDays, "day")}</span>
        </div>
        <CardTitle>{t.title}</CardTitle>
        <p className="mt-1 text-sm text-muted">{t.destinationName}</p>
        <dl className="mt-4 space-y-1.5 text-sm">
          <div className="flex justify-between gap-4"><dt className="text-muted">Departs</dt><dd className="text-right font-medium">{formatDateRange(t.departureDate, t.returnDate)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-muted">From</dt><dd className="text-right font-medium">{t.departureCity}</dd></div>
          {t.transportationSummary && <div className="flex justify-between gap-4"><dt className="text-muted">Transport</dt><dd className="text-right">{t.transportationSummary}</dd></div>}
          {t.accommodationSummary && <div className="flex justify-between gap-4"><dt className="text-muted">Stay</dt><dd className="text-right">{t.accommodationSummary}</dd></div>}
        </dl>
        <SeatMeter remaining={t.seatsRemaining} total={t.totalSeats} className="mt-4" />
        <div className="mt-auto pt-5">
          <p className="text-xs text-muted">Per person</p>
          <p className="text-xl font-semibold tracking-tight">{formatMoney(t.pricePerPersonMinor, t.currencyCode)}</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <ButtonLink href={`/tours/${t.slug}`} variant="secondary" size="sm" className="flex-1" aria-label={`View details for ${t.title}`}>View Details</ButtonLink>
            {t.reservable && <ButtonLink href={`/tours/${t.slug}#reserve`} size="sm" className="flex-1" aria-label={`Reserve your seat on ${t.title}`}>Reserve Your Seat</ButtonLink>}
          </div>
        </div>
      </CardBody>
    </Card>
  );
}

export function PackageCard({ p }: { p: { slug: string; title: string; summary: string | null; durationDays: number; durationNights: number; startingPriceMinor: number | null; currencyCode: string; coverImageUrl: string | null; destinations: { name: string }[] } }) {
  return (
    <Link href={`/packages/${p.slug}`} className="group block rounded-lg focus-visible:outline-offset-4">
      <Card interactive className="h-full">
        <div className="overflow-hidden">
          <SmartImage src={p.coverImageUrl} alt={p.title} className="aspect-[16/10] w-full transition duration-500 ease-[var(--ease-out)] group-hover:scale-[1.03]" />
        </div>
        <CardBody>
          <p className="text-xs font-medium uppercase tracking-wide text-brand">{plural(p.durationDays, "day")} / {plural(p.durationNights, "night")}</p>
          <CardTitle className="mt-2">{p.title}</CardTitle>
          {p.destinations.length > 0 && <p className="mt-1 text-sm text-muted">{p.destinations.map((d) => d.name).join(" → ")}</p>}
          {p.summary && <p className="mt-3 line-clamp-2 text-sm text-muted">{p.summary}</p>}
          <p className="mt-4 text-sm"><span className="text-muted">{p.startingPriceMinor != null ? "From " : ""}</span><span className="font-semibold">{p.startingPriceMinor != null ? formatMoney(p.startingPriceMinor, p.currencyCode) : "Price on request"}</span>{p.startingPriceMinor != null && <span className="text-muted"> per person</span>}</p>
        </CardBody>
      </Card>
    </Link>
  );
}
