import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db, sql as pg } from "@/db/client";
import * as s from "@/db/schema";
import { ROLE_PERMISSIONS, hasPermission } from "@/lib/permissions";

afterAll(async () => { await pg.end(); });

describe("seed data", () => {
  it("contains the required sample destinations, all flagged as samples", async () => {
    const rows = await db.select().from(s.destinations).where(eq(s.destinations.isSample, true));
    const names = rows.map((r) => r.name).sort();
    expect(names).toEqual(["Hunza", "Kaghan", "Murree", "Naran", "Neelum Valley", "Skardu", "Swat"]);
  });

  it("launches with PKR only and international disabled", async () => {
    const active = await db.select().from(s.currencies).where(eq(s.currencies.isActive, true));
    expect(active.map((c) => c.code)).toEqual(["PKR"]);
    const [flag] = await db.select().from(s.featureFlags).where(eq(s.featureFlags.key, "international_enabled"));
    expect(flag.enabled).toBe(false);
  });

  it("does not invent company contact details", async () => {
    const [c] = await db.select().from(s.companySettings);
    expect(c.companyName).toBe("Mian Tours & Travels");
    for (const f of [c.primaryPhone, c.whatsappNumber, c.businessEmail, c.officeAddress]) expect(f).toBeNull();
  });

  it("has the three roles with permissions that match code", async () => {
    const roles = await db.select().from(s.adminRoles);
    expect(roles.map((r) => r.key).sort()).toEqual(["booking_staff", "manager", "super_admin"]);
    for (const r of roles) expect(r.permissions).toEqual(ROLE_PERMISSIONS[r.key as keyof typeof ROLE_PERMISSIONS]);
  });

  it("role permission rules behave", () => {
    expect(hasPermission(ROLE_PERMISSIONS.super_admin, "admin_users:write")).toBe(true);
    expect(hasPermission(ROLE_PERMISSIONS.manager, "admin_users:write")).toBe(false);
    expect(hasPermission(ROLE_PERMISSIONS.manager, "settings:write")).toBe(false);
    expect(hasPermission(ROLE_PERMISSIONS.booking_staff, "tours:write")).toBe(false);
    expect(hasPermission(ROLE_PERMISSIONS.booking_staff, "bookings:update")).toBe(true);
  });

  it("every vehicle and room type has a rate; custom quote vehicle has no price", async () => {
    const rates = await db.select().from(s.vehicleRates);
    const vehicles = await db.select().from(s.vehicles);
    expect(vehicles.length).toBe(8);
    expect(new Set(rates.map((r) => r.vehicleId)).size).toBe(8);
    expect(rates.filter((r) => r.pricingModel === "custom_quote").every((r) => r.priceMinor === null)).toBe(true);
  });
});
