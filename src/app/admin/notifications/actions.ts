"use server";
import { revalidatePath } from "next/cache";
import { adminAction } from "@/server/admin/guard";
import { processQueueNow, retryNotification, sendTestEmail } from "@/server/admin/notifications-admin";
import { dispatchPendingEmails } from "@/server/notifications/dispatch";

export async function sendTestEmailAction() {
  return adminAction(async (actor) => sendTestEmail(actor));
}

export async function retryNotificationAction(id: string) {
  return adminAction(async (actor) => {
    await retryNotification(actor, id);
    await dispatchPendingEmails({ ids: [id], limit: 1 }).catch((err) => console.error("[notifications] retry dispatch failed", err));
    revalidatePath("/admin/notifications");
    return { message: "Re-queued." };
  });
}

export async function processQueueAction() {
  return adminAction(async (actor) => {
    const r = await processQueueNow(actor);
    revalidatePath("/admin/notifications");
    return { message: `${r.claimed} checked: ${r.sent} sent, ${r.retrying} to retry, ${r.failed} failed, ${r.skipped} skipped.` };
  });
}
