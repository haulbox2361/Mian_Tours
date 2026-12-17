import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/admin-form";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { PasswordLink } from "@/components/admin/password-link";
import { requirePermission } from "@/server/admin/actor";
import { getAdminActor } from "@/server/admin/guard";
import { getUser } from "@/server/admin/users-admin";
import { RESET_LINK_HOURS } from "@/server/auth/reset-tokens";
import { createPasswordLinkAction, saveUserAction, setUserActiveAction } from "../actions";
import { userFields } from "../fields";

export const metadata: Metadata = { title: "Staff account" };
const card = "mb-8 max-w-3xl rounded-lg border border-border bg-surface p-5 sm:p-6";

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getAdminActor();
  if (id === "new") {
    requirePermission(actor, "admin_users:write");
    return (
      <>
        <PageHeader title="Add account" description="After saving, create a password link and send it to the person." />
        <div className={card}><AdminForm fields={userFields} initial={{ role: "booking_staff" }} action={saveUserAction.bind(null, null)} cancelHref="/admin/users" submitLabel="Create account" /></div>
      </>
    );
  }
  const user = await getUser(actor, id);
  if (!user) notFound();
  const self = user.id === actor.id;
  return (
    <>
      <PageHeader title={user.fullName} description={user.email} />
      <section aria-label="Details" className={card}>
        <AdminForm key={`${user.fullName}|${user.email}|${user.role}`} fields={userFields} initial={{ fullName: user.fullName, email: user.email, role: user.role }} action={saveUserAction.bind(null, user.id)} />
      </section>
      {self ? <p className="text-sm text-muted">This is your account. Change your password under “My account”. Another Super Admin can change your role.</p> : (
        <>
          <section aria-labelledby="pw-h" className={card}>
            <h2 id="pw-h" className="mb-1 text-lg font-semibold">Password</h2>
            <p className="mb-4 text-sm text-muted">For a new person or a forgotten password.</p>
            {user.isActive ? <PasswordLink action={createPasswordLinkAction.bind(null, user.id)} hours={RESET_LINK_HOURS} /> : <p className="text-sm">Reactivate the account to create a link.</p>}
          </section>
          <section aria-labelledby="access-h" className={card}>
            <h2 id="access-h" className="mb-1 text-lg font-semibold">Access</h2>
            <p className="mb-4 text-sm text-muted">{user.isActive ? "Deactivating signs this person out immediately." : "This account cannot sign in."}</p>
            <ActionButton label={user.isActive ? "Deactivate" : "Reactivate"} variant={user.isActive ? "danger" : "secondary"} confirm={user.isActive ? "Deactivate this account?" : undefined} action={setUserActiveAction.bind(null, user.id, !user.isActive)} />
          </section>
        </>
      )}
    </>
  );
}
