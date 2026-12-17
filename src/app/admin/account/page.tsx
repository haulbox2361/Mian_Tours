import type { Metadata } from "next";
import { ChangePasswordForm } from "@/components/admin/change-password-form";
import { PageHeader } from "@/components/admin/page-header";
import { getAdminActor } from "@/server/admin/guard";
import { changePasswordAction } from "./actions";

export const metadata: Metadata = { title: "My account" };

export default async function AccountPage() {
  const actor = await getAdminActor();
  return (
    <>
      <PageHeader title="My account" description={`Signed in as ${actor.label}.`} />
      <section aria-label="Change password" className="max-w-md rounded-lg border border-border bg-surface p-5 sm:p-6"><ChangePasswordForm action={changePasswordAction} /></section>
    </>
  );
}
