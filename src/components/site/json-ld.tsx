import { jsonLdString } from "@/lib/seo";

/** Renders one or more JSON-LD blocks. Content is escaped so admin text can never break out of the script tag. */
export function JsonLd({ data }: { data: unknown | (unknown | null)[] }) {
  const items = (Array.isArray(data) ? data : [data]).filter(Boolean);
  return (
    <>
      {items.map((d, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(d) }} />
      ))}
    </>
  );
}
