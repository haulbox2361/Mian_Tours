"use server";
import { revalidatePath } from "next/cache";
import { adminAction } from "@/server/admin/guard";
import { setInternationalEnabled } from "@/server/admin/international-admin";
import { updateCompanySettings } from "@/server/admin/settings-admin";
import { parseForm } from "../_action-helpers";
import { settingsFields } from "./fields";

export async function saveSettingsAction(fd: FormData) {
  return adminAction(async (actor) => {
    await updateCompanySettings(actor, parseForm(fd, settingsFields));
    revalidatePath("/", "layout");
    return { message: "Settings saved. The website now shows them." };
  });
}

export async function setInternationalAction(enabled: boolean) {
  return adminAction(async (actor) => {
    await setInternationalEnabled(actor, enabled);
    revalidatePath("/", "layout");
  });
}
