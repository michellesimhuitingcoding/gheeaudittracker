import type { Role } from "@/generated/prisma/enums";
import { isManagerOf } from "@/lib/clients/manager-of";
import { ADMIN_ROLES, isManagerRole, MANAGER_ROLES, AUDIT_ADMINISTRATIVE_ROLES } from "@/lib/roles";

// WORKFLOW.md §4 hourly rate visibility.
export const EDIT_HOURLY_RATES: readonly Role[] = [...AUDIT_ADMINISTRATIVE_ROLES, "MASTER_ADMIN"];
// Timecost (hours × rate) on jobs is for Managers and Partners only.
export const VIEW_TIMECOST: readonly Role[] = [...MANAGER_ROLES, "PARTNER"];
export const VIEW_HOURLY_RATES: readonly Role[] = [...EDIT_HOURLY_RATES, ...VIEW_TIMECOST];

// Managers and Partners see the rates of staff, but not one another's: only their own.
export function canSeeRate(viewer: { id: string; role: Role }, member: { id: string; role: Role }): boolean {
  if (EDIT_HOURLY_RATES.includes(viewer.role)) return true;
  return VIEW_TIMECOST.includes(viewer.role) && (member.id === viewer.id || !VIEW_TIMECOST.includes(member.role));
}

// Holidays are set on the Calendar by the Admin roles and Managers.
export const MANAGE_PUBLIC_HOLIDAYS: readonly Role[] = [...ADMIN_ROLES, ...MANAGER_ROLES];

// WORKFLOW.md §10: the client's Manager or Partner sets the job budget.
export function canSetJobBudget(
  viewer: { id: string; role: Role },
  client: { managerId: string | null; jointManagers?: { staffId: string }[]; partnerId: string | null },
): boolean {
  return (
    (isManagerRole(viewer.role) || viewer.role === "PARTNER") &&
    (isManagerOf(viewer.id, client) || client.partnerId === viewer.id)
  );
}
