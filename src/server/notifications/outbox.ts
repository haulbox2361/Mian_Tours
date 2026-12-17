import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { companySettings, notifications } from "@/db/schema";
import type { EmailPayload, EmailTemplateKey } from "@/lib/email-templates";
import type { SummaryRow } from "@/lib/request-summary";
import type { Executor } from "../audit";

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const validEmail = (v: string | null | undefined): string | null => (v && v.length <= 254 && EMAIL.test(v.trim()) ? v.trim() : null);

export type NewRequestEvent = {
  kind: "custom_inquiry" | "group_booking";
  /** Database id and public reference of the new inquiry / booking. */
  id: string; reference: string;
  customer: { fullName: string; phone: string; whatsappNumber: string | null; email: string | null };
  /** What the customer asked for, already formatted (no contact details). */
  rows: SummaryRow[];
};

const STAFF_TEMPLATE: Record<NewRequestEvent["kind"], EmailTemplateKey> = { custom_inquiry: "staff_new_inquiry", group_booking: "staff_new_group_booking" };
const CUSTOMER_TEMPLATE: Record<NewRequestEvent["kind"], EmailTemplateKey> = { custom_inquiry: "customer_inquiry_received", group_booking: "customer_booking_received" };
const ENTITY: Record<NewRequestEvent["kind"], string> = { custom_inquiry: "custom_tour_inquiry", group_booking: "scheduled_tour_booking" };
const ADMIN_PATH: Record<NewRequestEvent["kind"], string> = { custom_inquiry: "/admin/inquiries", group_booking: "/admin/bookings" };

function adminUrl(path: string): string | null {
  const base = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
  return base ? `${base}${path}` : null;
}

/**
 * Queues e-mails for a new request. Called inside the same database transaction that saves the request, so the
 * request and its e-mails are saved together or not at all. It can never make the customer's submission fail: the
 * work happens in a savepoint, and any error there is logged and rolled back on its own.
 * Nothing is queued while the admin has e-mail switched off. Queuing the same event twice is harmless.
 */
export async function queueNewRequestEmails(ex: Executor, ev: NewRequestEvent): Promise<number> {
  try {
    return await (ex as typeof db).transaction(async (sp) => {
      const [s] = await sp.select().from(companySettings).where(sql`${companySettings.id} = 1`).limit(1);
      if (!s?.emailNotificationsEnabled) return 0;

      const companyName = s.companyName;
      const contact = { phone: s.primaryPhone, whatsapp: s.whatsappNumber, email: s.businessEmail };
      const base: EmailPayload = { companyName, reference: ev.reference, customerName: ev.customer.fullName, contact };
      const values: (typeof notifications.$inferInsert)[] = [];

      const staffTo = validEmail(s.staffNotificationEmail) ?? validEmail(s.businessEmail);
      if (staffTo) {
        const staffRows: SummaryRow[] = [
          { label: "Customer", value: ev.customer.fullName }, { label: "Phone", value: ev.customer.phone },
          ...(ev.customer.whatsappNumber ? [{ label: "WhatsApp", value: ev.customer.whatsappNumber }] : []),
          ...(ev.customer.email ? [{ label: "Email", value: ev.customer.email }] : []),
          ...ev.rows,
        ];
        const payload: EmailPayload = { ...base, rows: staffRows, adminUrl: adminUrl(`${ADMIN_PATH[ev.kind]}/${ev.id}`) };
        values.push({ channel: "email", recipient: staffTo, templateKey: STAFF_TEMPLATE[ev.kind], payload, relatedEntityType: ENTITY[ev.kind], relatedEntityId: ev.id });
      }
      const customerTo = s.customerEmailConfirmations ? validEmail(ev.customer.email) : null;
      if (customerTo) {
        const payload: EmailPayload = { ...base, rows: [{ label: "Reference", value: ev.reference }, ...ev.rows] };
        values.push({ channel: "email", recipient: customerTo, templateKey: CUSTOMER_TEMPLATE[ev.kind], payload, relatedEntityType: ENTITY[ev.kind], relatedEntityId: ev.id });
      }
      if (values.length === 0) return 0;
      const inserted = await sp.insert(notifications).values(values).onConflictDoNothing().returning({ id: notifications.id });
      return inserted.length;
    });
  } catch (err) {
    console.error("[notifications] could not queue e-mails; the request itself was saved", err);
    return 0;
  }
}
