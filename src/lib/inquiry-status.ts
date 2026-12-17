/**
 * Statuses of a CUSTOM tour inquiry (Part 07). Scheduled-tour reservations have their own, separate machine
 * (src/lib/tour-status.ts), as the business requires two independent booking systems.
 */
export const INQUIRY_STATUSES = ["new_inquiry", "pending_review", "contacted", "quotation_sent", "confirmed", "cancelled", "completed"] as const;
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];

/** Statuses in which an inquiry is still being handled. */
export const OPEN_INQUIRY_STATUSES: readonly InquiryStatus[] = ["new_inquiry", "pending_review", "contacted", "quotation_sent"];

export const INQUIRY_TRANSITIONS: Record<InquiryStatus, readonly InquiryStatus[]> = {
  new_inquiry: ["pending_review", "contacted", "quotation_sent", "cancelled"],
  pending_review: ["contacted", "quotation_sent", "cancelled"],
  contacted: ["pending_review", "quotation_sent", "cancelled"],
  quotation_sent: ["contacted", "confirmed", "cancelled"],
  confirmed: ["completed", "cancelled"],
  cancelled: [],
  completed: [],
};

export const isInquiryStatus = (s: string): s is InquiryStatus => (INQUIRY_STATUSES as readonly string[]).includes(s);

export function canTransitionInquiry(from: string, to: string): boolean {
  return isInquiryStatus(from) && isInquiryStatus(to) && INQUIRY_TRANSITIONS[from].includes(to);
}

export const isOpenInquiry = (status: string) => (OPEN_INQUIRY_STATUSES as readonly string[]).includes(status);
