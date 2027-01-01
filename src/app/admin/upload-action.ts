"use server";
import { AppError } from "@/lib/errors";
import { hasPermission } from "@/lib/permissions";
import { adminAction } from "@/server/admin/guard";

const WRITE = ["destinations:write", "hotels:write", "tours:write", "packages:write", "settings:write"];

export async function uploadPhotoAction(fd: FormData) {
  return adminAction(async (actor) => {
    if (!WRITE.some((p) => hasPermission(actor.permissions, p))) throw new AppError("Your role cannot upload photos.", "FORBIDDEN");
    const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new AppError("Photo storage is not set up yet.", "CONFLICT");
    const photo = fd.get("photo");
    if (!(photo instanceof Blob) || photo.type !== "image/jpeg" || photo.size > 900_000) {
      throw new AppError("This photo is too large or not a supported image.", "CONFLICT");
    }
    const name = `${crypto.randomUUID()}.jpg`;
    const res = await fetch(`${url}/storage/v1/object/media/${name}`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "image/jpeg" },
      body: photo,
    });
    if (!res.ok) throw new AppError("Supabase refused the upload. Check that the public bucket 'media' exists.", "CONFLICT");
    return `${url}/storage/v1/object/public/media/${name}`;
  });
}
