"use server";
import { revalidatePath } from "next/cache";
import { adminAction } from "@/server/admin/guard";
import { saveCountry } from "@/server/admin/international-admin";
import { addCity, addRegion, setDepartureCity } from "@/server/admin/money-places-admin";
import { parseForm } from "../../_action-helpers";
import { countryFields } from "./fields";
import { cityFields, regionFields } from "./places";

export async function saveCountryAction(id: string | null, fd: FormData) {
  return adminAction(async (actor) => {
    await saveCountry(actor, id, parseForm(fd, countryFields));
    revalidatePath("/", "layout");
    return id ? { message: "Country saved." } : { redirectTo: "/admin/settings/countries", message: "Country added." };
  });
}

export async function addRegionAction(countryId: string, fd: FormData) {
  return adminAction(async (a) => { await addRegion(a, countryId, parseForm(fd, regionFields)); return { message: "Region added." }; });
}
export async function addCityAction(countryId: string, fd: FormData) {
  return adminAction(async (a) => { await addCity(a, countryId, parseForm(fd, cityFields([]))); revalidatePath("/", "layout"); return { message: "City added." }; });
}
export async function setDepartureCityAction(cityId: string, departure: boolean) {
  return adminAction(async (a) => { await setDepartureCity(a, cityId, departure); revalidatePath("/", "layout"); });
}
