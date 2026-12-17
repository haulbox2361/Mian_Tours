"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { toResult } from "@/lib/errors";
import { hitRateLimit } from "@/server/rate-limit";
import { dispatchSoon } from "@/server/notifications/dispatch";
import { createSeatReservation, type ReservationResult } from "@/server/reservations";

export type ReserveState =
  | { status: "idle" }
  | { status: "error"; error: string; fieldErrors?: Record<string, string[]> }
  | { status: "success"; reservation: ReservationResult };

/** Public form handler. Everything is re-validated and re-priced on the server; the browser is never trusted. */
export async function reserveSeatAction(_prev: ReserveState, formData: FormData): Promise<ReserveState> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim();
  const limit = await hitRateLimit(`reserve:${ip}`, 8, 600);
  if (!limit.allowed) return { status: "error", error: "Too many requests from your connection. Please wait a few minutes and try again." };

  const raw = Object.fromEntries(formData.entries());
  const res = await toResult(() => createSeatReservation(raw));
  if (res.ok) {
    // Send any queued e-mail after the response is on its way. Best effort: the queue itself is retried by the scheduled job.
    if (!res.data.duplicate) after(dispatchSoon);
    return { status: "success", reservation: res.data };
  }
  return { status: "error", error: res.error, fieldErrors: res.fieldErrors };
}
