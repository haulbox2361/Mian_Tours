/**
 * E-mail wording. Pure: takes the payload stored with a notification and returns subject, plain text and HTML.
 * Every value is escaped for HTML and stripped of line breaks in the subject, because names and requirements come
 * from the public (a customer could type markup or a line break to try to inject headers or links).
 */
export const EMAIL_TEMPLATES = [
  "staff_new_inquiry", "staff_new_group_booking", "customer_inquiry_received", "customer_booking_received", "test_email",
] as const;
export type EmailTemplateKey = (typeof EMAIL_TEMPLATES)[number];
export const isEmailTemplate = (v: string): v is EmailTemplateKey => (EMAIL_TEMPLATES as readonly string[]).includes(v);

export type EmailPayload = {
  companyName: string;
  reference?: string;
  customerName?: string;
  /** Label / value pairs describing the request, already formatted. */
  rows?: { label: string; value: string }[];
  /** Link staff can open (absolute), only when the site address is configured. */
  adminUrl?: string | null;
  /** The company's own contact details from Company Settings; empty ones are left out. */
  contact?: { phone?: string | null; whatsapp?: string | null; email?: string | null };
};

export type RenderedEmail = { subject: string; text: string; html: string };

const oneLine = (s: string) => s.replace(/[\r\n\u2028\u2029]+/g, " ").replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, 200);
export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
/** Only http(s) links are ever put in an e-mail. */
const safeUrl = (u: string | null | undefined) => { try { const x = new URL(u ?? ""); return x.protocol === "https:" || x.protocol === "http:" ? x.toString() : null; } catch { return null; } };

type Layout = { heading: string; intro: string[]; rows: { label: string; value: string }[]; outro: string[]; link?: { label: string; url: string } | null };

function layout(p: EmailPayload, l: Layout): Pick<RenderedEmail, "text" | "html"> {
  const rows = l.rows.filter((r) => r.value.trim());
  const text = [
    l.heading, "", ...l.intro, ...(rows.length ? ["", ...rows.map((r) => `${r.label}: ${r.value.replace(/\s*\n\s*/g, " ")}`)] : []),
    ...(l.link ? ["", `${l.link.label}: ${l.link.url}`] : []), ...(l.outro.length ? ["", ...l.outro] : []), "", `— ${p.companyName}`,
  ].join("\n");
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#f5f5f7;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1d1d1f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:16px;padding:28px">
<tr><td><h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">${escapeHtml(l.heading)}</h1>
${l.intro.map((t) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.5">${escapeHtml(t)}</p>`).join("")}
${rows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;border-top:1px solid #e5e5ea">${rows.map((r) => `<tr><td style="padding:8px 12px 8px 0;font-size:13px;color:#6e6e73;vertical-align:top;border-bottom:1px solid #e5e5ea;white-space:nowrap">${escapeHtml(r.label)}</td><td style="padding:8px 0;font-size:14px;border-bottom:1px solid #e5e5ea">${escapeHtml(r.value).replace(/\n/g, "<br>")}</td></tr>`).join("")}</table>` : ""}
${l.link ? `<p style="margin:16px 0"><a href="${escapeHtml(l.link.url)}" style="background:#1f4d3a;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:999px;font-size:14px;display:inline-block">${escapeHtml(l.link.label)}</a></p>` : ""}
${l.outro.map((t) => `<p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#6e6e73">${escapeHtml(t)}</p>`).join("")}
<p style="margin:20px 0 0;font-size:13px;color:#6e6e73">${escapeHtml(p.companyName)}</p></td></tr></table></td></tr></table></body></html>`;
  return { text, html };
}

function contactLines(p: EmailPayload): string[] {
  const c = p.contact ?? {};
  const parts = [c.phone ? `phone ${c.phone}` : null, c.whatsapp ? `WhatsApp ${c.whatsapp}` : null, c.email ? `email ${c.email}` : null].filter(Boolean);
  return parts.length ? [`You can reach us by ${parts.join(", ")}.`] : [];
}

export function renderEmail(key: EmailTemplateKey, p: EmailPayload): RenderedEmail {
  const ref = oneLine(p.reference ?? "");
  const who = oneLine(p.customerName ?? "");
  const rows = p.rows ?? [];
  const adminUrl = safeUrl(p.adminUrl);
  switch (key) {
    case "staff_new_inquiry":
    case "staff_new_group_booking": {
      const isGroup = key === "staff_new_group_booking";
      const subject = oneLine(`New ${isGroup ? "seat request" : "trip inquiry"} ${ref}${who ? ` from ${who}` : ""}`);
      const body = layout(p, {
        heading: isGroup ? "New group tour seat request" : "New custom trip inquiry",
        intro: [`${who || "A customer"} sent a ${isGroup ? "seat reservation request" : "custom trip inquiry"} through the website. Reference ${ref}.`],
        rows, link: adminUrl ? { label: "Open in admin", url: adminUrl } : null,
        outro: ["Nothing has been confirmed. Review it, contact the customer, then update the status."],
      });
      return { subject, ...body };
    }
    case "customer_inquiry_received":
    case "customer_booking_received": {
      const isGroup = key === "customer_booking_received";
      const subject = oneLine(`We received your ${isGroup ? "seat request" : "trip inquiry"} ${ref} - ${p.companyName}`);
      const body = layout(p, {
        heading: "We have received your request",
        intro: [`Hello${who ? ` ${who}` : ""}, thank you for contacting ${p.companyName}. Your reference is ${ref}.`],
        rows,
        outro: ["This is a request, not a confirmed booking. Our team will review it and contact you to confirm availability and payment details. Please keep your reference.", ...contactLines(p)],
      });
      return { subject, ...body };
    }
    case "test_email": {
      const body = layout(p, { heading: "Test e-mail", intro: [`This is a test message from the ${p.companyName} admin area. If you can read it, e-mail delivery works.`], rows: [], outro: [] });
      return { subject: oneLine(`Test e-mail from ${p.companyName}`), ...body };
    }
  }
}
