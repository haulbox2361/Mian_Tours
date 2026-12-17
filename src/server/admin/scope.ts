import "server-only";
import { eq, sql, type SQL } from "drizzle-orm";
import { customTourInquiries, customers, scheduledTourBookings } from "@/db/schema";
import { hasPermission } from "@/lib/permissions";
import type { Actor } from "./actor";

/**
 * Who sees which inquiries and bookings. Whoever may assign work (Manager, Super Admin) sees everything;
 * everyone else (Booking Staff) sees only what is assigned to them. Unassigned work is not visible to them.
 * Each helper returns undefined for "no restriction", so it can go straight into and(...).
 */
export const seesAllWork = (actor: Actor) => hasPermission(actor.permissions, "bookings:assign");
const me = (actor: Actor) => actor.id ?? "00000000-0000-0000-0000-000000000000";

export const inquiryScope = (actor: Actor): SQL | undefined => (seesAllWork(actor) ? undefined : eq(customTourInquiries.assignedTo, me(actor)));
export const bookingScope = (actor: Actor): SQL | undefined => (seesAllWork(actor) ? undefined : eq(scheduledTourBookings.assignedTo, me(actor)));
/** A customer is visible when at least one of their inquiries or bookings is. */
export const customerScope = (actor: Actor): SQL | undefined => (seesAllWork(actor) ? undefined : sql`(
  exists (select 1 from custom_tour_inquiries si where si.customer_id = ${customers}.id and si.assigned_to = ${me(actor)})
  or exists (select 1 from scheduled_tour_bookings sb where sb.customer_id = ${customers}.id and sb.assigned_to = ${me(actor)}))`);

export type AssignedFilter = "all" | "me" | "none";
export const assignedFilter = (column: typeof customTourInquiries.assignedTo | typeof scheduledTourBookings.assignedTo, value: AssignedFilter, actor: Actor): SQL | undefined =>
  value === "me" ? eq(column, me(actor)) : value === "none" ? sql`${column} is null` : undefined;
