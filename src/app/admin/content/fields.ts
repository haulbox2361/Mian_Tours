import type { FieldDef } from "@/lib/admin-form";

const publish: FieldDef = { name: "isPublished", label: "Show on the website", type: "checkbox" };
const order: FieldDef = { name: "sortOrder", label: "Order (lower shows first)", type: "number" };
const title: FieldDef = { name: "title", label: "Heading", type: "text", wide: true };

export const pageFields: FieldDef[] = [title,
  { name: "body", label: "Text", type: "textarea", rows: 18, wide: true, hint: "Leave a blank line between paragraphs." }, publish];
export const listFields: FieldDef[] = [title,
  { name: "lines", label: "Points", type: "lines", rows: 8, wide: true, hint: "One per line: Heading | Text" }, publish];
export const faqFields: FieldDef[] = [
  { name: "question", label: "Question", type: "text", required: true, wide: true },
  { name: "answer", label: "Answer", type: "textarea", rows: 6, required: true, wide: true }, order, publish];
export const testimonialFields: FieldDef[] = [
  { name: "customerName", label: "Customer name", type: "text", required: true },
  { name: "location", label: "City", type: "text" },
  { name: "tourName", label: "Trip", type: "text" },
  { name: "rating", label: "Rating (1 to 5)", type: "number", required: true },
  { name: "body", label: "What they said", type: "textarea", rows: 5, required: true, wide: true, hint: "Publish only real comments you have permission to use." },
  order, { name: "isFeatured", label: "Show first", type: "checkbox" }, publish];
