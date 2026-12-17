import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { eq, inArray, like, or } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const jar = new Map<string, string>();
const written: { name: string; value: string; options: Record<string, unknown> }[] = [];
let requestHeaders: Record<string, string> = {};
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (n: string) => requestHeaders[n] ?? null }),
  cookies: async () => ({
    get: (n: string) => (jar.has(n) ? { value: jar.get(n)! } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => { written.push({ name, value, options }); if (value) jar.set(name, value); else jar.delete(name); },
  }),
}));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), revalidateTag: vi.fn() }));

import { db } from "@/db/client";
import { adminRoles, adminSessions, adminUsers, auditLogs, rateLimits } from "@/db/schema";
import { safeNextPath } from "@/lib/auth-shared";
import { clientIp } from "@/lib/client-ip";
import { proxy } from "@/proxy";
import { adminAction, getAdminActor } from "@/server/admin/guard";
import { SetupError, createFirstSuperAdmin } from "@/server/auth/first-super-admin";
import { LOGIN_LIMITS, login } from "@/server/auth/login";
import { hashPassword, passwordProblem, verifyPassword } from "@/server/auth/password";
import { readSession, revokeSession } from "@/server/auth/session";
import { loginAction } from "@/app/(auth)/admin/login/actions";
import { POST as logout } from "@/app/admin/logout/route";

const PW = "correct-horse-battery";
const DOMAIN = "@auth-test.example";
const email = (n: string) => `${n}${DOMAIN}`;
const users: Record<string, string> = {};

async function cleanup() {
  const rows = await db.select({ id: adminUsers.id }).from(adminUsers).where(like(adminUsers.email, `%${DOMAIN}`));
  const ids = rows.map((r) => r.id);
  if (ids.length) {
    await db.delete(auditLogs).where(or(inArray(auditLogs.actorId, ids), inArray(auditLogs.entityId, ids)));
    await db.delete(adminUsers).where(inArray(adminUsers.id, ids));
  }
  await db.delete(rateLimits).where(like(rateLimits.key, "login-%"));
}

beforeAll(async () => {
  await cleanup();
  const roles = await db.select().from(adminRoles);
  const passwordHash = await hashPassword(PW);
  for (const [name, role, isActive] of [["manager", "manager", true], ["staff", "booking_staff", true], ["gone", "manager", false]] as const) {
    const [u] = await db.insert(adminUsers).values({ email: email(name), fullName: `Test ${name}`, passwordHash, isActive, roleId: roles.find((r) => r.key === role)!.id }).returning();
    users[name] = u.id;
  }
});
afterAll(cleanup);
beforeEach(async () => {
  jar.clear(); written.length = 0; requestHeaders = {};
  await db.delete(rateLimits).where(like(rateLimits.key, "login-%"));
});

const signIn = (name: string, password = PW, ip = "203.0.113.1") => login({ email: email(name), password, ip, userAgent: "test" });
const sessionOf = async (userId: string) => (await db.select().from(adminSessions).where(eq(adminSessions.userId, userId)));

describe("passwords and helpers", () => {
  it("uses argon2id and rejects weak passwords", async () => {
    const h = await hashPassword(PW);
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(h, PW)).toBe(true);
    expect(await verifyPassword(h, `${PW}x`)).toBe(false);
    expect(await verifyPassword("not-a-hash", PW)).toBe(false);
    for (const bad of ["short", "a".repeat(20), "x".repeat(129)]) expect(passwordProblem(bad)).not.toBeNull();
    expect(passwordProblem(PW)).toBeNull();
  });
  it("only ever redirects inside /admin", () => {
    for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test", "/admin/../secret", "/adminx", "/admin/login", "admin", "/\tadmin", undefined, ["/admin"]]) expect(safeNextPath(bad)).toBe("/admin");
    expect(safeNextPath("/admin/tours?status=draft")).toBe("/admin/tours?status=draft");
  });
  it("ignores an IP header that is not an address", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "not-an-ip" }))).toBeNull();
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }))).toBe("203.0.113.9");
  });
});

