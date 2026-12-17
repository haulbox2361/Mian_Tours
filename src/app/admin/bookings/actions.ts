"use server";
import { assignWork } from "@/server/admin/assignment";
import { AppError } from "@/lib/errors";
import type { FieldDef } from "@/lib/admin-form";
import { adminAction } from "@/server/admin/guard";
import { addBookingNote, changeBookingStatus, type BookingStatus } from "@/server/admin/bookings";
import { BOOKING_STATUSES } from "@/server/admin/booking-admin";
import { parseForm } from "../_action-helpers";

const NOTE: FieldDef[] = [{ name: "note", label: "Note", type: "textarea", required: true }];

export async function bookingStatusAction(id: string, to: string) {
  return adminAction(async (actor) => {
    if (!(BOOKING_STATUSES as readonly string[]).includes(to)) throw new AppError("Unknown status.", "VALIDATION");
    await changeBookingStatus(actor, id, to as BookingStatus);
  });
}
export async function bookingNoteAction(id: string, fd: FormData) {
  return adminAction(async (actor) => {
    await addBookingNote(actor, id, String(parseForm(fd, NOTE).note ?? ""));
    return { message: "Note added." };
  });
}

export async function assignBookingAction(id: string, userId: string) {
  return adminAction((a) => assignWork(a, "booking", id, userId || null));
}
