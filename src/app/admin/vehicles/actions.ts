"use server";
import { adminAction } from "@/server/admin/guard";
import { createVehicleAdmin, deleteVehicleAdmin, deleteVehicleRate, saveVehicleRate, setVehicleFlag, updateVehicleAdmin } from "@/server/admin/vehicles-admin";
import { dropEmptySlug, parseForm } from "../_action-helpers";
import { VEHICLE_FIELDS, vehicleRateFields } from "./fields";

const RATE = vehicleRateFields({ seasons: [], currencies: [], destinations: [] });

export async function saveVehicleAction(id: string | null, fd: FormData) {
  return adminAction(async (actor) => {
    const raw = parseForm(fd, VEHICLE_FIELDS);
    if (id) { await updateVehicleAdmin(actor, id, raw); return { redirectTo: `/admin/vehicles/${id}`, message: "Vehicle saved." }; }
    const v = await createVehicleAdmin(actor, dropEmptySlug(raw));
    return { redirectTo: `/admin/vehicles/${v.id}`, message: "Vehicle created. Add its rates below." };
  });
}
export async function toggleVehicleAction(id: string, flag: "isActive" | "isAvailable", value: boolean) { return adminAction((a) => setVehicleFlag(a, id, flag, value).then(() => undefined)); }
export async function deleteVehicleAction(id: string) { return adminAction(async (a) => { await deleteVehicleAdmin(a, id); return { redirectTo: "/admin/vehicles" }; }); }
export async function saveVehicleRateAction(vehicleId: string, rateId: string | null, fd: FormData) {
  return adminAction(async (a) => {
    await saveVehicleRate(a, vehicleId, rateId, parseForm(fd, RATE));
    return { redirectTo: `/admin/vehicles/${vehicleId}#rates`, message: rateId ? "Rate saved." : "Rate added." };
  });
}
export async function deleteVehicleRateAction(vehicleId: string, rateId: string) { return adminAction((a) => deleteVehicleRate(a, vehicleId, rateId)); }
