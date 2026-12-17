"use client";
import { usePathname } from "next/navigation";
import { createContext, useContext } from "react";
import { canWriteAt } from "@/lib/admin-sections";

/**
 * Hides or disables controls a role cannot use. Tidiness only: every service checks permission itself.
 * Outside the provider (tests, public pages) everything is shown.
 */
const Permissions = createContext<readonly string[] | null>(null);

export function AccessProvider({ permissions, children }: { permissions: readonly string[]; children: React.ReactNode }) {
  return <Permissions.Provider value={permissions}>{children}</Permissions.Provider>;
}
export function useCanWrite(): boolean {
  const permissions = useContext(Permissions);
  const path = usePathname();
  return permissions === null || canWriteAt(permissions, path ?? "");
}
export function WriteOnly({ children }: { children: React.ReactNode }) {
  return useCanWrite() ? <>{children}</> : null;
}
export function ReadOnlyGuard({ children }: { children: React.ReactNode }) {
  const canWrite = useCanWrite();
  return <fieldset disabled={!canWrite} className="min-w-0">{children}</fieldset>;
}
