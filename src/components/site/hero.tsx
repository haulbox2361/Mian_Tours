import { ButtonLink } from "@/components/ui";
import { SmartImage } from "./smart-image";

/** Homepage hero. Headline, text and image come from Company Settings; with no image a soft gradient is used. */
export function Hero({ headline, description, imageUrl }: { headline: string; description: string; imageUrl?: string | null }) {
  const hasImage = Boolean(imageUrl);
  return (
    <section className="relative isolate overflow-hidden">
      {hasImage ? (
        <>
          <SmartImage src={imageUrl} alt="" priority className="absolute inset-0 -z-10 size-full" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-b from-black/55 via-black/35 to-black/60" />
        </>
      ) : (
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-b from-brand-soft/70 via-background to-background">
          <svg viewBox="0 0 1440 400" preserveAspectRatio="xMidYMax slice" className="absolute inset-x-0 bottom-0 h-2/3 w-full text-brand/[0.07]" fill="currentColor">
            <path d="M0 400V250l160-120 130 90 170-170 180 190 130-100 150 130 140-110 190 150 190-90v280z" />
            <path d="M0 400V320l200-90 180 70 200-110 200 120 220-80 240 100v70z" className="text-accent/[0.08]" fill="currentColor" />
          </svg>
        </div>
      )}
      <div className="mx-auto flex min-h-[34rem] max-w-7xl flex-col justify-center px-5 py-24 sm:min-h-[40rem] sm:px-8">
        <h1 className={`max-w-4xl text-display font-semibold ${hasImage ? "text-white" : "text-foreground"}`}>{headline}</h1>
        <p className={`mt-6 max-w-2xl text-lead ${hasImage ? "text-white/90" : "text-muted"}`}>{description}</p>
        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <ButtonLink href="/plan-your-trip" size="lg">Plan Your Trip</ButtonLink>
          <ButtonLink href="/destinations" variant={hasImage ? "secondary" : "secondary"} size="lg">Explore Destinations</ButtonLink>
        </div>
      </div>
    </section>
  );
}
