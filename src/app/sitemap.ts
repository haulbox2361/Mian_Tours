import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/seo";
import { getSitemapEntries } from "@/server/public/sitemap-data";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const e = await getSitemapEntries();
  const url = (p: string) => absoluteUrl(p)!;
  return [
    ...["/", "/destinations", "/tours", "/packages", "/plan-your-trip", "/about", "/contact", ...(e.international ? ["/international"] : [])].map((p) => ({ url: url(p), changeFrequency: "weekly" as const, priority: p === "/" ? 1 : 0.8 })),
    ...e.destinations.map((d) => ({ url: url(`/destinations/${d.slug}`), lastModified: d.updatedAt, changeFrequency: "monthly" as const, priority: 0.7 })),
    ...e.tours.map((t) => ({ url: url(`/tours/${t.slug}`), changeFrequency: "weekly" as const, priority: 0.8 })),
    ...e.packages.map((p) => ({ url: url(`/packages/${p.slug}`), lastModified: p.updatedAt, changeFrequency: "monthly" as const, priority: 0.7 })),
    ...e.legal.map((l) => ({ url: url(`/legal/${l}`), changeFrequency: "yearly" as const, priority: 0.2 })),
  ];
}
