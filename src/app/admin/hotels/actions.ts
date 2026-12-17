"use server";
import type { FieldDef } from "@/lib/admin-form";
import { adminAction } from "@/server/admin/guard";
import {
  addHotelImage, createHotelAdmin, createRoomType, deleteHotelAdmin, deleteRoomRate, deleteRoomType, removeHotelImage, reorderHotelImages,
  setHotelActive, setRoomAvailable, setRoomRate, updateHotelAdmin, updateRoomType,
} from "@/server/admin/hotels-admin";
import { dropEmptySlug, parseForm } from "../_action-helpers";
import { ROOM_FIELDS, hotelFields, rateFields } from "./fields";

const HOTEL = hotelFields({ destinations: [] });
const RATE = rateFields({ seasons: [], currencies: [] });
const IMAGE: FieldDef[] = [{ name: "url", label: "Image link", type: "url", required: true }, { name: "altText", label: "Description", type: "text" }];

export async function saveHotelAction(id: string | null, fd: FormData) {
  return adminAction(async (actor) => {
    const raw = parseForm(fd, HOTEL);
    if (id) { await updateHotelAdmin(actor, id, raw); return { redirectTo: `/admin/hotels/${id}`, message: "Hotel saved." }; }
    const h = await createHotelAdmin(actor, dropEmptySlug(raw));
    return { redirectTo: `/admin/hotels/${h.id}`, message: "Hotel created. Add room types and rates below." };
  });
}
export async function toggleHotelAction(id: string, active: boolean) { return adminAction((a) => setHotelActive(a, id, active).then(() => undefined)); }
export async function deleteHotelAction(id: string) { return adminAction(async (a) => { await deleteHotelAdmin(a, id); return { redirectTo: "/admin/hotels" }; }); }
export async function addHotelImageAction(id: string, fd: FormData) { return adminAction(async (a) => { await addHotelImage(a, id, parseForm(fd, IMAGE)); return { message: "Photo added." }; }); }
export async function removeHotelImageAction(id: string, imageId: string) { return adminAction((a) => removeHotelImage(a, id, imageId)); }
export async function reorderHotelImagesAction(id: string, ids: string[]) { return adminAction((a) => reorderHotelImages(a, id, ids)); }

export async function createRoomAction(hotelId: string, fd: FormData) {
  return adminAction(async (a) => {
    const room = await createRoomType(a, hotelId, parseForm(fd, ROOM_FIELDS));
    return { redirectTo: `/admin/hotels/${hotelId}/rooms/${room.id}`, message: "Room type added. Now set its nightly price." };
  });
}
export async function saveRoomAction(hotelId: string, roomId: string, fd: FormData) {
  return adminAction(async (a) => { await updateRoomType(a, hotelId, roomId, parseForm(fd, ROOM_FIELDS)); return { message: "Room type saved." }; });
}
export async function toggleRoomAction(hotelId: string, roomId: string, available: boolean) { return adminAction((a) => setRoomAvailable(a, hotelId, roomId, available).then(() => undefined)); }
export async function deleteRoomAction(hotelId: string, roomId: string) { return adminAction(async (a) => { await deleteRoomType(a, hotelId, roomId); return { redirectTo: `/admin/hotels/${hotelId}` }; }); }
export async function setRateAction(hotelId: string, roomId: string, fd: FormData) {
  return adminAction(async (a) => { await setRoomRate(a, hotelId, roomId, parseForm(fd, RATE)); return { message: "Rate saved." }; });
}
export async function deleteRateAction(hotelId: string, roomId: string, rateId: string) { return adminAction((a) => deleteRoomRate(a, hotelId, roomId, rateId)); }
