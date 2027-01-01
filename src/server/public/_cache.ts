import { cacheLife } from "next/cache";

/** Keeps public data for about a minute, so most visits do not wait for the database. */
export function shortCache() {
  try {
    cacheLife({ stale: 60, revalidate: 60, expire: 3600 });
  } catch {
    // Outside Next.js (tests, scripts) there is no cache to configure.
  }
}
