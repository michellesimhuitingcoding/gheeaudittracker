import type { Role } from "@/generated/prisma/enums";
import { MANAGER_ROLES, OPERATIONAL_ROLES, isManagerRole, AUDIT_ADMINISTRATIVE_ROLES } from "@/lib/roles";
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

// Only the client's own Manager opens a tax job. (Form C after an audit and Form E still open by themselves.)
export const canCreateTaxJob = (viewer: Viewer, client: ClientTeam): boolean =>
  isManagerRole(viewer.role) && client.managerId === viewer.id;

// Who may archive a finished audit. (Recording documents received has its own wider rule in lib/jobs/documents.)
export const DOCS_RECEIVED_ROLES: readonly Role[] = ["ADMIN", "AUDIT_ADMIN_ASSISTANT", ...AUDIT_ADMINISTRATIVE_ROLES];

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

// Stages a form reaches once it has been submitted.
export const SUBMITTED_STAGES: readonly string[] = ["FILED", "PRINTING", "BILL", "DESPATCH", "DONE"];

// Only the Master Admin changes a tax due date (it also moves the MITRS date): on one job, or for every
// client at once in Settings when the government announces an extension.
export const canChangeDueDate = (role: Role): boolean => role === "MASTER_ADMIN";

// Who may correct a submission date: the client's Manager and Audit Admin.
export function canSetSubmittedDate(viewer: { id: string; role: Role }, client: { managerId: string | null }): boolean {
  if (viewer.role === "AUDIT_ADMIN_ASSISTANT" || AUDIT_ADMINISTRATIVE_ROLES.includes(viewer.role)) return true;
  return isManagerRole(viewer.role) && client.managerId === viewer.id;
}
