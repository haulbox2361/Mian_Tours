import Link from "next/link";
import { Button, Field, Input, Select } from "@/components/ui";
import { DURATION_BANDS } from "@/lib/tour-filters";
import { titleCase } from "@/lib/format";

type Options = {
  destinations: { slug: string; name: string }[];
  cities: { id: string; name: string }[];
  tourTypes: string[];
};

/**
 * Plain GET form: filters live in the URL (shareable, back-button friendly, works without JavaScript).
 * Menus only offer values that currently exist on listed tours.
 */
export function TourFilters({ options, values, currency }: { options: Options; values: Record<string, string>; currency: string }) {
  return (
    <form method="get" action="/tours" aria-label="Filter tours" className="rounded-lg border border-border bg-surface-warm p-5 sm:p-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Destination">
          <Select name="destination" defaultValue={values.destination ?? ""}>
            <option value="">All destinations</option>
            {options.destinations.map((d) => <option key={d.slug} value={d.slug}>{d.name}</option>)}
          </Select>
        </Field>
        <Field label="Departure city">
          <Select name="city" defaultValue={values.city ?? ""}>
            <option value="">Any city</option>
            {options.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Departing from"><Input type="date" name="from" defaultValue={values.from ?? ""} /></Field>
        <Field label="Departing until"><Input type="date" name="to" defaultValue={values.to ?? ""} /></Field>
        <Field label={`Budget per person (${currency})`} hint="Maximum price">
          <Input type="number" name="maxPrice" inputMode="decimal" min="1" step="1" placeholder="No limit" defaultValue={values.maxPrice ?? ""} />
        </Field>
        <Field label="Duration">
          <Select name="duration" defaultValue={values.duration ?? ""}>
            <option value="">Any length</option>
            {DURATION_BANDS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </Select>
        </Field>
        <Field label="Tour type">
          <Select name="type" defaultValue={values.type ?? ""}>
            <option value="">All types</option>
            {options.tourTypes.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}
          </Select>
        </Field>
        <div className="flex items-end gap-3">
          <Button type="submit" className="flex-1">Apply filters</Button>
          <Link href="/tours" className="inline-flex h-11 items-center px-3 text-sm text-muted hover:text-foreground hover:underline">Reset</Link>
        </div>
      </div>
    </form>
  );
}
