import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { listTestimonialsAdmin } from "@/server/admin/content-admin";
import { getAdminActor } from "@/server/admin/guard";
import { deleteTestimonialAction, saveTestimonialAction } from "../../actions";
import { testimonialFields } from "../../fields";

export const metadata: Metadata = { title: "Edit testimonial" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rows = await listTestimonialsAdmin(await getAdminActor());
  const row = rows.find((r) => r.id === id);
  if (id !== "new" && !row) notFound();
  return (
    <>
      <PageHeader title={row ? "Edit testimonial" : "Add testimonial"} />
      <div className="max-w-4xl space-y-6 rounded-lg border border-border bg-surface p-5 sm:p-6">
        <AdminForm fields={testimonialFields} action={saveTestimonialAction.bind(null, row?.id ?? null)} cancelHref="/admin/content"
          initial={{ customerName: row?.customerName ?? "", location: row?.location ?? "", tourName: row?.tourName ?? "", body: row?.body ?? "", rating: String(row?.rating ?? 5), sortOrder: String(row?.sortOrder ?? 0), isFeatured: row?.isFeatured ?? false, isPublished: row?.isPublished ?? false }} />
        {row && <ActionButton variant="danger" label="Delete" confirm="Delete this testimonial?" action={deleteTestimonialAction.bind(null, row.id)} />}
      </div>
    </>
  );
}
