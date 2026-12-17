import { ButtonLink } from "@/components/ui";
import { whatsappLink } from "@/lib/whatsapp";
import { availableStaffTemplates, buildStaffMessage, STAFF_TEMPLATE_LABEL, type StaffMessageData } from "@/lib/whatsapp-messages";

/**
 * Ready-typed WhatsApp messages for staff. These are plain links: opening one never changes the record, and staff
 * press Send themselves. "Booking confirmed" is offered only after the status really is confirmed.
 */
export function StaffWhatsapp({ number, data }: { number: string | null | undefined; data: StaffMessageData }) {
  const keys = availableStaffTemplates(data.status);
  const links = keys.map((k) => ({ key: k, href: whatsappLink(number, buildStaffMessage(k, data)) })).filter((l): l is { key: typeof l.key; href: string } => l.href !== null);
  if (links.length === 0) return null;
  return (
    <div className="mt-3 border-t border-border pt-3">
      <p className="text-xs font-medium text-muted">WhatsApp message to send</p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {links.map((l) => (
          <li key={l.key}><ButtonLink href={l.href} variant="secondary" size="sm" target="_blank" rel="noopener noreferrer">{STAFF_TEMPLATE_LABEL[l.key]}</ButtonLink></li>
        ))}
      </ul>
    </div>
  );
}
