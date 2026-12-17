"use server";
import type { FieldDef } from "@/lib/admin-form";
import { AppError } from "@/lib/errors";
import { adminAction } from "@/server/admin/guard";
import {
  addTourImage, createTour, deleteTour, duplicateTour, removeTourImage, reorderTourImages, replaceItinerary, setTourFeatured, setTourPublished, setTourStatus, updateTour,
} from "@/server/admin/tours";
import { dropEmptySlug, parseForm } from "../_action-helpers";
import { tourFields, DUPLICATE_FIELDS } from "./fields";

// Field kinds are all that matter when reading the form; option lists are not needed here.
const PARSE = tourFields({ destinations: [], cities: [], packages: [], currencies: [], isNew: true });
const IMAGE_FIELDS: FieldDef[] = [
  { name: "url", label: "Image link", type: "url", required: true },
  { name: "altText", label: "Description", type: "text" },
];

export async function saveTourAction(id: string | null, fd: FormData) {
  return adminAction(async (actor) => {
    const raw = parseForm(fd, PARSE);
    if (id) {
      const tour = await updateTour(actor, id, dropEmptySlug(raw));
      return { redirectTo: `/admin/tours/${tour.id}`, message: "Tour saved." };
    }
    const tour = await createTour(actor, raw);
    return { redirectTo: `/admin/tours/${tour.id}`, message: "Tour created as a draft. Add the itinerary and photos, then publish." };
  });
}
export async function publishTourAction(id: string, published: boolean) { return adminAction((a) => setTourPublished(a, id, published).then(() => undefined)); }
export async function featureTourAction(id: string, featured: boolean) { return adminAction((a) => setTourFeatured(a, id, featured).then(() => undefined)); }
export async function statusTourAction(id: string, status: "draft" | "booking_open" | "departure_confirmed" | "cancelled" | "completed") {
  return adminAction((a) => setTourStatus(a, id, status).then(() => undefined));
}
export async function duplicateTourAction(id: string, fd: FormData) {
  return adminAction(async (actor) => {
    const raw = parseForm(fd, DUPLICATE_FIELDS);
    if (typeof raw.departureDate !== "string") throw new AppError("Choose the new departure date.", "VALIDATION", { departureDate: ["Required"] });
    const copy = await duplicateTour(actor, id, { departureDate: raw.departureDate, title: typeof raw.title === "string" ? raw.title : undefined });
    return { redirectTo: `/admin/tours/${copy.id}`, message: "Copied as a draft." };
  });
}
export async function deleteTourAction(id: string) {
  return adminAction(async (actor) => { await deleteTour(actor, id); return { redirectTo: "/admin/tours" }; });
}
export async function saveItineraryAction(id: string, days: { dayNumber: number; title: string; description: string | null }[]) {
  return adminAction((a) => replaceItinerary(a, id, days).then(() => undefined));
}
export async function addTourImageAction(id: string, fd: FormData) {
  return adminAction(async (actor) => { await addTourImage(actor, id, parseForm(fd, IMAGE_FIELDS) as { url: string; altText?: string | null }); return { message: "Photo added." }; });
}
export async function removeTourImageAction(id: string, imageId: string) { return adminAction((a) => removeTourImage(a, id, imageId)); }
export async function reorderTourImagesAction(id: string, ids: string[]) { return adminAction((a) => reorderTourImages(a, id, ids)); }
