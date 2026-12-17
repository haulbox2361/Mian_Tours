"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { toResult, type ActionResult } from "@/lib/errors";
import { hitRateLimit } from "@/server/rate-limit";
import { dispatchSoon } from "@/server/notifications/dispatch";
import { previewTrip, submitTripInquiry, type TripInquiryResult, type TripPreview } from "@/server/planner/trip";

const clean = (code: unknown) => (typeof code === "string" && code.trim() ? code.trim().slice(0, 32) : null);

async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim();
}

const TOO_MANY = "Too many requests from your connection. Please wait a few minutes and try again.";
const rateLimited = { ok: false, error: TOO_MANY, code: "RATE_LIMITED" } as const;

/**
 * Steps 7 and 8. The server re-validates the plan and calculates the price; nothing is saved.
 * `code` is an optional discount code. Limits: 60 calls / 10 minutes / IP, and 20 calls that carry a code.
 */
export async function previewTripAction(plan: unknown, code?: unknown): Promise<ActionResult<TripPreview>> {
  const ip = await clientIp();
  if (!(await hitRateLimit(`plan-preview:${ip}`, 60, 600)).allowed) return rateLimited;
  const discount = clean(code);
  if (discount && !(await hitRateLimit(`plan-code:${ip}`, 20, 600)).allowed) return rateLimited;
  return toResult(() => previewTrip(plan, { code: discount }));
}

/**
 * Live price while the customer is still choosing: the estimate only, without the itinerary.
 * Called as selections change, so it has its own, higher limit (240 / 10 minutes / IP).
 */
export async function estimateTripAction(plan: unknown, code?: unknown): Promise<ActionResult<TripPreview["estimate"]>> {
  if (!(await hitRateLimit(`plan-live:${await clientIp()}`, 240, 600)).allowed) return rateLimited;
  return toResult(async () => (await previewTrip(plan, { code: clean(code) })).estimate);
}

/** Saves the inquiry. Re-validated and re-priced on the server; the browser is never trusted. */
export async function submitTripAction(payload: unknown): Promise<ActionResult<TripInquiryResult>> {
  const limit = await hitRateLimit(`plan-submit:${await clientIp()}`, 8, 600);
  if (!limit.allowed) return rateLimited;
  const res = await toResult(() => submitTripInquiry(payload));
  // Send any queued e-mail after the response is on its way. Best effort: the queue itself is retried by the scheduled job.
  if (res.ok && !res.data.duplicate) after(dispatchSoon);
  return res;
}
