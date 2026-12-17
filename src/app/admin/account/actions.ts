"use server";
import { AppError } from "@/lib/errors";
import { adminAction, getCurrentUser } from "@/server/admin/guard";
import { changeOwnPassword } from "@/server/auth/change-password";

export async function changePasswordAction(fd: FormData) {
  return adminAction(async (actor) => {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Your session has ended. Sign in again.", "UNAUTHENTICATED");
    const text = (k: string) => { const v = fd.get(k); return typeof v === "string" ? v : ""; };
    await changeOwnPassword(actor, user.sessionId, { current: text("current"), next: text("next"), repeat: text("repeat") });
    return { message: "Password changed. Your other devices were signed out." };
  });
}
