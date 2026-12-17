import { Badge, type BadgeTone } from "./badge";

/** Single place that maps business statuses to labels and colours, so lists and details always agree. */
export const TOUR_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  draft: { label: "Draft", tone: "neutral" },
  booking_open: { label: "Booking Open", tone: "success" },
  almost_full: { label: "Almost Full", tone: "warning" },
  fully_booked: { label: "Fully Booked", tone: "danger" },
  departure_confirmed: { label: "Departure Confirmed", tone: "brand" },
  cancelled: { label: "Cancelled", tone: "danger" },
  completed: { label: "Completed", tone: "neutral" },
};

export const INQUIRY_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  new_inquiry: { label: "New Inquiry", tone: "info" },
  pending_review: { label: "Pending Review", tone: "warning" },
  pending: { label: "Pending", tone: "warning" },
  contacted: { label: "Contacted", tone: "info" },
  quotation_sent: { label: "Quotation Sent", tone: "brand" },
  confirmed: { label: "Confirmed", tone: "success" },
  cancelled: { label: "Cancelled", tone: "danger" },
  completed: { label: "Completed", tone: "neutral" },
};

export const QUOTATION_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  draft: { label: "Draft", tone: "neutral" },
  sent: { label: "Sent", tone: "brand" },
  accepted: { label: "Accepted", tone: "success" },
  rejected: { label: "Declined", tone: "danger" },
  expired: { label: "Expired", tone: "warning" },
};

export function statusMeta(kind: "tour" | "inquiry" | "quotation", status: string) {
  const map = kind === "tour" ? TOUR_STATUS : kind === "quotation" ? QUOTATION_STATUS : INQUIRY_STATUS;
  return map[status] ?? { label: status.replace(/_/g, " "), tone: "neutral" as BadgeTone };
}

export function StatusBadge({ kind, status, className }: { kind: "tour" | "inquiry" | "quotation"; status: string; className?: string }) {
  const { label, tone } = statusMeta(kind, status);
  return <Badge tone={tone} className={className}>{label}</Badge>;
}
