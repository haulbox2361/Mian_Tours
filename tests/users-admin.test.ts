import { eq, inArray, like, or } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import { db } from "@/db/client";
import { adminRoles, adminUsers, auditLogs, passwordResetTokens, rateLimits } from "@/db/schema";
import { ROLE_PERMISSIONS } from "@/lib/permissions";
import type { Actor } from "@/server/admin/actor";
import { createPasswordLink, createUser, listUsers, setUserActive, updateUser } from "@/server/admin/users-admin";
import { changeOwnPassword } from "@/server/auth/change-password";
import { LOGIN_LIMITS, login } from "@/server/auth/login";
import { hashPassword } from "@/server/auth/password";
import { REDEEM_LIMIT, redeemResetToken } from "@/server/auth/reset-tokens";
import { readSession } from "@/server/auth/session";

const DOMAIN = "@users-test.example";
const PW = "correct-horse-battery", NEW = "another-long-password";
const email = (n: string) => `${n}${DOMAIN}`;
let boss: Actor, boss2: Actor;
let roles: Record<string, string>;

async function cleanup() {
  const ids = (await db.select({ id: adminUsers.id }).from(adminUsers).where(like(adminUsers.email, `%${DOMAIN}`))).map((r) => r.id);
  if (ids.length) {
    await db.delete(auditLogs).where(or(inArray(auditLogs.actorId, ids), inArray(auditLogs.entityId, ids)));
    await db.delete(adminUsers).where(inArray(adminUsers.id, ids));
  }
  await db.delete(rateLimits).where(or(like(rateLimits.key, "login-%"), like(rateLimits.key, "reset:%"), like(rateLimits.key, "password-change:%")));
}
async function superAdmin(name: string): Promise<Actor> {
  const [u] = await db.insert(adminUsers).values({ email: email(name), fullName: name, passwordHash: await hashPassword(PW), roleId: roles.super_admin }).returning();
  return { id: u.id, label: name, permissions: ["*"] };
}
beforeAll(async () => { roles = Object.fromEntries((await db.select().from(adminRoles)).map((r) => [r.key, r.id])); });
beforeEach(async () => { await cleanup(); boss = await superAdmin("boss"); boss2 = await superAdmin("boss2"); });
afterAll(cleanup);

const signIn = (name: string, password = PW, ip = "203.0.113.1") => login({ email: email(name), password, ip, userAgent: "test" });
const redeem = (token: string, password = NEW, ip = "203.0.113.1") => redeemResetToken({ token, password, ip });
/** A new account that has set its password through a link. */
async function staff(name: string, role = "booking_staff") {
  const { id } = await createUser(boss, { fullName: name, email: email(name), role });
  await redeem((await createPasswordLink(boss, id)).token, PW);
  return id;
}

