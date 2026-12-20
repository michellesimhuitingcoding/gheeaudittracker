import type { Role, TimesheetLock } from "@/generated/prisma/enums";
import { isManagerOf } from "@/lib/clients/manager-of";
import { isManagerRole } from "@/lib/roles";

// WORKFLOW.md §10 timesheet lock: Open → Reviewed → Billed, one way only.
export const LOCK_LABELS: Record<TimesheetLock, string> = {
  OPEN: "Open",
  REVIEWED: "Reviewed",
  BILLED: "Billed",
};

type Viewer = { id: string; role: Role };
type ClientPeople = { managerId: string | null; jointManagerIds?: string[]; partnerId: string | null };

function isClientManagerOrPartner(viewer: Viewer, client: ClientPeople): boolean {
  return (
    (isManagerRole(viewer.role) || viewer.role === "PARTNER") &&
    (isManagerOf(viewer.id, client) || client.partnerId === viewer.id)
  );
}

// Who has Budget & billing in the menu. Each company is still checked against its own Manager and Partner.
// The Master Admin reads every company that has a bill, like Admin, and changes nothing.
export const canViewBilling = (role: Role): boolean => isManagerRole(role) || role === "PARTNER" || role === "ADMIN" || role === "MASTER_ADMIN";
export const seesEveryBill = (role: Role): boolean => role === "ADMIN" || role === "MASTER_ADMIN";

// Reviewed: the client's Manager or Partner. Billed: they or any Admin.
export function canAdvanceLock(viewer: Viewer, client: ClientPeople, to: TimesheetLock): boolean {
  if (to === "REVIEWED") return isClientManagerOrPartner(viewer, client);
  if (to === "BILLED") return viewer.role === "ADMIN" || isClientManagerOrPartner(viewer, client);
  return false;
}
