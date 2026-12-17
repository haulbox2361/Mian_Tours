"use server";
import type { FieldDef } from "@/lib/admin-form";
import { adminAction } from "@/server/admin/guard";
import {
  addDestinationImage, createDestinationAdmin, deleteActivity, deleteDestinationAdmin, removeDestinationImage, reorderDestinationImages,
  saveActivity, setActivityActive, setDestinationFeatured, setDestinationPublished, updateDestinationAdmin,
} from "@/server/admin/destinations-admin";
import { dropEmptySlug, parseForm } from "../_action-helpers";
import { ACTIVITY_FIELDS, destinationFields } from "./fields";

const PARSE = destinationFields({ countries: [], regions: [], cities: [] });
const IMAGE: FieldDef[] = [
  { name: "url", label: "Image link", type: "url", required: true },
  { name: "altText", label: "Description", type: "text" },
  { name: "caption", label: "Caption", type: "text" },
];

export async function saveDestinationAction(id: string | null, fd: FormData) {
  return adminAction(async (actor) => {
    const raw = parseForm(fd, PARSE);
    if (id) { await updateDestinationAdmin(actor, id, raw); return { redirectTo: `/admin/destinations/${id}`, message: "Destination saved." }; }
    const d = await createDestinationAdmin(actor, raw);
    return { redirectTo: `/admin/destinations/${d.id}`, message: "Destination created. Add gallery photos and activities below." };
  });
}
export async function publishDestinationAction(id: string, published: boolean) { return adminAction((a) => setDestinationPublished(a, id, published).then(() => undefined)); }
export async function featureDestinationAction(id: string, featured: boolean) { return adminAction((a) => setDestinationFeatured(a, id, featured).then(() => undefined)); }
export async function deleteDestinationAction(id: string) { return adminAction(async (a) => { await deleteDestinationAdmin(a, id); return { redirectTo: "/admin/destinations" }; }); }

export async function addDestinationImageAction(id: string, fd: FormData) { return adminAction(async (a) => { await addDestinationImage(a, id, parseForm(fd, IMAGE)); return { message: "Photo added." }; }); }
export async function removeDestinationImageAction(id: string, imageId: string) { return adminAction((a) => removeDestinationImage(a, id, imageId)); }
export async function reorderDestinationImagesAction(id: string, ids: string[]) { return adminAction((a) => reorderDestinationImages(a, id, ids)); }

export async function saveActivityAction(destinationId: string, activityId: string | null, fd: FormData) {
  return adminAction(async (a) => {
    await saveActivity(a, destinationId, activityId, dropEmptySlug(parseForm(fd, ACTIVITY_FIELDS)));
    return { redirectTo: `/admin/destinations/${destinationId}#activities`, message: activityId ? "Activity saved." : "Activity added." };
  });
}
export async function toggleActivityAction(destinationId: string, activityId: string, active: boolean) { return adminAction((a) => setActivityActive(a, destinationId, activityId, active).then(() => undefined)); }
export async function deleteActivityAction(destinationId: string, activityId: string) { return adminAction((a) => deleteActivity(a, destinationId, activityId)); }