describe("who may manage accounts", () => {
  it("refuses every role except Super Admin", async () => {
    for (const role of ["manager", "booking_staff"] as const) {
      const actor: Actor = { id: boss.id, label: role, permissions: ROLE_PERMISSIONS[role] };
      for (const call of [() => listUsers(actor), () => createUser(actor, { fullName: "X Y", email: email("x"), role: "super_admin" }), () => setUserActive(actor, boss2.id!, false), () => createPasswordLink(actor, boss2.id!)]) {
        await expect(call()).rejects.toMatchObject({ code: "FORBIDDEN" });
      }
    }
  });
  it("checks the caller's account again, not only the permissions it was handed", async () => {
    await setUserActive(boss, boss2.id!, false);
    await expect(setUserActive(boss2, boss.id!, false)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("cannot be used on yourself to demote, deactivate or issue a link", async () => {
    await expect(updateUser(boss, boss.id!, { fullName: "boss", email: email("boss"), role: "manager" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(setUserActive(boss, boss.id!, false)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(createPasswordLink(boss, boss.id!)).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("keeps one Super Admin when two deactivate each other at once", async () => {
    const results = await Promise.allSettled([setUserActive(boss, boss2.id!, false), setUserActive(boss2, boss.id!, false)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const rows = await db.select().from(adminUsers).where(inArray(adminUsers.id, [boss.id!, boss2.id!]));
    expect(rows.filter((r) => r.isActive)).toHaveLength(1);
  });
});

describe("accounts", () => {
  it("start with no usable password and reject bad or duplicate details", async () => {
    await createUser(boss, { fullName: "New Person", email: `  NEW${DOMAIN.toUpperCase()}`, role: "manager" });
    await expect(signIn("new")).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await expect(createUser(boss, { fullName: "Again", email: email("new"), role: "manager" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(createUser(boss, { fullName: "", email: "nope", role: "owner" })).rejects.toMatchObject({ fieldErrors: { fullName: expect.anything(), email: expect.anything(), role: expect.anything() } });
  });
  it("apply a role change to a session that is already open", async () => {
    const id = await staff("sam");
    const token = await signIn("sam");
    await updateUser(boss, id, { fullName: "sam", email: email("sam"), role: "manager" });
    expect((await readSession(token))?.permissions).toEqual(ROLE_PERMISSIONS.manager);
  });
  it("sign out on deactivation, and stay signed out after reactivation", async () => {
    const id = await staff("sam");
    const token = await signIn("sam");
    const link = await createPasswordLink(boss, id);
    await setUserActive(boss, id, false);
    expect(await readSession(token)).toBeNull();
    await expect(signIn("sam")).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await setUserActive(boss, id, true);
    expect(await readSession(token)).toBeNull();
    await expect(redeem(link.token)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(signIn("sam")).resolves.toBeTruthy();
  });
});

describe("password links", () => {
  it("store only a hash and work once, even when used twice at the same moment", async () => {
    const id = await staff("sam");
    const { token } = await createPasswordLink(boss, id);
    const stored = await db.select().from(passwordResetTokens).where(eq(passwordResetTokens.userId, id));
    expect(JSON.stringify(stored)).not.toContain(token);
    const results = await Promise.allSettled([redeem(token), redeem(token)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(signIn("sam", NEW)).resolves.toBeTruthy();
  });
  it("end old sessions and the old password", async () => {
    const id = await staff("sam");
    const session = await signIn("sam");
    await redeem((await createPasswordLink(boss, id)).token);
    expect(await readSession(session)).toBeNull();
    await expect(signIn("sam")).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });
  it("die when replaced, expired or sent to an address that was then corrected", async () => {
    const id = await staff("sam");
    const first = await createPasswordLink(boss, id);
    const second = await createPasswordLink(boss, id);
    await expect(redeem(first.token)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await updateUser(boss, id, { fullName: "sam", email: email("sam2"), role: "booking_staff" });
    await expect(redeem(second.token)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const third = await createPasswordLink(boss, id);
    await db.update(passwordResetTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(passwordResetTokens.userId, id));
    await expect(redeem(third.token)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("survive a rejected weak password", async () => {
    const id = await staff("sam");
    const { token } = await createPasswordLink(boss, id);
    await expect(redeem(token, "short")).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(redeem(token)).resolves.toBeUndefined();
  });
  it("lift a sign-in block for the person who receives one", async () => {
    const id = await staff("sam");
    for (let i = 0; i < LOGIN_LIMITS.pair; i++) await signIn("sam", "wrong-wrong-wrong").catch(() => {});
    await expect(signIn("sam")).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await redeem((await createPasswordLink(boss, id)).token);
    await expect(signIn("sam", NEW)).resolves.toBeTruthy();
  });
  it("limit guessing from one address", async () => {
    for (let i = 0; i < REDEEM_LIMIT; i++) await redeem("A".repeat(43)).catch(() => {});
    await expect(redeem("A".repeat(43))).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });
});

describe("changing your own password", () => {
  it("needs the current one, keeps this session and ends the others", async () => {
    const id = await staff("sam");
    const here = await signIn("sam"), elsewhere = await signIn("sam");
    const actor: Actor = { id, label: "sam", permissions: [] };
    const sessionId = (await readSession(here))!.sessionId;
    const change = (current: string, next: string, repeat = next) => changeOwnPassword(actor, sessionId, { current, next, repeat });
    await expect(change("wrong-wrong-wrong", NEW)).rejects.toMatchObject({ fieldErrors: { current: expect.anything() } });
    await expect(change(PW, "short")).rejects.toMatchObject({ fieldErrors: { next: expect.anything() } });
    await expect(change(PW, NEW, `${NEW}x`)).rejects.toMatchObject({ fieldErrors: { repeat: expect.anything() } });
    await change(PW, NEW);
    expect(await readSession(here)).not.toBeNull();
    expect(await readSession(elsewhere)).toBeNull();
  });
  it("is rate limited", async () => {
    const actor: Actor = { id: boss.id, label: "boss", permissions: ["*"] };
    const guess = () => changeOwnPassword(actor, "x", { current: "wrong-wrong-wrong", next: NEW, repeat: NEW });
    for (let i = 0; i < 5; i++) await guess().catch(() => {});
    await expect(guess()).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });
});
