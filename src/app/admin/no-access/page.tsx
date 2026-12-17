import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/page-header";
import { ButtonLink } from "@/components/ui";
import { getAdminActor } from "@/server/admin/guard";

export const metadata: Metadata = { title: "No access" };

export default async function NoAccessPage() {
  await getAdminActor();
  return (
    <>
      <PageHeader title="You do not have access to this page" description="Your role does not include this area. If you need it, ask a Super Admin." />
      <ButtonLink href="/admin" variant="secondary">Back to the dashboard</ButtonLink>
    </>
  );
}
