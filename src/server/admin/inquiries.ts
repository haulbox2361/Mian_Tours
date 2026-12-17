import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { customTourInquiries, internalNotes } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { INQUIRY_STATUSES, canTransitionInquiry, isInquiryStatus, type InquiryStatus } from "@/lib/inquiry-status";
import { writeAudit } from "../audit";
import { requirePermission, type Actor } from "./actor";
import { isUuid } from "./_shared";
import { inquiryScope } from "./scope";

/**
 * Moves a custom-tour inquiry through its status machine (New Inquiry, Pending Review, Contacted, Quotation Sent,
 * Confirmed, Cancelled, Completed). Server-side permission check, row lock so two staff members cannot race, audit log,
 * optional internal note. Opening WhatsApp or sending an inquiry never calls this: only staff can confirm.
 */
export async function changeInquiryStatus(actor: Actor, inquiryId: string, to: InquiryStatus, opts: { note?: string } = {}) {
  requirePermission(actor, "bookings:update");
  if (!isUuid(inquiryId)) throw new AppError("Inquiry not found.", "NOT_FOUND");
  if (!isInquiryStatus(to)) throw new AppError(`Unknown status. Use one of: ${INQUIRY_STATUSES.join(", ")}.`, "VALIDATION");

  return db.transaction(async (tx) => {
    const [inquiry] = await tx.select().from(customTourInquiries).where(and(eq(customTourInquiries.id, inquiryId), inquiryScope(actor))).for("update");
    if (!inquiry) throw new AppError("Inquiry not found.", "NOT_FOUND");
    if (inquiry.status === to) return inquiry;
    if (!canTransitionInquiry(inquiry.status, to)) {
      throw new AppError(`An inquiry that is "${inquiry.status}" cannot be changed to "${to}".`, "CONFLICT");
    }
    const [row] = await tx.update(customTourInquiries).set({ status: to }).where(eq(customTourInquiries.id, inquiryId)).returning();
    if (opts.note?.trim()) await tx.insert(internalNotes).values({ entityType: "custom_inquiry", entityId: inquiryId, body: opts.note.trim(), authorId: actor.id });
    await writeAudit(tx, actor, {
      action: `inquiry.${to}`, entityType: "custom_inquiry", entityId: inquiryId,
      summary: `${inquiry.reference}: ${inquiry.status} -> ${to}`, changes: { from: inquiry.status, to },
    });
    return row;
  });
}
