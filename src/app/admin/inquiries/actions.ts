"use server";
import { assignWork } from "@/server/admin/assignment";
import { AppError } from "@/lib/errors";
import { formToRaw } from "@/lib/admin-form";
import { isInquiryStatus } from "@/lib/inquiry-status";
import { adminAction } from "@/server/admin/guard";
import { changeInquiryStatus } from "@/server/admin/inquiries";
import { addInquiryNote } from "@/server/admin/inquiry-admin";
import { NOTE_FIELDS, STATUS_FIELDS } from "./fields";

export async function changeStatusAction(inquiryId: string, fd: FormData) {
  return adminAction(async (actor) => {
    const { raw } = formToRaw(fd, STATUS_FIELDS);
    const to = String(raw.status ?? "");
    if (!isInquiryStatus(to)) throw new AppError("Choose a status.", "VALIDATION", { status: ["Choose a status"] });
    const note = typeof raw.note === "string" ? raw.note : undefined;
    if (note && note.length > 2000) throw new AppError("Notes can be up to 2000 characters.", "VALIDATION", { note: ["Too long"] });
    await changeInquiryStatus(actor, inquiryId, to, { note });
    return { message: "Status updated." };
  });
}

export async function addNoteAction(inquiryId: string, fd: FormData) {
  return adminAction(async (actor) => {
    const { raw } = formToRaw(fd, NOTE_FIELDS);
    await addInquiryNote(actor, inquiryId, raw.note ?? "");
    return { message: "Note added." };
  });
}

export async function assignInquiryAction(id: string, userId: string) {
  return adminAction((a) => assignWork(a, "inquiry", id, userId || null));
}
