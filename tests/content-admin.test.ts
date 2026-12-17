import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { faqs, websiteContent } from "@/db/schema";
import { ROLE_PERMISSIONS } from "@/lib/permissions";
import { deleteFaq, getContentBlockAdmin, saveContentBlock, saveFaq, saveTestimonial } from "@/server/admin/content-admin";
import { getContentBlock } from "@/server/public/content";

const manager = { id: null, label: "test", permissions: ROLE_PERMISSIONS.manager };
const staff = { id: null, label: "test", permissions: ROLE_PERMISSIONS.booking_staff };

describe("website content admin", () => {
  it("publishes a policy page to the public site and hides it again", async () => {
    await saveContentBlock(manager, "terms", { body: "First.\n\nSecond.", lines: [], isPublished: true });
    expect((await getContentBlock("terms"))?.body).toBe("First.\n\nSecond.");
    await saveContentBlock(manager, "terms", { body: "First.", lines: [], isPublished: false });
    expect(await getContentBlock("terms")).toBeNull();
    await db.delete(websiteContent).where(eq(websiteContent.key, "terms"));
  });
  it("turns lines into points, and rejects bad input", async () => {
    const before = await getContentBlockAdmin(manager, "why_choose_us");
    await saveContentBlock(manager, "why_choose_us", { lines: ["Local | We live here | really"], isPublished: true });
    expect((await getContentBlock("why_choose_us"))?.items).toEqual([{ title: "Local", text: "We live here | really" }]);
    await expect(saveContentBlock(manager, "why_choose_us", { lines: ["no separator"], isPublished: true })).rejects.toThrow();
    await expect(saveContentBlock(manager, "terms", { lines: [], isPublished: true })).rejects.toThrow();
    await expect(saveContentBlock(manager, "__proto__", { lines: [] })).rejects.toThrow();
    if (before?.row) await db.update(websiteContent).set(before.row).where(eq(websiteContent.key, "why_choose_us"));
  });
  it("adds and deletes a question", async () => {
    const id = await saveFaq(manager, null, { question: "Is this real?", answer: "Yes.", isPublished: false });
    const [row] = await db.select().from(faqs).where(eq(faqs.id, id));
    expect(row.isSample).toBe(false);
    await deleteFaq(manager, id);
    await expect(deleteFaq(manager, id)).rejects.toThrow();
  });
  it("refuses a role without content permission", async () => {
    await expect(saveContentBlock(staff, "terms", { body: "x", lines: [] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(saveFaq(staff, null, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(saveTestimonial(staff, null, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
