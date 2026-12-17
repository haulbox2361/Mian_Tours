import { eq, inArray, like, sql } from "drizzle-orm";
import { SMTPServer } from "smtp-server";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db, sql as pg } from "@/db/client";
import * as s from "@/db/schema";
import { ROLE_PERMISSIONS } from "@/lib/permissions";
import type { TripPlan } from "@/lib/planner";
import type { Actor } from "@/server/admin/actor";
import { changeInquiryStatus } from "@/server/admin/inquiries";
import { getNotificationsOverview, maskEmail, processQueueNow, retryNotification, sendTestEmail } from "@/server/admin/notifications-admin";
import { updateCompanySettings } from "@/server/admin/settings-admin";
import { createTour, setTourPublished } from "@/server/admin/tours";
import { GET as cronGet, POST as cronPost } from "@/app/api/notifications/process/route";
import { dispatchPendingEmails, MAX_ATTEMPTS, type EmailSender } from "@/server/notifications/dispatch";
import { queueNewRequestEmails } from "@/server/notifications/outbox";
import { submitTripInquiry } from "@/server/planner/trip";
import { createSeatReservation } from "@/server/reservations";

afterAll(async () => { await pg.end(); });

const tag = `nt${Date.now()}`;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
let counter = 0;
const phone = () => `0301${String(Date.now() % 1_000_000).padStart(6, "0")}${++counter}`;
const admin: Actor = { id: null, label: `${tag} admin`, permissions: ["*"] };
const manager: Actor = { id: null, label: `${tag} manager`, permissions: ROLE_PERMISSIONS.manager };

let destId = "", cityId = "", tourSlug = "", tourId = "", adminUserId = "";
let original: typeof s.companySettings.$inferSelect;
const SMTP_ENV = { EMAIL_PROVIDER: "smtp", SMTP_HOST: "127.0.0.1", SMTP_PORT: "2525", EMAIL_FROM_ADDRESS: "noreply@example.test", SMTP_USER: "mailer", SMTP_PASSWORD: "s3cret-pass" };
const useSmtpEnv = (over: Record<string, string> = {}) => { for (const [k, v] of Object.entries({ ...SMTP_ENV, ...over })) vi.stubEnv(k, v); };

async function settings(over: Partial<typeof s.companySettings.$inferInsert>) {
  await db.update(s.companySettings).set(over).where(eq(s.companySettings.id, 1));
}
const on = () => settings({ emailNotificationsEnabled: true, staffNotificationEmail: "alerts@example.test", businessEmail: "office@example.test", customerEmailConfirmations: true });

const plan = (): TripPlan => ({ departureCity: cityId, departureDate: day(40), returnDate: day(44), adults: 2, children: 1, stops: [{ destinationId: destId, nights: 4 }], stays: [], vehicle: null, services: [] });
const inquire = (over: Record<string, unknown> = {}) => submitTripInquiry({ plan: plan(), fullName: `${tag} Ayesha <b>Khan</b>`, phone: phone(), email: `cust${counter}@example.test`, specialRequirements: "Window seat", idempotencyKey: crypto.randomUUID(), ...over });
const reserve = (over: Record<string, unknown> = {}) => createSeatReservation({ tourSlug, fullName: `${tag} Group`, phone: phone(), adults: 1, children: 0, email: `grp${counter}@example.test`, idempotencyKey: crypto.randomUUID(), ...over });
const rowsFor = (reference: string) => db.select().from(s.notifications).where(sql`${s.notifications.payload}->>'reference' = ${reference}`);

