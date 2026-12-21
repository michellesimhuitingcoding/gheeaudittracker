import type { Role } from "@/generated/prisma/enums";
import { isManagerOf, type ClientManagers } from "@/lib/clients/manager-of";
import { isManagerRole, PIC_ROLES } from "@/lib/roles";

type Viewer = { id: string; role: Role };
export type CommercialTeam = ClientManagers & { seniorId?: string | null; assignedStaffIds?: string[] };

const FIRM_WIDE: readonly Role[] = ["PARTNER", "MASTER_ADMIN"];
const ADMIN_SIDE: readonly Role[] = ["ADMIN", "AUDIT_ADMINISTRATIVE", "AUDIT_ADMIN_ASSISTANT"];

const onTeam = (viewer: Viewer, team: CommercialTeam) => team.seniorId === viewer.id || (team.assignedStaffIds?.includes(viewer.id) ?? false);

// Annual sales: the client's own Juniors and Seniors (during Pre-Audit and after), its Managers, Partners and the Admin side.
export function canViewSales(viewer: Viewer, team: CommercialTeam): boolean {
  if (FIRM_WIDE.includes(viewer.role) || ADMIN_SIDE.includes(viewer.role)) return true;
  if (isManagerRole(viewer.role)) return isManagerOf(viewer.id, team);
  return PIC_ROLES.includes(viewer.role) && onTeam(viewer, team);
}

// Entering a Preliminary figure. Admin only reads.
export function canEnterSales(viewer: Viewer, team: CommercialTeam): boolean {
  if (viewer.role === "ADMIN") return false;
  return canViewSales(viewer, team);
}

// Marking Manager Confirmed or Finalised, and correcting a settled figure. This confirms financial information. It is not
// audit signing authority and gives no other right.
export function canConfirmSales(viewer: Viewer, team: CommercialTeam): boolean {
  if (FIRM_WIDE.includes(viewer.role)) return true;
  return isManagerRole(viewer.role) && isManagerOf(viewer.id, team);
}

// Agreed fees are never shown to Seniors, Juniors or Secretarial.
export function canViewFees(viewer: Viewer, team: CommercialTeam): boolean {
  if (FIRM_WIDE.includes(viewer.role) || ADMIN_SIDE.includes(viewer.role)) return true;
  return isManagerRole(viewer.role) && isManagerOf(viewer.id, team);
}

export function canReviseFees(viewer: Viewer, team: CommercialTeam): boolean {
  if (FIRM_WIDE.includes(viewer.role)) return true;
  return isManagerRole(viewer.role) && isManagerOf(viewer.id, team);
}

// For a list that covers many companies: the roles that may see any figure at all (each row is still checked).
export const mayListFees = (role: Role) => FIRM_WIDE.includes(role) || ADMIN_SIDE.includes(role) || isManagerRole(role);
