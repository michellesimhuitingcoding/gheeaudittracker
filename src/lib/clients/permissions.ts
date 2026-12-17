import type { Role } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { isManagerRole, isOperationalRole, AUDIT_ADMINISTRATIVE_ROLES } from "@/lib/roles";

// WORKFLOW.md §4: intake is done by Audit Admin and Admin.
export const CLIENT_INTAKE_ROLES: readonly Role[] = [
  "AUDIT_ADMIN_ASSISTANT",
  ...AUDIT_ADMINISTRATIVE_ROLES,
  "ADMIN",
  "MASTER_ADMIN",
];

// Who may add a new client.
export const CLIENT_CREATE_ROLES: readonly Role[] = ["AUDIT_ADMIN_ASSISTANT", ...AUDIT_ADMINISTRATIVE_ROLES, "MASTER_ADMIN"];

// WORKFLOW.md §4: only these roles move a client to another Manager or Partner.
export const CHANGE_CLIENT_LEADS_ROLES: readonly Role[] = ["ADMIN", "MASTER_ADMIN", "PARTNER", ...AUDIT_ADMINISTRATIVE_ROLES];

// WORKFLOW.md §4: Admin sets the owner and handles payments.
export const CLIENT_OWNER_ROLES: readonly Role[] = ["ADMIN", "MASTER_ADMIN"];
export const PAYMENT_STATUS_ROLES: readonly Role[] = ["ADMIN", "MASTER_ADMIN"];

// Roles that see every client (Partners can narrow to "My Clients").
const SEE_ALL_CLIENTS: readonly Role[] = [
  ...CLIENT_INTAKE_ROLES,
  "PARTNER",
  "SECRETARIAL",
  "SECRETARIAL_ASSISTANT",
];

type Viewer = { id: string; role: Role };
type ClientPeople = { ownerId: string; managerId: string | null; partnerId: string | null };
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
  return isManagerRole(viewer.role) && (client.managerId === viewer.id || client.ownerId === viewer.id);
}

export function canChangeClientLeads(viewer: Viewer): boolean {
  return CHANGE_CLIENT_LEADS_ROLES.includes(viewer.role);
}

// Everyone sees every client in full, read-only. canViewClient is the test for
// working on a client: its jobs, notes and time.
export function canViewClient(viewer: Viewer, client: ClientTeam): boolean {
  if (SEE_ALL_CLIENTS.includes(viewer.role)) return true;
  if (isManagerRole(viewer.role)) return client.managerId === viewer.id || client.ownerId === viewer.id;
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
    return { OR: [{ partnerId: viewer.id }, { ownerId: viewer.id }] };
  }
  if (SEE_ALL_CLIENTS.includes(viewer.role)) return {};
  if (isManagerRole(viewer.role)) return { OR: [{ managerId: viewer.id }, { ownerId: viewer.id }] };
  if (isOperationalRole(viewer.role)) {
    return { OR: [{ seniorId: viewer.id }, { assignedStaff: { some: { staffId: viewer.id } } }] };
  }
  return null;
}
