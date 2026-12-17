"use server";
import { adminAction } from "@/server/admin/guard";
import {
  createPackageAdmin, deletePackageAdmin, replacePackageItinerary, setPackageDestinations, setPackageFeatured, setPackagePublished, updatePackageAdmin,
} from "@/server/admin/packages-admin";
import { dropEmptySlug, parseForm } from "../_action-helpers";
import { packageFields } from "./fields";

const PARSE = packageFields({ currencies: [] });

export async function savePackageAction(id: string | null, fd: FormData) {
  return adminAction(async (actor) => {
    const raw = dropEmptySlug(parseForm(fd, PARSE));
    if (id) { await updatePackageAdmin(actor, id, raw); return { redirectTo: `/admin/packages/${id}`, message: "Package saved." }; }
    const p = await createPackageAdmin(actor, raw);
    return { redirectTo: `/admin/packages/${p.id}`, message: "Package created. Add destinations and an itinerary below." };
  });
}
export async function publishPackageAction(id: string, published: boolean) { return adminAction((a) => setPackagePublished(a, id, published).then(() => undefined)); }
export async function featurePackageAction(id: string, featured: boolean) { return adminAction((a) => setPackageFeatured(a, id, featured).then(() => undefined)); }
export async function deletePackageAction(id: string) { return adminAction(async (a) => { await deletePackageAdmin(a, id); return { redirectTo: "/admin/packages" }; }); }
/** Always the complete new ordered list: add, remove and move are built in the screen. */
export async function setPackageDestinationsAction(id: string, destinationIds: string[]) { return adminAction((a) => setPackageDestinations(a, id, destinationIds)); }
export async function packageItineraryAction(id: string, days: { dayNumber: number; title: string; description: string | null }[]) { return adminAction((a) => replacePackageItinerary(a, id, days)); }
