"use client";
import { ReadOnlyGuard } from "./access";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AdminForm, type FormActionResult } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { Button } from "@/components/ui";
import type { FieldDef } from "@/lib/admin-form";
import type { ActionResult } from "@/lib/errors";

export type EditableImage = { id: string; url: string; altText: string | null; caption?: string | null };

const BASE_FIELDS: FieldDef[] = [
  { name: "url", label: "Image link", type: "url", required: true, placeholder: "https://…", hint: "A full https:// link. Photo upload arrives when image storage is connected.", wide: true },
  { name: "altText", label: "Short description (for screen readers)", type: "text", wide: true },
];
const CAPTION: FieldDef = { name: "caption", label: "Caption (optional)", type: "text", wide: true };

/**
 * Photo list for a record: add by link, remove, and move up or down. The first photo is the first one visitors see.
 * Every change goes through a server action that checks permissions again, so this component only drives the screen.
 */
function Editor({ images, add, remove, reorder, withCaption }: {
  images: EditableImage[];
  add: (fd: FormData) => Promise<FormActionResult>;
  remove: (imageId: string) => Promise<ActionResult<unknown>>;
  reorder: (orderedIds: string[]) => Promise<ActionResult<unknown>>;
  withCaption?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function move(index: number, by: -1 | 1) {
    const ids = images.map((i) => i.id);
    const target = index + by;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    setError(null);
    start(async () => {
      const res = await reorder(ids);
      if (!res.ok) setError(res.error); else router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {images.length === 0 ? <p className="text-sm text-muted">No photos yet.</p> : (
        <ol className="space-y-2" aria-label="Photos">
          {images.map((img, i) => (
            <li key={img.id} className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-surface p-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- admin preview of an external link */}
              <img src={img.url} alt={img.altText ?? ""} loading="lazy" className="size-16 shrink-0 rounded object-cover bg-surface-alt" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate font-medium">{i === 0 ? "Main photo" : `Photo ${i + 1}`}{img.altText ? ` · ${img.altText}` : ""}</p>
                <a href={img.url} target="_blank" rel="noreferrer noopener" className="block truncate text-muted hover:underline">{img.url}</a>
              </div>
              <div className="flex items-center gap-1">
                <Button size="sm" variant="secondary" disabled={pending || i === 0} aria-label={`Move photo ${i + 1} up`} onClick={() => move(i, -1)}>↑</Button>
                <Button size="sm" variant="secondary" disabled={pending || i === images.length - 1} aria-label={`Move photo ${i + 1} down`} onClick={() => move(i, 1)}>↓</Button>
                <ActionButton label="Remove" variant="ghost" confirm="Remove this photo?" action={() => remove(img.id)} />
              </div>
            </li>
          ))}
        </ol>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="rounded-md border border-dashed border-border p-4">
        <h3 className="mb-3 text-sm font-semibold">Add a photo</h3>
        <AdminForm fields={withCaption ? [...BASE_FIELDS, CAPTION] : BASE_FIELDS} action={add} submitLabel="Add photo" successMessage="Photo added." resetOnSuccess />
      </div>
    </div>
  );
}

export function ImageListEditor(props: React.ComponentProps<typeof Editor>) {
  return <ReadOnlyGuard><Editor {...props} /></ReadOnlyGuard>;
}
