import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { adminRoles, adminUsers, customTourInquiries, scheduledTourBookings } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { ROLE_KEYS, ROLE_PERMISSIONS, hasPermission } from "@/lib/permissions";
import { writeAudit } from "../audit";
import { requirePermission, type Actor } from "./actor";
import { isUuid } from "./_shared";

const ASSIGNABLE_ROLES: string[] = ROLE_KEYS.filter((r) => hasPermission(ROLE_PERMISSIONS[r], "bookings:update"));

/** Active staff who can work on inquiries and bookings. */
export async function listAssignees(actor: Actor) {
  requirePermission(actor, "bookings:assign");
  return db.select({ id: adminUsers.id, fullName: adminUsers.fullName }).from(adminUsers).innerJoin(adminRoles, eq(adminRoles.id, adminUsers.roleId))
    .where(and(eq(adminUsers.isActive, true), inArray(adminRoles.key, ASSIGNABLE_ROLES))).orderBy(asc(adminUsers.fullName));
}

const TARGETS = {
  inquiry: { table: customTourInquiries, entityType: "custom_inquiry", missing: "Inquiry not found." },
  booking: { table: scheduledTourBookings, entityType: "scheduled_booking", missing: "Booking not found." },
} as const;

/** Gives an inquiry or booking to a staff member, or takes it back with null. */
export async function assignWork(actor: Actor, kind: keyof typeof TARGETS, id: string, userId: string | null): Promise<void> {
  requirePermission(actor, "bookings:assign");
  const { table, entityType, missing } = TARGETS[kind];
  if (!isUuid(id)) throw new AppError(missing, "NOT_FOUND");
  const assignee = userId ? (await listAssignees(actor)).find((u) => u.id === userId) : null;
  if (userId && !assignee) throw new AppError("Choose an active staff member.", "VALIDATION", { userId: ["Choose from the list."] });
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ reference: table.reference, assignedTo: table.assignedTo }).from(table).where(eq(table.id, id)).for("update");
    if (!row) throw new AppError(missing, "NOT_FOUND");
    if (row.assignedTo === userId) return;
    await tx.update(table).set({ assignedTo: userId }).where(eq(table.id, id));
    await writeAudit(tx, actor, { action: `${kind}.assign`, entityType, entityId: id,
      summary: assignee ? `${row.reference}: assigned to ${assignee.fullName}` : `${row.reference}: assignment removed`, changes: { from: row.assignedTo, to: userId } });
  });
}
