import type { Role } from "@/generated/prisma/enums";
import { CLIENT_INTAKE_ROLES, canViewClient } from "@/lib/clients/permissions";
import { isManagerRole } from "@/lib/roles";
import { isAssignedToClient } from "@/lib/timesheet/permissions";

type Viewer = { id: string; role: Role };
type ClientTeam = {
  ownerId: string;
  managerId: string | null;
  partnerId: string | null;
  seniorId: string | null;
  assignedStaffIds: string[];
  signingPartnerIds?: string[];
};

// Anyone who works on the client, and the intake roles, may open a tax job for it.
export const canCreateTaxJob = (viewer: Viewer, client: ClientTeam): boolean =>
  CLIENT_INTAKE_ROLES.includes(viewer.role) || canViewClient(viewer, client);

// Only Master Admin and Admin change a due date (a wrong calculation, or a government notice).
export const DUE_DATE_ROLES: readonly Role[] = ["MASTER_ADMIN", "ADMIN"];
export const canEditDueDate = (role: Role): boolean => DUE_DATE_ROLES.includes(role);

// Form E fields on the client: the client's team, Admin and Master Admin, and any Manager.
export const canSetFormEFields = (viewer: Viewer, client: ClientTeam): boolean =>
  viewer.role === "ADMIN" ||
  viewer.role === "MASTER_ADMIN" ||
  isManagerRole(viewer.role) ||
  isAssignedToClient(viewer.id, client);

// Opening the year's Form E jobs for every client we file for.
export const canOpenFormEJobs = (role: Role): boolean =>
  role === "ADMIN" || role === "MASTER_ADMIN" || role === "PARTNER" || isManagerRole(role);
