import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db, sql as pg } from "@/db/client";
import * as s from "@/db/schema";

afterAll(async () => { await pg.end(); });

async function expectDbError(p: Promise<unknown>, code: string) {
  try { await p; } catch (e) {
    const err = e as { code?: string; cause?: { code?: string } };
    expect(err.code ?? err.cause?.code).toBe(code);
    return;
  }
  throw new Error(`Expected database error ${code} but the statement succeeded`);
}

describe("connection and schema", () => {
  it("connects and runs a query", async () => {
    const r = await db.execute(sql`select 1 as ok`);
    expect(r[0].ok).toBe(1);
  });

  it("has Row Level Security enabled on every public table", async () => {
    const rows = await db.execute(sql`select tablename from pg_tables where schemaname='public' and not rowsecurity`);
    expect(rows.map((r) => r.tablename)).toEqual([]);
  });

  it("maintains updated_at through a trigger", async () => {
    const [d] = await db.select().from(s.destinations).where(eq(s.destinations.slug, "murree"));
    await new Promise((r) => setTimeout(r, 15));
    await db.update(s.destinations).set({ sortOrder: d.sortOrder }).where(eq(s.destinations.id, d.id));
    const [after] = await db.select().from(s.destinations).where(eq(s.destinations.id, d.id));
    expect(after.updatedAt.getTime()).toBeGreaterThan(d.updatedAt.getTime());
  });
});

describe("constraints reject bad data", () => {
  const base = async () => {
    const [d] = await db.select().from(s.destinations).where(eq(s.destinations.slug, "murree"));
    const [c] = await db.select().from(s.cities).where(eq(s.cities.slug, "lahore"));
    return { destinationId: d.id, departureCityId: c.id };
  };

  it("scheduled tour: return date before departure", async () => {
    const b = await base();
    await expectDbError(db.insert(s.scheduledTours).values({ ...b, slug: "bad-dates", title: "x", departureDate: "2027-05-10", returnDate: "2027-05-09", durationDays: 1, pricePerPersonMinor: 1, totalSeats: 5 }), "23514");
  });

  it("scheduled tour: zero seats", async () => {
    const b = await base();
    await expectDbError(db.insert(s.scheduledTours).values({ ...b, slug: "bad-seats", title: "x", departureDate: "2027-05-10", returnDate: "2027-05-11", durationDays: 2, pricePerPersonMinor: 1, totalSeats: 0 }), "23514");
  });

  it("scheduled tour: invalid status", async () => {
    const b = await base();
    await expectDbError(db.insert(s.scheduledTours).values({ ...b, slug: "bad-status", title: "x", departureDate: "2027-05-10", returnDate: "2027-05-11", durationDays: 2, pricePerPersonMinor: 1, totalSeats: 5, status: "nonsense" }), "23514");
  });

  it("money must use a known currency code", async () => {
    const [rt] = await db.select().from(s.roomTypes).limit(1);
    const [season] = await db.insert(s.seasons).values({ name: "tmp", startDate: "2030-01-01", endDate: "2030-01-02" }).returning();
    try {
      await expectDbError(db.insert(s.roomRates).values({ roomTypeId: rt.id, seasonId: season.id, priceMinor: 100, currencyCode: "XXX" }), "23503");
    } finally {
      await db.delete(s.seasons).where(eq(s.seasons.id, season.id));
    }
  });

  it("negative prices are rejected", async () => {
    const [rt] = await db.select().from(s.roomTypes).limit(1);
    const [season] = await db.select().from(s.seasons).limit(1);
    await expectDbError(db.insert(s.roomRates).values({ roomTypeId: rt.id, seasonId: season.id, priceMinor: -5 }), "23514");
  });

  it("only one base rate per room type (NULL season)", async () => {
    const [rt] = await db.select().from(s.roomTypes).limit(1);
    await expectDbError(db.insert(s.roomRates).values({ roomTypeId: rt.id, seasonId: null, priceMinor: 100 }), "23505");
  });

  it("vehicle rate: custom_quote must have no price, others must have one", async () => {
    const [v] = await db.select().from(s.vehicles).limit(1);
    await expectDbError(db.insert(s.vehicleRates).values({ vehicleId: v.id, pricingModel: "custom_quote", priceMinor: 100 }), "23514");
    await expectDbError(db.insert(s.vehicleRates).values({ vehicleId: v.id, pricingModel: "per_day", priceMinor: null }), "23514");
  });

  it("customers are unique by normalized phone", async () => {
    const phone = `9230000${Date.now() % 100000}`;
    await db.insert(s.customers).values({ fullName: "T1", phone, phoneNormalized: phone });
    await expectDbError(db.insert(s.customers).values({ fullName: "T2", phone, phoneNormalized: phone }), "23505");
    await db.delete(s.customers).where(eq(s.customers.phoneNormalized, phone));
  });

  it("company settings is a single row", async () => {
    await expectDbError(db.insert(s.companySettings).values({ id: 2 }), "23514");
  });

  it("booking seats must equal adults + children", async () => {
    const [t] = await db.select().from(s.scheduledTours).limit(1);
    const phone = `9231111${Date.now() % 100000}`;
    const [c] = await db.insert(s.customers).values({ fullName: "Seat Test", phone, phoneNormalized: phone }).returning();
    await expectDbError(db.insert(s.scheduledTourBookings).values({
      reference: `T-${Date.now()}`, scheduledTourId: t.id, customerId: c.id, seats: 3, adults: 1, children: 1,
      priceSnapshot: {}, totalMinor: 0, currencyCode: "PKR",
    }), "23514");
    await db.delete(s.customers).where(eq(s.customers.id, c.id));
  });
});