describe("login", () => {
  it("creates a session, storing only a hash of the token", async () => {
    const token = await login({ email: `  MANAGER${DOMAIN.toUpperCase()} `, password: PW, ip: "203.0.113.1", userAgent: "test" });
    const [row] = await sessionOf(users.manager);
    expect(row.tokenHash).not.toContain(token);
    expect(await readSession(token)).toMatchObject({ userId: users.manager, roleKey: "manager" });
  });
  it("gives the same answer for a wrong password, an unknown email and a deactivated account", async () => {
    const messages = [];
    for (const attempt of [() => signIn("manager", "wrong-wrong-wrong"), () => signIn("nobody"), () => signIn("gone")]) messages.push(await attempt().then(() => "signed in", (e) => e.message));
    expect(new Set(messages)).toEqual(new Set(["The email or password is not correct."]));
    expect(await sessionOf(users.gone)).toHaveLength(0);
  });
  it("blocks guessing one account from one address, even with the right password afterwards", async () => {
    for (let i = 0; i < LOGIN_LIMITS.pair; i++) await expect(signIn("staff", "wrong-wrong-wrong")).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await expect(signIn("staff")).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await expect(signIn("staff", PW, "203.0.113.2")).resolves.toBeTruthy(); // the real owner elsewhere is not locked out
  });
  it("limits one account across many addresses", async () => {
    const results = await Promise.allSettled(Array.from({ length: LOGIN_LIMITS.account + 3 }, (_, i) => signIn("nobody", PW, `198.51.100.${i}`)));
    expect(results.filter((r) => r.status === "rejected" && r.reason.code === "RATE_LIMITED")).toHaveLength(3);
  });
  it("limits one address across many accounts", async () => {
    for (let i = 0; i < LOGIN_LIMITS.ip; i++) await signIn(`nobody${i}`).catch(() => {});
    await expect(signIn("manager")).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });
  it("forgets earlier mistakes after a successful sign-in", async () => {
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < LOGIN_LIMITS.pair - 1; i++) await signIn("manager", "wrong-wrong-wrong").catch(() => {});
      await expect(signIn("manager")).resolves.toBeTruthy();
    }
  });
});

