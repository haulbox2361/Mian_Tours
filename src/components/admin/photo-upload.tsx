"use client";
import { useState } from "react";
import { uploadPhotoAction } from "@/app/admin/upload-action";

/** Shrinks the chosen photo in the browser, uploads it and puts its link into the field above. */
export function PhotoUpload({ field }: { field: string }) {
  const [status, setStatus] = useState("");

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const picker = e.currentTarget;
    const file = picker.files?.[0];
    const target = picker.form?.elements.namedItem(field);
    picker.value = "";
    if (!file || !(target instanceof HTMLInputElement)) return;
    setStatus("Uploading…");
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.8));
      if (!blob) throw new Error("no image");
      const fd = new FormData();
      fd.set("photo", blob, "photo.jpg");
      const res = await uploadPhotoAction(fd);
      if (!res.ok) return setStatus(res.error);
      target.value = res.data;
      setStatus("Uploaded. Now press the save button.");
    } catch {
      setStatus("Could not upload this file. Try a JPG or PNG photo.");
    }
  }

  return (
    <label className="mt-2 block text-sm font-medium">
      Or upload from your device
      <input type="file" accept="image/*" onChange={onChange} className="mt-1 block w-full text-sm text-muted" />
      <span role="status" className="block text-muted">{status}</span>
    </label>
  );
}
