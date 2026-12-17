"use server";
import { adminAction } from "@/server/admin/guard";
import { deleteFaq, deleteTestimonial, saveContentBlock, saveFaq, saveTestimonial } from "@/server/admin/content-admin";
import { CONTENT_BLOCKS, isContentKey } from "@/lib/content-blocks";
import { parseForm } from "../_action-helpers";
import { faqFields, listFields, pageFields, testimonialFields } from "./fields";

export async function saveBlockAction(key: string, fd: FormData) {
  return adminAction(async (actor) => {
    const fields = isContentKey(key) && CONTENT_BLOCKS[key].kind !== "page" ? listFields : pageFields;
    await saveContentBlock(actor, key, parseForm(fd, fields));
    return { redirectTo: `/admin/content/${key}`, message: "Saved." };
  });
}
export async function saveFaqAction(id: string | null, fd: FormData) {
  return adminAction(async (actor) => ({ redirectTo: `/admin/content/faqs/${await saveFaq(actor, id, parseForm(fd, faqFields))}`, message: "Saved." }));
}
export async function saveTestimonialAction(id: string | null, fd: FormData) {
  return adminAction(async (actor) => ({ redirectTo: `/admin/content/testimonials/${await saveTestimonial(actor, id, parseForm(fd, testimonialFields))}`, message: "Saved." }));
}
export async function deleteFaqAction(id: string) { return adminAction(async (a) => { await deleteFaq(a, id); return { redirectTo: "/admin/content" }; }); }
export async function deleteTestimonialAction(id: string) { return adminAction(async (a) => { await deleteTestimonial(a, id); return { redirectTo: "/admin/content" }; }); }
