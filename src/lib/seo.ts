/** SEO helpers: absolute URLs and JSON-LD structured data. Only fields that really exist are emitted. */

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

export function absoluteUrl(pathOrUrl: string | null | undefined): string | undefined {
  if (!pathOrUrl) return undefined;
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return `${siteUrl()}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
}

/** Serialise JSON-LD safely for embedding in a <script> tag (prevents `</script>` injection). */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/** Drop undefined, null, empty strings and empty arrays/objects so schema.org output has no blank fields. */
export function prune<T>(value: T): T {
  if (Array.isArray(value)) return value.map(prune).filter((v) => !isEmpty(v)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const p = prune(v);
      if (!isEmpty(p)) out[k] = p;
    }
    return out as T;
  }
  return value;
}
function isEmpty(v: unknown) {
  return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0) || (typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length === 0);
}

export type OrgInput = {
  name: string; description?: string | null; logoUrl?: string | null; phone?: string | null; email?: string | null;
  address?: string | null; city?: string | null; country?: string | null; social?: (string | null | undefined)[];
};

export function organizationSchema(o: OrgInput) {
  return prune({
    "@context": "https://schema.org",
    "@type": "TravelAgency",
    name: o.name,
    url: siteUrl(),
    description: o.description,
    logo: absoluteUrl(o.logoUrl),
    telephone: o.phone,
    email: o.email,
    address: o.address || o.city || o.country ? { "@type": "PostalAddress", streetAddress: o.address, addressLocality: o.city, addressCountry: o.country } : undefined,
    sameAs: (o.social ?? []).filter(Boolean),
  });
}

export function breadcrumbSchema(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: absoluteUrl(it.path) })),
  };
}

export function destinationSchema(d: { name: string; description?: string | null; path: string; imageUrl?: string | null; attractions?: string[] }) {
  return prune({
    "@context": "https://schema.org",
    "@type": "TouristDestination",
    name: d.name,
    description: d.description,
    url: absoluteUrl(d.path),
    image: absoluteUrl(d.imageUrl),
    touristType: undefined,
    includesAttraction: (d.attractions ?? []).map((a) => ({ "@type": "TouristAttraction", name: a })),
  });
}

export function tourSchema(t: {
  name: string; description?: string | null; path: string; imageUrl?: string | null;
  departureDate: string; returnDate: string; priceMinor: number; currency: string; bookable: boolean;
}) {
  return prune({
    "@context": "https://schema.org",
    "@type": "TouristTrip",
    name: t.name,
    description: t.description,
    url: absoluteUrl(t.path),
    image: absoluteUrl(t.imageUrl),
    offers: {
      "@type": "Offer",
      price: (t.priceMinor / 100).toFixed(2),
      priceCurrency: t.currency,
      availability: t.bookable ? "https://schema.org/InStock" : "https://schema.org/SoldOut",
      validFrom: undefined,
      url: absoluteUrl(t.path),
    },
    subEvent: { "@type": "Event", name: t.name, startDate: t.departureDate, endDate: t.returnDate },
  });
}

export function faqSchema(faqs: { question: string; answer: string }[]) {
  if (faqs.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })),
  };
}
