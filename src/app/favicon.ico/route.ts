import { connection } from "next/server";
import { getSiteSettings } from "@/server/public/settings";

/** The browser tab icon: the one set in Company Settings, otherwise the built-in file. */
export async function GET(request: Request) {
  await connection();
  let target = "/default-favicon.ico";
  try { target = (await getSiteSettings()).faviconUrl || target; } catch { /* database down: keep the default */ }
  if (target === "/favicon.ico") target = "/default-favicon.ico"; // never redirect to itself
  return new Response(null, { status: 307, headers: { Location: new URL(target, request.url).toString(), "Cache-Control": "public, max-age=300" } });
}
