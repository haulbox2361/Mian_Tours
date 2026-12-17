import { AppError } from "@/lib/errors";
import { hasPermission } from "@/lib/permissions";

/**
 * Who is performing an admin operation. Admin login (Part 09) builds this from the session;
 * every admin service checks it on the server, so permissions never depend on the front end.
 */
export type Actor = { id: string | null; label: string; permissions: readonly string[]; ip?: string | null };

export function requirePermission(actor: Actor, permission: string): void {
  if (!hasPermission(actor.permissions, permission)) {
    throw new AppError("You do not have permission to do this.", "FORBIDDEN");
  }
}