beforeAll(async () => {
  [original] = await db.select().from(s.companySettings).where(eq(s.companySettings.id, 1));
  await db.update(s.featureFlags).set({ enabled: true }).where(eq(s.featureFlags.key, "show_sample_data"));
  destId = (await db.select().from(s.destinations).where(eq(s.destinations.slug, "murree")))[0].id;
  cityId = (await db.select().from(s.cities).where(eq(s.cities.slug, "lahore")))[0].id;
  const t = await createTour(admin, { slug: `${tag}-tour`, title: `${tag} Hunza`, destinationId: destId, departureCityId: cityId, departureDate: day(30), returnDate: day(33), pricePerPersonMinor: 5_000_000, totalSeats: 10 });
  await setTourPublished(admin, t.id, true);
  tourSlug = t.slug; tourId = t.id;
  const [role] = await db.select().from(s.adminRoles).where(eq(s.adminRoles.key, "super_admin"));
  [{ id: adminUserId }] = await db.insert(s.adminUsers).values({ email: `${tag}@example.test`, fullName: `${tag} Owner`, passwordHash: "x", roleId: role.id }).returning({ id: s.adminUsers.id });
});

afterEach(() => { vi.unstubAllEnvs(); });

afterAll(async () => {
  await db.execute(sql`drop trigger if exists ${sql.raw(`${tag}_boom`)} on notifications`);
  await db.execute(sql`drop function if exists ${sql.raw(`${tag}_boom`)}()`);
  const cust = await db.select({ id: s.customers.id }).from(s.customers).where(like(s.customers.fullName, `${tag}%`));
  const ids = cust.map((c) => c.id);
  await db.delete(s.notifications).where(sql`${s.notifications.payload}->>'customerName' like ${tag + "%"} or ${s.notifications.recipient} like ${tag + "%"} or ${s.notifications.recipient} like 'cust%@example.test' or ${s.notifications.recipient} like 'grp%@example.test' or ${s.notifications.recipient} in ('alerts@example.test','office@example.test')`);
  if (ids.length) {
    await db.delete(s.customTourInquiries).where(inArray(s.customTourInquiries.customerId, ids));
    await db.delete(s.scheduledTourBookings).where(inArray(s.scheduledTourBookings.customerId, ids));
    await db.delete(s.customers).where(inArray(s.customers.id, ids));
  }
  await db.delete(s.auditLogs).where(like(s.auditLogs.actorLabel, `${tag}%`));
  await db.delete(s.scheduledTours).where(eq(s.scheduledTours.id, tourId));
  await db.delete(s.adminUsers).where(eq(s.adminUsers.id, adminUserId));
  await db.update(s.companySettings).set({ emailNotificationsEnabled: original.emailNotificationsEnabled, staffNotificationEmail: original.staffNotificationEmail, customerEmailConfirmations: original.customerEmailConfirmations, businessEmail: original.businessEmail }).where(eq(s.companySettings.id, 1));
});

