import { ButtonLink, type ButtonSize } from "@/components/ui";
import { whatsappLink } from "@/lib/whatsapp";
import type { SiteSettings } from "@/server/public/settings";

export function hasContactMethod(s: Pick<SiteSettings, "whatsappNumber" | "primaryPhone" | "businessEmail">) {
  return Boolean(whatsappLink(s.whatsappNumber) || s.primaryPhone || s.businessEmail);
}

/** WhatsApp / call / email buttons. Each one renders only if the admin has configured that detail. */
export function ContactActions({ settings, size = "lg", whatsappMessage, whatsappLabel = "Chat on WhatsApp" }: { settings: Pick<SiteSettings, "whatsappNumber" | "primaryPhone" | "businessEmail">; size?: ButtonSize; whatsappMessage?: string; whatsappLabel?: string }) {
  const wa = whatsappLink(settings.whatsappNumber, whatsappMessage);
  const phone = settings.primaryPhone?.replace(/[^\d+]/g, "");
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      {wa && <ButtonLink href={wa} size={size} target="_blank" rel="noopener noreferrer">{whatsappLabel}</ButtonLink>}
      {phone && <ButtonLink href={`tel:${phone}`} variant="secondary" size={size}>Call us</ButtonLink>}
      {settings.businessEmail && <ButtonLink href={`mailto:${settings.businessEmail}`} variant="secondary" size={size}>Email us</ButtonLink>}
    </div>
  );
}
