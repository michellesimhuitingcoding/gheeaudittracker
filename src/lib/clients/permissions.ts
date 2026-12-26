import { onServiceTeamWhere } from "@/lib/teams/service-team";
import type { Role } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import type { AuditStage } from "@/generated/prisma/enums";
import { isManagerOf, managedBy } from "@/lib/clients/manager-of";
import { isManagerRole, isOperationalRole, isSecretarialRole, AUDIT_ADMINISTRATIVE_ROLES } from "@/lib/roles";

// Audit Administrative and its assistant keep the client data. Master Admin can change everything.
// Admin sees every client but changes only the payment status.
export const CLIENT_INTAKE_ROLES: readonly Role[] = [
  "AUDIT_ADMIN_ASSISTANT",
  ...AUDIT_ADMINISTRATIVE_ROLES,
  "MASTER_ADMIN",
];

// Who may add a new client.
export const CLIENT_CREATE_ROLES: readonly Role[] = ["AUDIT_ADMIN_ASSISTANT", ...AUDIT_ADMINISTRATIVE_ROLES, "MASTER_ADMIN"];

// Only these roles move a client to another Manager or Partner. Audit Administrative and its assistant fill them in.
export const CHANGE_CLIENT_LEADS_ROLES: readonly Role[] = ["MASTER_ADMIN", "PARTNER", "AUDIT_ADMIN_ASSISTANT", ...AUDIT_ADMINISTRATIVE_ROLES];

// Who sourced a client is filled in by the people who keep the client data.
export const CLIENT_OWNER_ROLES: readonly Role[] = ["AUDIT_ADMIN_ASSISTANT", ...AUDIT_ADMINISTRATIVE_ROLES, "MASTER_ADMIN"];
export const PAYMENT_STATUS_ROLES: readonly Role[] = ["ADMIN", "MASTER_ADMIN"];

// Roles that see every client (Partners can narrow to "My Clients").
const SEE_ALL_CLIENTS: readonly Role[] = [...CLIENT_INTAKE_ROLES, "ADMIN", "PARTNER"];

// Secretarial read every company's details, but work only on audit jobs from Final review onwards
// and on strike off and winding up cases. Everything else of a company stays out of their sight.
export const SECRETARIAL_JOB_STAGES: readonly AuditStage[] = ["FINAL_REVIEW", "FINALISATION", "PRINTING", "BILL", "DESPATCH"];

export const secretarialSeesJob = (stage: AuditStage | null): boolean => stage !== null && SECRETARIAL_JOB_STAGES.includes(stage);

export const secretarialClientWhere: Prisma.ClientWhereInput = {
  OR: [{ auditJobs: { some: { stage: { in: [...SECRETARIAL_JOB_STAGES] } } } }, { closureCase: { is: { withdrawnAt: null } } }],
};

// The Master Listing is how Secretarial see every portfolio they serve: Sdn Bhd companies that have the Secretarial service with us.
export const secretarialListingWhere: Prisma.ClientWhereInput = { entityType: "SDN_BHD", services: { has: "SECRETARIAL" } };

// Audit jobs a little before Final review. Secretarial see these on the Jobs page, read only, as a heads-up
// so they can plan the MBRS and get ready to acknowledge the report and the XBRL.
export const SECRETARIAL_HEADS_UP_STAGES: readonly AuditStage[] = ["PARTNER_REVIEW", "CLEAR_REVIEW"];

// Whether the viewer may read a company's jobs, notes, payment and progress, not just its details.
export const seesCompanyWork = (viewer: Viewer): boolean => !isSecretarialRole(viewer.role);

type Viewer = { id: string; role: Role };
type ClientPeople = { ownerId: string | null; managerId: string | null; partnerId: string | null; jointManagerIds?: string[] };
type ClientTeam = ClientPeople & { seniorId: string | null; assignedStaffIds: string[] };

const isOnTeam = (viewer: Viewer, client: ClientTeam) =>
  client.seniorId === viewer.id || client.assignedStaffIds.includes(viewer.id);

export function canCreateClient(viewer: Viewer): boolean {
  return CLIENT_CREATE_ROLES.includes(viewer.role);
}

// Everyone sees every client in the master listing. Editing is for intake roles,
// Partners (any client) and Managers (clients they manage or sourced).
export function canEditClient(viewer: Viewer, client: ClientPeople): boolean {
  if (CLIENT_INTAKE_ROLES.includes(viewer.role) || viewer.role === "PARTNER") return true;
  return isManagerRole(viewer.role) && (isManagerOf(viewer.id, client) || client.ownerId === viewer.id);
}

export function canChangeClientLeads(viewer: Viewer): boolean {
  return CHANGE_CLIENT_LEADS_ROLES.includes(viewer.role);
}

// Everyone sees every client in full, read-only. canViewClient is the test for
// working on a client: its jobs, notes and time.
export function canViewClient(viewer: Viewer, client: ClientTeam): boolean {
  if (SEE_ALL_CLIENTS.includes(viewer.role)) return true;
  if (isManagerRole(viewer.role)) return isManagerOf(viewer.id, client) || client.ownerId === viewer.id;
  if (isOperationalRole(viewer.role)) return isOnTeam(viewer, client);
  return false;
}

// The company's identity and contact details: the same people who add clients. Everyone else reads them.
export function canEditIdentity(viewer: Viewer): boolean {
  return CLIENT_CREATE_ROLES.includes(viewer.role);
}

export function canChangeOwner(viewer: Viewer): boolean {
  return CLIENT_OWNER_ROLES.includes(viewer.role);
}

export function canChangePaymentStatus(viewer: Viewer): boolean {
  return PAYMENT_STATUS_ROLES.includes(viewer.role);
}

// Prisma filter for the clients a viewer may list, or null if none.
// `mine` narrows a Partner to clients they partner or sourced.
export function clientListFilter(viewer: Viewer, options: { mine?: boolean } = {}): Prisma.ClientWhereInput | null {
  if (viewer.role === "PARTNER" && options.mine) {
    // A Partner who is the Partner of a separate Audit or Tax team is part of that company's portfolio too.
    return { OR: [{ partnerId: viewer.id }, { ownerId: viewer.id }, onServiceTeamWhere(viewer.id)] };
  }
  if (SEE_ALL_CLIENTS.includes(viewer.role)) return {};
  if (isSecretarialRole(viewer.role)) return secretarialClientWhere;
  if (isManagerRole(viewer.role)) return { OR: [managedBy(viewer.id), { ownerId: viewer.id }, onServiceTeamWhere(viewer.id)] };
  if (isOperationalRole(viewer.role)) {
    return { OR: [{ seniorId: viewer.id }, { assignedStaff: { some: { staffId: viewer.id } } }, onServiceTeamWhere(viewer.id)] };
  }
  return null;
}
