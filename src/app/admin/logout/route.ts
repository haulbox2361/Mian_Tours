import { connection } from "next/server";
import { db } from "@/db/client";
import { LOGIN_PATH, sessionCookieName } from "@/lib/auth-shared";
import { clientIp } from "@/lib/client-ip";
import { writeAudit } from "@/server/audit";
import { readSession, revokeSession } from "@/server/auth/session";

/**
 * Signs out. A plain form post (not a server action) so the browser loads a fresh document: nothing from the
 * signed-in screens stays in memory, which matters on a shared office computer.
 */
export async function POST(request: Request) {
  await connection();
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const origin = request.headers.get("origin");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) return new Response("Forbidden.", { status: 403 });

  const name = sessionCookieName();
  const token = request.headers.get("cookie")?.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
  const user = await readSession(token);
  await revokeSession(token);
  if (user) await writeAudit(db, { id: user.userId, label: user.fullName, permissions: [], ip: clientIp(request.headers) }, { action: "logout", entityType: "admin_user", entityId: user.userId });
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return new Response(null, { status: 303, headers: {
    Location: LOGIN_PATH, "Cache-Control": "no-store",
    "Set-Cookie": `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`,
  } });
}
