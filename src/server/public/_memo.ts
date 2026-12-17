import * as React from "react";

/** Per-request memoisation when running under React Server Components; a plain pass-through elsewhere (tests, scripts). */
export const memo: <A extends unknown[], R>(fn: (...args: A) => Promise<R>) => (...args: A) => Promise<R> =
  (React as unknown as { cache?: <F>(f: F) => F }).cache ?? ((fn) => fn);
