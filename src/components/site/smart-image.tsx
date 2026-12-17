import { cn } from "@/lib/cn";

/**
 * Shows the admin-supplied image, or a calm branded placeholder when there is none.
 * (Plain <img>: image URLs come from admin/Supabase storage and optimisation is configured with storage in a later phase.)
 */
export function SmartImage({ src, alt, className, priority = false }: { src?: string | null; alt: string; className?: string; priority?: boolean }) {
  if (!src) {
    return (
      <div aria-hidden="true" className={cn("relative overflow-hidden bg-gradient-to-br from-brand-soft via-surface-alt to-accent-soft", className)}>
        <svg viewBox="0 0 400 240" preserveAspectRatio="xMidYMax slice" className="absolute inset-x-0 bottom-0 h-3/4 w-full text-brand/15" fill="currentColor">
          <path d="M0 240V170l70-70 55 62 70-98 80 108 45-48 80 76v40z" />
          <path d="M0 240v-46l90-52 70 52 70-34 80 50 90-40v70z" className="text-accent/15" fill="currentColor" />
        </svg>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- admin-supplied URL, dimensions unknown
    <img src={src} alt={alt} loading={priority ? "eager" : "lazy"} decoding="async" fetchPriority={priority ? "high" : "auto"} className={cn("object-cover", className)} />
  );
}
