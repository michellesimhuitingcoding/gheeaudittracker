import type { Role } from "@/generated/prisma/enums";
import { CLIENT_INTAKE_ROLES, canViewClient } from "@/lib/clients/permissions";
import { MANAGER_ROLES, OPERATIONAL_ROLES, isManagerRole } from "@/lib/roles";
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

// Marking a tax job's documents received: the same people who record documents received on audit jobs.
export const DOCS_RECEIVED_ROLES: readonly Role[] = ["ADMIN", "AUDIT_ADMIN_ASSISTANT", "AUDIT_ADMIN_MANAGER"];
export const canMarkTaxDocsReceived = (role: Role): boolean => DOCS_RECEIVED_ROLES.includes(role);

// Form E fields on the client: the client's team, Admin and Master Admin, and any Manager.
export const canSetFormEFields = (viewer: Viewer, client: ClientTeam): boolean =>
  viewer.role === "ADMIN" ||
  viewer.role === "MASTER_ADMIN" ||
  isManagerRole(viewer.role) ||
  isAssignedToClient(viewer.id, client);

// Opening the year's Form E jobs for every client we file for.
export const canOpenFormEJobs = (role: Role): boolean =>
  role === "ADMIN" || role === "MASTER_ADMIN" || role === "PARTNER" || isManagerRole(role);

// Setting the date of a CP204 revise-or-not reminder and recording the client's answer: staff,
// the two audit admin roles and the managers.
export const REVISION_ROLES: readonly Role[] = [
  ...OPERATIONAL_ROLES,
  ...MANAGER_ROLES,
  "AUDIT_ADMIN_ASSISTANT",
  "AUDIT_ADMIN_MANAGER",
];
export const canAnswerRevision = (role: Role): boolean => REVISION_ROLES.includes(role);