describe("queuing", () => {
  it("queues nothing while e-mail is switched off, and the request is still saved", async () => {
    await settings({ emailNotificationsEnabled: false });
    const r = await inquire();
    expect(r.reference).toMatch(/^MTT-C-/);
    expect(await rowsFor(r.reference)).toHaveLength(0);
    const g = await reserve();
    expect(await rowsFor(g.reference)).toHaveLength(0);
  });

  it("queues a staff alert and a customer receipt for a custom inquiry, with the status untouched", async () => {
    await on();
    const r = await inquire();
    const rows = await rowsFor(r.reference);
    expect(rows.map((x) => x.templateKey).sort()).toEqual(["customer_inquiry_received", "staff_new_inquiry"]);
    const staff = rows.find((x) => x.templateKey === "staff_new_inquiry")!;
    expect(staff.recipient).toBe("alerts@example.test");
    expect(staff.status).toBe("pending");
    expect(staff.relatedEntityType).toBe("custom_tour_inquiry");
    const p = staff.payload as { rows: { label: string; value: string }[] };
    expect(p.rows.map((x) => x.label)).toEqual(expect.arrayContaining(["Customer", "Phone", "Route", "Dates", "Travellers", "Requirements"]));
    const cust = rows.find((x) => x.templateKey === "customer_inquiry_received")!;
    expect((cust.payload as { rows: { label: string }[] }).rows.map((x) => x.label)).not.toContain("Phone");
    const [inq] = await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.reference, r.reference));
    expect(inq.status).toBe("new_inquiry"); // queuing or sending never confirms anything
  });

  it("queues for a group seat request too", async () => {
    await on();
    const g = await reserve({ specialRequirements: "Near window" });
    const rows = await rowsFor(g.reference);
    expect(rows.map((x) => x.templateKey).sort()).toEqual(["customer_booking_received", "staff_new_group_booking"]);
    expect(g.destinationName).toBeTruthy();
    expect(g.departureCity).toBe("Lahore");
    expect(g.adults).toBe(1);
  });

  it("falls back to the business e-mail, skips customers without e-mail, and respects the receipt switch", async () => {
    await on(); await settings({ staffNotificationEmail: null });
    const a = await inquire({ email: null });
    const rowsA = await rowsFor(a.reference);
    expect(rowsA.map((x) => [x.templateKey, x.recipient])).toEqual([["staff_new_inquiry", "office@example.test"]]);
    await settings({ customerEmailConfirmations: false });
    const b = await inquire();
    expect((await rowsFor(b.reference)).map((x) => x.templateKey)).toEqual(["staff_new_inquiry"]);
    await settings({ staffNotificationEmail: null, businessEmail: null, customerEmailConfirmations: true });
    const c = await inquire();
    expect((await rowsFor(c.reference)).map((x) => x.templateKey)).toEqual(["customer_inquiry_received"]);
  });

  it("a retried submission (same key) and a repeated event queue nothing twice", async () => {
    await on();
    const key = crypto.randomUUID(); const ph = phone();
    const a = await inquire({ idempotencyKey: key, phone: ph });
    const b = await inquire({ idempotencyKey: key, phone: ph });
    expect(b.reference).toBe(a.reference);
    expect(await rowsFor(a.reference)).toHaveLength(2);
    const [inq] = await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.reference, a.reference));
    const again = await queueNewRequestEmails(db, { kind: "custom_inquiry", id: inq.id, reference: a.reference, customer: { fullName: "x", phone: "1", whatsappNumber: null, email: null }, rows: [] });
    expect(again).toBe(0);
    expect(await rowsFor(a.reference)).toHaveLength(2);
  });

  it("an e-mail queuing failure never loses the customer's request", async () => {
    await on();
    const fn = `${tag}_boom`;
    await db.execute(sql`create function ${sql.raw(fn)}() returns trigger language plpgsql as $$ begin raise exception 'queue exploded'; end $$`);
    await db.execute(sql`create trigger ${sql.raw(fn)} before insert on notifications for each row execute function ${sql.raw(fn)}()`);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const r = await inquire();
      const g = await reserve();
      expect(await rowsFor(r.reference)).toHaveLength(0);
      expect((await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.reference, r.reference)))).toHaveLength(1);
      expect((await db.select().from(s.scheduledTourBookings).where(eq(s.scheduledTourBookings.reference, g.reference)))).toHaveLength(1);
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
      await db.execute(sql`drop trigger ${sql.raw(fn)} on notifications`);
      await db.execute(sql`drop function ${sql.raw(fn)}()`);
    }
  });

  it("opening WhatsApp or sending e-mail does not move an inquiry through its statuses", async () => {
    await on();
    const r = await inquire();
    const [inq] = await db.select().from(s.customTourInquiries).where(eq(s.customTourInquiries.reference, r.reference));
    await expect(changeInquiryStatus({ ...manager, permissions: ["bookings:update", "bookings:read"] }, inq.id, "confirmed")).rejects.toBeTruthy(); // cannot skip straight to confirmed
  });
});

