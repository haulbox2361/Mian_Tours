"use server";
import { adminAction } from "@/server/admin/guard";
import { createPasswordLink, createUser, setUserActive, updateUser } from "@/server/admin/users-admin";
import { parseForm } from "../_action-helpers";
import { userFields } from "./fields";

export async function saveUserAction(id: string | null, fd: FormData) {
  return adminAction(async (actor) => {
    const raw = parseForm(fd, userFields);
    if (id) { await updateUser(actor, id, raw); return { message: "Account saved." }; }
    const user = await createUser(actor, raw);
    return { redirectTo: `/admin/users/${user.id}`, message: "Account created. Now create a password link." };
  });
}
export async function setUserActiveAction(id: string, active: boolean) { return adminAction((a) => setUserActive(a, id, active)); }
export async function createPasswordLinkAction(id: string) {
  return adminAction(async (a) => {
    const { token, expiresAt } = await createPasswordLink(a, id);
    // After the # so the token is never sent to a server in an address, and stays out of access logs.
    return { path: `/admin/reset-password#${token}`, expiresAt: expiresAt.toISOString() };
  });
}
