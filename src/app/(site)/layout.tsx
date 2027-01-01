import { connection } from "next/server";
import { Suspense } from "react";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { Skeleton } from "@/components/ui";
import { getNavItems } from "@/lib/navigation";
import { listPublishedLegalPages } from "@/server/public/content";
import { getSiteSettings } from "@/server/public/settings";
import { showInternational } from "@/server/public/visibility";

async function Header() {
  const [settings, international] = await Promise.all([getSiteSettings(), showInternational()]);
  const { items, cta } = getNavItems({ showInternational: international });
  return <SiteHeader items={items} cta={cta} companyName={settings.companyName} logoUrl={settings.logoUrl} />;
}

async function Footer() {
  await connection(); // the footer shows the current year
  const [settings, legal, international] = await Promise.all([getSiteSettings(), listPublishedLegalPages(), showInternational()]);
  return <SiteFooter settings={settings} legal={legal} international={international} />;
}

function PageFallback() {
  return (
    <div className="mx-auto max-w-7xl space-y-6 px-5 py-16 sm:px-8" aria-busy="true">
      <Skeleton className="h-10 w-2/3 max-w-xl" />
      <Skeleton className="h-5 w-1/2 max-w-md" />
      <div className="grid gap-6 pt-6 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-64" />)}</div>
    </div>
  );
}

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <a href="#main" className="sr-only z-50 rounded-full bg-brand px-4 py-2 text-on-brand focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <Suspense fallback={<div className="h-16 border-b border-border" />}><Header /></Suspense>
      <main id="main"><Suspense fallback={<PageFallback />}>{children}</Suspense></main>
      <Suspense fallback={null}><Footer /></Suspense>
    </>
  );
}