describe("dispatching", () => {
  const sentTo: string[] = [];
  const okSender: EmailSender = async (_c, m) => { sentTo.push(m.to); };

  async function pendingFor(ref: string) { return (await rowsFor(ref)); }

  it("sends queued mail once, marks it sent, and skips with a reason when delivery is not configured", async () => {
    await on();
    const r = await inquire();
    const ids = (await pendingFor(r.reference)).map((x) => x.id);
    vi.stubEnv("EMAIL_PROVIDER", "none");
    const skipped = await dispatchPendingEmails({ ids });
    expect(skipped).toMatchObject({ claimed: 2, skipped: 2, sent: 0 });
    const rows = await pendingFor(r.reference);
    expect(rows.every((x) => x.status === "skipped" && /EMAIL_PROVIDER/.test(x.error ?? ""))).toBe(true);

    for (const id of ids) await db.update(s.notifications).set({ status: "pending", attempts: 0, nextAttemptAt: new Date() }).where(eq(s.notifications.id, id));
    useSmtpEnv();
    sentTo.length = 0;
    const res = await dispatchPendingEmails({ ids, sender: okSender });
    expect(res).toMatchObject({ claimed: 2, sent: 2, failed: 0 });
    expect(sentTo).toContain("alerts@example.test");
    expect(sentTo).toHaveLength(2);
    expect((await pendingFor(r.reference)).every((x) => x.status === "sent" && x.sentAt && x.attempts === 1)).toBe(true);
    expect((await dispatchPendingEmails({ ids, sender: okSender })).claimed).toBe(0); // nothing left to send
  });

  it("retries a failure with back-off, hides credentials, and gives up after the maximum attempts", async () => {
    await on();
    const r = await inquire({ email: null });
    const [row] = await pendingFor(r.reference);
    useSmtpEnv();
    const bad: EmailSender = async () => { throw new Error("535 auth failed for mailer using s3cret-pass"); };
    const first = await dispatchPendingEmails({ ids: [row.id], sender: bad });
    expect(first).toMatchObject({ claimed: 1, retrying: 1, failed: 0 });
    let [now] = await pendingFor(r.reference);
    expect(now.status).toBe("pending");
    expect(now.error).toContain("***");
    expect(now.error).not.toContain("s3cret-pass");
    expect(now.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 60_000);
    expect((await dispatchPendingEmails({ ids: [row.id], sender: bad })).claimed).toBe(0); // not due yet
    for (let i = 1; i < MAX_ATTEMPTS; i++) {
      await db.update(s.notifications).set({ nextAttemptAt: new Date() }).where(eq(s.notifications.id, row.id));
      await dispatchPendingEmails({ ids: [row.id], sender: bad });
    }
    [now] = await pendingFor(r.reference);
    expect(now).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS });
  });

  it("two workers at once send each message exactly once", async () => {
    await on();
    const refs = [(await inquire({ email: null })).reference, (await inquire({ email: null })).reference, (await inquire({ email: null })).reference];
    const ids = (await Promise.all(refs.map(pendingFor))).flat().map((x) => x.id);
    useSmtpEnv();
    const calls: string[] = [];
    const slow: EmailSender = async (_c, m) => { await new Promise((r) => setTimeout(r, 30)); calls.push(m.subject); };
    const results = await Promise.all([dispatchPendingEmails({ ids, sender: slow }), dispatchPendingEmails({ ids, sender: slow }), dispatchPendingEmails({ ids, sender: slow })]);
    expect(calls).toHaveLength(ids.length);
    expect(results.reduce((n, r) => n + r.sent, 0)).toBe(ids.length);
  });

  it("an unknown template or missing recipient is failed, not retried forever", async () => {
    useSmtpEnv();
    const [row] = await db.insert(s.notifications).values({ channel: "email", recipient: `${tag}@example.test`, templateKey: "nope", payload: { companyName: "x" } }).returning();
    expect(await dispatchPendingEmails({ ids: [row.id], sender: okSender })).toMatchObject({ failed: 1 });
  });

  it("delivers a real message over SMTP with login, correct headers and escaped content", async () => {
    await on();
    const received: string[] = [];
    const server = new SMTPServer({
      authOptional: false, allowInsecureAuth: true, disabledCommands: ["STARTTLS"],
      onAuth(auth, _sess, cb) { if (auth.username === "mailer" && auth.password === "s3cret-pass") cb(null, { user: "mailer" }); else cb(new Error("Invalid login")); },
      onData(stream, _sess, cb) { const chunks: Buffer[] = []; stream.on("data", (c) => chunks.push(c)); stream.on("end", () => { received.push(Buffer.concat(chunks).toString()); cb(); }); },
    });
    await new Promise<void>((res) => server.listen(0, "127.0.0.1", res));
    const port = String((server.server.address() as AddressInfo).port);
    try {
      const r = await inquire({ specialRequirements: "<script>alert(1)</script>" });
      const ids = (await pendingFor(r.reference)).map((x) => x.id);
      useSmtpEnv({ SMTP_PORT: port, EMAIL_FROM_NAME: "Mian Tours" });
      const res = await dispatchPendingEmails({ ids });
      expect(res).toMatchObject({ sent: 2, failed: 0, retrying: 0 });
      expect(received).toHaveLength(2);
      const staff = received.find((m) => /Subject: New trip inquiry/.test(m))!;
      expect(staff).toMatch(/From: "?Mian Tours"? <noreply@example\.test>/);
      expect(staff).toMatch(/To: alerts@example\.test/);
      expect(staff).toContain(r.reference);
      const unwrapped = staff.replace(/=\r\n/g, "");
      const html = unwrapped.slice(unwrapped.indexOf("Content-Type: text/html"));
      expect(html).not.toContain("<script>"); // the HTML part is escaped; the plain-text part may show the raw words
      expect(html).toContain("&lt;script&gt;");

      // wrong password: the message stays queued, the error is useful and contains no password
      const r2 = await inquire({ email: null });
      const [row] = await pendingFor(r2.reference);
      useSmtpEnv({ SMTP_PORT: port, SMTP_PASSWORD: "wrong-password" });
      expect(await dispatchPendingEmails({ ids: [row.id] })).toMatchObject({ retrying: 1, sent: 0 });
      const [after] = await pendingFor(r2.reference);
      expect(after.status).toBe("pending");
      expect(after.error).toBeTruthy();
      expect(after.error).not.toContain("wrong-password");
    } finally {
      await new Promise<void>((res) => server.close(() => res()));
    }
  });
});

