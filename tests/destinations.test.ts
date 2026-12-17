import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db, sql as pg } from "@/db/client";
import { countries } from "@/db/schema";
import { AppError, toResult } from "@/lib/errors";
import {
  createDestination, deleteDestination, getDestinationBySlug, listDestinations, updateDestination,
} from "@/server/destinations";

afterAll(async () => { await pg.end(); });

const slug = `crud-test-${Date.now()}`;

async function pkId() {
  const [c] = await db.select().from(countries).where(eq(countries.isoCode, "PK"));
  return c.id;
}

describe("destination CRUD against real PostgreSQL", () => {
  let id = "";

  it("creates", async () => {
    const row = await createDestination({ slug, name: "CRUD Test", countryId: await pkId(), attractions: ["A", "B"], isPublished: true });
    id = row.id;
    expect(row.slug).toBe(slug);
    expect(row.attractions).toEqual(["A", "B"]);
    expect(row.isSample).toBe(false);
  });

  it("reads (by slug and in list)", async () => {
    expect((await getDestinationBySlug(slug))?.id).toBe(id);
    expect((await listDestinations({ publishedOnly: true })).some((d) => d.id === id)).toBe(true);
  });

  it("updates", async () => {
    const row = await updateDestination(id, { name: "CRUD Test Updated", summary: "Changed" });
    expect(row.name).toBe("CRUD Test Updated");
    expect((await getDestinationBySlug(slug))?.summary).toBe("Changed");
  });

  it("rejects duplicate slug with a friendly conflict error", async () => {
    await expect(createDestination({ slug, name: "Dup", countryId: await pkId() })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("rejects invalid input with field errors", async () => {
    const err = await createDestination({ slug: "Bad Slug!", name: "x", countryId: "nope" }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(Object.keys(err.fieldErrors)).toEqual(expect.arrayContaining(["slug", "name", "countryId"]));
  });

  it("toResult never leaks unexpected errors", async () => {
    const r = await toResult(async () => { throw new Error("secret connection string"); });
    expect(r).toMatchObject({ ok: false, code: "INTERNAL" });
    expect(JSON.stringify(r)).not.toContain("secret");
  });

  it("soft deletes and hides from reads", async () => {
    await deleteDestination(id);
    expect(await getDestinationBySlug(slug)).toBeNull();
    expect((await listDestinations()).some((d) => d.id === id)).toBe(false);
    await expect(deleteDestination(id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(updateDestination(id, { name: "zzz" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
