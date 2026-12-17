import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { listFaqsAdmin } from "@/server/admin/content-admin";
import { getAdminActor } from "@/server/admin/guard";
import { deleteFaqAction, saveFaqAction } from "../../actions";
import { faqFields } from "../../fields";

export const metadata: Metadata = { title: "Edit question" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rows = await listFaqsAdmin(await getAdminActor());
  const row = rows.find((r) => r.id === id);
  if (id !== "new" && !row) notFound();
  return (
    <>
      <PageHeader title={row ? "Edit question" : "Add question"} />
      <div className="max-w-4xl space-y-6 rounded-lg border border-border bg-surface p-5 sm:p-6">
        <AdminForm fields={faqFields} action={saveFaqAction.bind(null, row?.id ?? null)} cancelHref="/admin/content"
          initial={{ question: row?.question ?? "", answer: row?.answer ?? "", sortOrder: String(row?.sortOrder ?? 0), isPublished: row?.isPublished ?? false }} />
        {row && <ActionButton variant="danger" label="Delete" confirm="Delete this question?" action={deleteFaqAction.bind(null, row.id)} />}
      </div>
    </>
  );
}