describe("sessions", () => {
  it("end on logout, expiry, long idleness and deactivation", async () => {
    const set = async (values: Partial<typeof adminSessions.$inferInsert>) => db.update(adminSessions).set(values).where(eq(adminSessions.userId, users.staff));
    const fresh = async () => { await db.delete(adminSessions).where(eq(adminSessions.userId, users.staff)); return signIn("staff"); };
    let t = await fresh(); await revokeSession(t); expect(await readSession(t)).toBeNull();
    t = await fresh(); await set({ expiresAt: new Date(Date.now() - 1000) }); expect(await readSession(t)).toBeNull();
    t = await fresh(); await set({ lastSeenAt: new Date(Date.now() - 9 * 3600_000) }); expect(await readSession(t)).toBeNull();
    t = await fresh();
    await db.update(adminUsers).set({ isActive: false }).where(eq(adminUsers.id, users.staff));
    expect(await readSession(t)).toBeNull();
    await db.update(adminUsers).set({ isActive: true }).where(eq(adminUsers.id, users.staff));
    expect(await readSession(t)).not.toBeNull();
  });
  it("give the actor the user's own id and role permissions", async () => {
    jar.set("mt_admin", await signIn("staff"));
    const actor = await getAdminActor();
    expect(actor.id).toBe(users.staff);
    expect(actor.permissions).toContain("bookings:update");
    expect(actor.permissions).not.toContain("*");
    expect(actor.permissions).not.toContain("tours:write");
  });
  it("never run an action for a missing or forged cookie", async () => {
    const fn = vi.fn(async () => 1);
    for (const value of [undefined, "forged", "A".repeat(43)]) {
      if (value) jar.set("mt_admin", value);
      expect(await adminAction(fn)).toMatchObject({ ok: false, code: "UNAUTHENTICATED" });
    }
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("login and logout actions", () => {
  const form = (values: Record<string, string>) => { const fd = new FormData(); for (const [k, v] of Object.entries(values)) fd.set(k, v); return fd; };
  it("set an HTTP-only cookie, redirect safely, and revoke on logout", async () => {
    await expect(loginAction(null, form({ email: email("manager"), password: PW, next: "https://evil.test" }))).rejects.toThrow("REDIRECT /admin");
    expect(written[0]).toMatchObject({ name: "mt_admin", options: { httpOnly: true, sameSite: "lax", path: "/" } });
    const token = written[0].value;
    const post = (origin: string) => logout(new Request("http://localhost/admin/logout", { method: "POST", headers: { host: "localhost", origin, cookie: `mt_admin=${token}` } }));
    expect((await post("https://evil.test")).status).toBe(403);
    expect(await readSession(token)).not.toBeNull(); // another site cannot sign staff out
    const res = await post("http://localhost");
    expect([res.status, res.headers.get("location")]).toEqual([303, "/admin/login"]);
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(await readSession(token)).toBeNull(); // a copied cookie is useless after logout
  });
  it("return the error and the email, never the password, and set no cookie", async () => {
    const state = await loginAction(null, form({ email: email("manager"), password: "wrong-wrong-wrong" }));
    expect(state).toEqual({ error: "The email or password is not correct.", email: email("manager") });
    expect(written).toHaveLength(0);
  });
});

describe("proxy", () => {
  const call = (url: string, init: { method?: string; token?: string } = {}) =>
    proxy(new NextRequest(`http://localhost${url}`, { method: init.method ?? "GET", headers: init.token ? { cookie: `mt_admin=${init.token}` } : {} }));
  it("sends signed-out visitors to the login page and remembers where they were going", async () => {
    const res = await call("/admin/tours?status=draft");
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).searchParams.get("next")).toBe("/admin/tours?status=draft");
    expect((await call("/admin", { method: "POST" })).status).toBe(401);
    expect((await call("/admin/login")).status).toBe(200);
  });
  it("lets a signed-in user through, uncached", async () => {
    const res = await call("/admin/tours", { token: await signIn("manager") });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
  it("no longer accepts the old shared password", async () => {
    const res = await proxy(new NextRequest("http://localhost/admin", { headers: { authorization: `Basic ${Buffer.from("admin:a-long-temporary-pass").toString("base64")}` } }));
    expect(res.status).toBe(307);
  });
});

describe("every admin entry point is protected", () => {
  const root = path.resolve(import.meta.dirname, "../src/app/admin");
  const files = readdirSync(root, { recursive: true, encoding: "utf8" });
  it("every page and route asks who is calling", () => {
    const entries = files.filter((f) => /(^|\/)(page\.tsx|route\.ts)$/.test(f) && !f.startsWith("logout"));
    expect(entries.length).toBeGreaterThan(20);
    for (const f of entries) expect(readFileSync(path.join(root, f), "utf8"), f).toContain("await getAdminActor()");
  });
  it("every server action refuses a signed-out caller", async () => {
    const actionFiles = files.filter((f) => f.endsWith("actions.ts") && !f.includes("logout"));
    let checked = 0;
    for (const f of actionFiles) {
      const mod = await import(/* @vite-ignore */ path.join(root, f));
      for (const [name, action] of Object.entries(mod)) {
        if (typeof action !== "function") continue;
        const res = await (action as (...a: unknown[]) => Promise<unknown>)("x", new FormData(), new FormData());
        expect(res, `${f}:${name}`).toMatchObject({ ok: false, code: "UNAUTHENTICATED" });
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(30);
  });
});

describe("first Super Admin", () => {
  it("is created once, even when two setups run together", async () => {
    const [role] = await db.select().from(adminRoles).where(eq(adminRoles.key, "super_admin"));
    const existing = await db.select().from(adminUsers).where(eq(adminUsers.roleId, role.id));
    expect(existing, "the test database must start without a Super Admin").toHaveLength(0);
    await expect(createFirstSuperAdmin(db, { email: email("boss"), fullName: "Boss", password: "short" })).rejects.toThrow(SetupError);
    await expect(createFirstSuperAdmin(db, { email: "nope", fullName: "Boss", password: PW })).rejects.toThrow(SetupError);
    const results = await Promise.allSettled(["boss", "boss2"].map((n) => createFirstSuperAdmin(db, { email: email(n), fullName: "Boss", password: PW })));
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const created = (results.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ email: string }>).value;
    const token = await login({ email: created.email, password: PW, ip: null, userAgent: null });
    expect((await readSession(token))?.permissions).toEqual(["*"]);
  });
});
