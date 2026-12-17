"use server";
import { adminAction } from "@/server/admin/guard";
import { createQuotation, deleteDraftQuotation, saveQuotation, sendQuotation, setQuotationOutcome } from "@/server/admin/quotations";

/** Starts the next quotation version (from the customer's estimate, or from the previous version) and opens it. */
export async function createQuotationAction(inquiryId: string) {
  return adminAction(async (actor) => {
    const q = await createQuotation(actor, inquiryId);
    return { redirectTo: `/admin/quotations/${q.id}`, message: `${q.reference} created.` };
  });
}

/** `payload` is plain data from the editor. The server validates it and recalculates every amount itself. */
export async function saveQuotationAction(id: string, payload: unknown) {
  return adminAction(async (actor) => {
    const { totals } = await saveQuotation(actor, id, payload);
    return { message: "Saved.", totalMinor: totals.totalMinor };
  });
}

export async function sendQuotationAction(id: string) {
  return adminAction(async (actor) => {
    const q = await sendQuotation(actor, id);
    return { message: `${q.reference} marked as sent.` };
  });
}

export async function deleteDraftQuotationAction(id: string) {
  return adminAction(async (actor) => {
    const { inquiryId } = await deleteDraftQuotation(actor, id);
    return { redirectTo: `/admin/inquiries/${inquiryId}` };
  });
}

export async function quotationOutcomeAction(id: string, outcome: "accepted" | "rejected" | "expired") {
  return adminAction(async (actor) => {
    await setQuotationOutcome(actor, id, outcome);
    return { message: "Updated." };
  });
}
