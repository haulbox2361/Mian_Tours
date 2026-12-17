import type { Metadata } from "next";
import { absoluteUrl } from "./seo";

/** Page-level openGraph replaces the layout's, so every page builds its own complete object. */
export function openGraph(o: { siteName: string; title: string; description?: string | null; path: string; image?: string | null; type?: "website" | "article" }): NonNullable<Metadata["openGraph"]> {
  return {
    type: o.type ?? "website",
    siteName: o.siteName,
    locale: "en_PK",
    title: o.title,
    description: o.description ?? undefined,
    url: o.path,
    images: o.image ? [absoluteUrl(o.image)!] : undefined,
  };
}