describe("admin service", () => {
  it("is Super Admin only", async () => {
    await expect(getNotificationsOverview(manager, { status: null, page: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(sendTestEmail(manager)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(retryNotification(manager, crypto.randomUUID())).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(processQueueNow(manager)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("overview reports status without secrets and masks recipients", async () => {
    await on();
    useSmtpEnv();
    const o = await getNotificationsOverview(admin, { status: null, page: 1 });
    expect(o.delivery).toMatchObject({ enabled: true, deliveryConfigured: true, fromAddress: "noreply@example.test", staffRecipient: "alerts@example.test" });
    expect(JSON.stringify(o)).not.toContain("s3cret-pass");
    expect(o.rows.every((r) => !r.recipient || r.recipient === "—" || r.recipient.includes("***"))).toBe(true);
    expect(maskEmail("alice@example.com")).toBe("al***@example.com");
    vi.stubEnv("EMAIL_PROVIDER", "none");
    const off = await getNotificationsOverview(admin, { status: null, page: 1 });
    expect(off.delivery.deliveryConfigured).toBe(false);
    expect(off.delivery.reason).toMatch(/EMAIL_PROVIDER/);
  });

  it("test e-mail goes to the signed-in person, needs configuration, and reports failure honestly", async () => {
    const me: Actor = { id: adminUserId, label: `${tag} me`, permissions: ["*"] };
    vi.stubEnv("EMAIL_PROVIDER", "none");
    await expect(sendTestEmail(me)).rejects.toThrow(/not set up/);
    useSmtpEnv();
    const got: string[] = [];
    expect((await sendTestEmail(me, async (_c, m) => { got.push(m.to); })).message).toContain(`${tag}@example.test`);
    expect(got).toEqual([`${tag}@example.test`]);
    await expect(sendTestEmail(me, async () => { throw new Error("connection refused"); })).rejects.toThrow(/could not be sent.*connection refused/);
    await expect(sendTestEmail(admin, async () => {})).rejects.toMatchObject({ code: "FORBIDDEN" }); // an actor without an account cannot receive one
  });

  it("retry only re-queues failed or skipped messages, and is audited", async () => {
    const [row] = await db.insert(s.notifications).values({ channel: "email", recipient: `${tag}@example.test`, templateKey: "test_email", payload: { companyName: "x" }, status: "failed", attempts: 5, error: "boom" }).returning();
    await retryNotification(admin, row.id);
    const [after] = await db.select().from(s.notifications).where(eq(s.notifications.id, row.id));
    expect(after).toMatchObject({ status: "pending", attempts: 0, error: null });
    await expect(retryNotification(admin, row.id)).rejects.toMatchObject({ code: "CONFLICT" }); // already pending
    const log = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, row.id));
    expect(log.map((l) => l.action)).toContain("notification.retry");
    await db.delete(s.notifications).where(eq(s.notifications.id, row.id));
  });
});

describe("company settings", () => {
  const base = () => ({
    companyName: "Mian Tours & Travels", almostFullThresholdPercent: 85,
    emailNotificationsEnabled: true, staffNotificationEmail: "team@example.test", customerEmailConfirmations: false,
  });
  it("saves the e-mail switches, rejects a bad address, and only a Super Admin may change them", async () => {
    await updateCompanySettings(admin, base());
    const [row] = await db.select().from(s.companySettings).where(eq(s.companySettings.id, 1));
    expect(row).toMatchObject({ emailNotificationsEnabled: true, staffNotificationEmail: "team@example.test", customerEmailConfirmations: false });
    await expect(updateCompanySettings(admin, { ...base(), staffNotificationEmail: "not-an-email" })).rejects.toMatchObject({ code: "VALIDATION", fieldErrors: { staffNotificationEmail: expect.any(Array) } });
    await expect(updateCompanySettings(manager, base())).rejects.toMatchObject({ code: "FORBIDDEN" });
    await on();
  });
});

describe("scheduled processing route", () => {
  const call = (method: typeof cronGet, auth?: string) => method(new Request("https://site.test/api/notifications/process", { method: "GET", headers: auth ? { authorization: auth } : {} }));
  it("does not exist without a secret, and refuses a wrong or missing one", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await call(cronGet, "Bearer anything")).status).toBe(404);
    vi.stubEnv("CRON_SECRET", "too-short");
    expect((await call(cronGet, "Bearer too-short")).status).toBe(404); // a weak secret counts as none
    const secret = "x".repeat(32);
    vi.stubEnv("CRON_SECRET", secret);
    expect((await call(cronGet)).status).toBe(401);
    expect((await call(cronGet, "Bearer nope")).status).toBe(401);
    expect((await call(cronGet, `Basic ${secret}`)).status).toBe(401);
    expect((await call(cronGet, `Bearer ${secret}x`)).status).toBe(401);
  });
  it("processes the queue with the right secret (GET and POST), uncached", async () => {
    const secret = "y".repeat(32);
    vi.stubEnv("CRON_SECRET", secret); vi.stubEnv("EMAIL_PROVIDER", "none");
    for (const m of [cronGet, cronPost]) {
      const res = await call(m, `Bearer ${secret}`);
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toMatchObject({ ok: true, claimed: expect.any(Number) });
    }
  });
});
