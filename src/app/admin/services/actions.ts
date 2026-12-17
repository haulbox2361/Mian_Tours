"use server";
import { adminAction } from "@/server/admin/guard";
import { createServiceAdmin, deleteServiceAdmin, deleteServiceRate, setServiceActive, setServiceRate, updateServiceAdmin } from "@/server/admin/services-admin";
import { dropEmptySlug, parseForm } from "../_action-helpers";
import { serviceFields, serviceRateFields } from "./fields";

const SERVICE = serviceFields({ destinations: [] });
const RATE = serviceRateFields({ seasons: [], currencies: [] });

export async function saveServiceAction(id: string | null, fd: FormData) {
  return adminAction(async (actor) => {
    const raw = parseForm(fd, SERVICE);
    if (id) { await updateServiceAdmin(actor, id, raw); return { redirectTo: `/admin/services/${id}`, message: "Service saved." }; }
    const s = await createServiceAdmin(actor, dropEmptySlug(raw));
    return { redirectTo: `/admin/services/${s.id}`, message: "Service created. Set its price below." };
  });
}
export async function toggleServiceAction(id: string, active: boolean) { return adminAction((a) => setServiceActive(a, id, active).then(() => undefined)); }
export async function deleteServiceAction(id: string) { return adminAction(async (a) => { await deleteServiceAdmin(a, id); return { redirectTo: "/admin/services" }; }); }
export async function setServiceRateAction(id: string, fd: FormData) { return adminAction(async (a) => { await setServiceRate(a, id, parseForm(fd, RATE)); return { message: "Price saved." }; }); }
export async function deleteServiceRateAction(id: string, rateId: string) { return adminAction((a) => deleteServiceRate(a, id, rateId)); }
