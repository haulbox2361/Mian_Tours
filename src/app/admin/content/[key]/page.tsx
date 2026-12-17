import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { PageHeader } from "@/components/admin/page-header";
import { getContentBlockAdmin } from "@/server/admin/content-admin";
import { getAdminActor } from "@/server/admin/guard";
import { saveBlockAction } from "../actions";
import { listFields, pageFields } from "../fields";

export const metadata: Metadata = { title: "Edit content" };

export default async function BlockPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const block = await getContentBlockAdmin(await getAdminActor(), key);
  if (!block) notFound();
  const { row, def } = block;
  const items = (row?.data?.[def.kind] ?? []) as { title: string; text: string }[];
  return (
    <>
      <PageHeader title={def.label} description={row?.isSample ? "This is sample text. Replace it with your own before launch." : undefined} />
      <div className="max-w-4xl rounded-lg border border-border bg-surface p-5 sm:p-6">
        <AdminForm fields={def.kind === "page" ? pageFields : listFields} action={saveBlockAction.bind(null, key)} cancelHref="/admin/content"
          initial={{ title: row?.title ?? def.label, body: row?.body ?? "", lines: items.map((i) => `${i.title} | ${i.text}`).join("\n"), isPublished: row?.isPublished ?? false }} />
      </div>
    </>
  );
}
