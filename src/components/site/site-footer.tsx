import Link from "next/link";
import { Logo } from "./logo";
import type { SiteSettings } from "@/server/public/settings";

export function SiteFooter({ settings, legal, international = false }: { settings: SiteSettings; legal: { slug: string; label: string }[]; international?: boolean }) {
  const social = [
    ["Facebook", settings.facebookUrl], ["Instagram", settings.instagramUrl], ["TikTok", settings.tiktokUrl], ["YouTube", settings.youtubeUrl],
  ].filter((s): s is [string, string] => Boolean(s[1]));
  const contact = [
    settings.primaryPhone && { label: "Phone", value: settings.primaryPhone, href: `tel:${settings.primaryPhone.replace(/[^\d+]/g, "")}` },
    settings.secondaryPhone && { label: "Phone", value: settings.secondaryPhone, href: `tel:${settings.secondaryPhone.replace(/[^\d+]/g, "")}` },
    settings.businessEmail && { label: "Email", value: settings.businessEmail, href: `mailto:${settings.businessEmail}` },
  ].filter(Boolean) as { label: string; value: string; href: string }[];
  const address = [settings.officeAddress, settings.city, settings.country].filter(Boolean).join(", ");

  return (
    <footer className="border-t border-border bg-surface-warm">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:px-8 md:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-2">
          <Logo name={settings.companyName} logoUrl={settings.logoUrl} variant="full" />
          {(settings.footerText || settings.businessDescription) && <p className="mt-4 max-w-md text-sm text-muted">{settings.footerText || settings.businessDescription}</p>}
        </div>
        <nav aria-label="Footer">
          <h2 className="text-sm font-semibold">Explore</h2>
          <ul className="mt-4 space-y-2.5 text-sm text-muted">
            {[["Destinations", "/destinations"], ["Upcoming Tours", "/tours"], ["Tour Packages", "/packages"], ...(international ? [["International Tours", "/international"]] : []), ["Plan Your Trip", "/plan-your-trip"], ["About Us", "/about"], ["Contact Us", "/contact"]].map(([l, h]) => (
              <li key={h}><Link href={h} className="hover:text-foreground hover:underline">{l}</Link></li>
            ))}
          </ul>
        </nav>
        {(contact.length > 0 || address || settings.workingHours || social.length > 0) && (
          <div>
            <h2 className="text-sm font-semibold">Contact</h2>
            <ul className="mt-4 space-y-2.5 text-sm text-muted">
              {contact.map((c) => <li key={c.href}><a href={c.href} className="hover:text-foreground hover:underline">{c.value}</a></li>)}
              {address && <li>{address}</li>}
              {settings.workingHours && <li>{settings.workingHours}</li>}
              {settings.googleMapsUrl && <li><a href={settings.googleMapsUrl} target="_blank" rel="noopener noreferrer" className="hover:text-foreground hover:underline">View on map</a></li>}
            </ul>
            {social.length > 0 && (
              <ul className="mt-5 flex flex-wrap gap-x-4 gap-y-2 text-sm">
                {social.map(([name, url]) => <li key={name}><a href={url} target="_blank" rel="noopener noreferrer" className="text-muted hover:text-foreground hover:underline">{name}</a></li>)}
              </ul>
            )}
          </div>
        )}
      </div>
      <div className="border-t border-border">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-5 py-6 text-sm text-muted sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>© {new Date().getFullYear()} {settings.companyName}. All rights reserved.</p>
          {legal.length > 0 && (
            <ul className="flex flex-wrap gap-x-5 gap-y-2">
              {legal.map((l) => <li key={l.slug}><Link href={`/legal/${l.slug}`} className="hover:text-foreground hover:underline">{l.label}</Link></li>)}
            </ul>
          )}
        </div>
      </div>
    </footer>
  );
}
