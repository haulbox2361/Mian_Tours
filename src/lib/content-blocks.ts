/** The editable pages and homepage blocks. `items`/`steps` are lists of "Heading | Text" lines. */
export const CONTENT_BLOCKS = {
  "privacy-policy": { label: "Privacy Policy", kind: "page" },
  terms: { label: "Terms and Conditions", kind: "page" },
  "cancellation-policy": { label: "Cancellation Policy", kind: "page" },
  why_choose_us: { label: "Why choose us", kind: "items" },
  how_it_works: { label: "How it works", kind: "steps" },
} as const;
export type ContentKey = keyof typeof CONTENT_BLOCKS;
export const isContentKey = (k: string): k is ContentKey => Object.hasOwn(CONTENT_BLOCKS, k);
