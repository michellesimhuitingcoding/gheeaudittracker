import { Role } from "@/generated/prisma/enums";

export const ROLE_LABELS: Record<Role, string> = {
  JUNIOR_1: "Junior 1",
  JUNIOR_2: "Junior 2",
  SENIOR_1: "Senior 1",
  SENIOR_2: "Senior 2",
  ASSISTANT_MANAGER: "Assistant Manager",
  MANAGER: "Manager",
  SENIOR_MANAGER: "Senior Manager",
  PARTNER: "Partner",
  ADMIN: "Admin",
  AUDIT_ADMINISTRATIVE: "Audit Administrative",
  AUDIT_ADMIN_ASSISTANT: "Audit Administrative Assistant",
  SECRETARIAL: "Secretarial",
  SECRETARIAL_ASSISTANT: "Secretarial Assistant",
  MASTER_ADMIN: "Master Admin",
  ACCOUNT_ASSISTANT: "Account Assistant",
};

export const ROLES = Object.values(Role);

// WORKFLOW.md §4: grades that share one set of permissions.
export const JUNIOR_ROLES: readonly Role[] = ["JUNIOR_1", "JUNIOR_2", "ACCOUNT_ASSISTANT"];
export const SENIOR_ROLES: readonly Role[] = ["SENIOR_1", "SENIOR_2"];
// Who may be the person in charge of a client.
export const PIC_ROLES: readonly Role[] = [...JUNIOR_ROLES, ...SENIOR_ROLES];
// Audit Administrative heads the Audit Admin Assistants.
export const AUDIT_ADMINISTRATIVE_ROLES: readonly Role[] = ["AUDIT_ADMINISTRATIVE"];
export const OPERATIONAL_ROLES: readonly Role[] = [...JUNIOR_ROLES, ...SENIOR_ROLES, "AUDIT_ADMINISTRATIVE"];

export const MANAGER_ROLES: readonly Role[] = ["ASSISTANT_MANAGER", "MANAGER", "SENIOR_MANAGER"];

export const isSecretarialRole = (role: Role) => role === "SECRETARIAL" || role === "SECRETARIAL_ASSISTANT";
export const isOperationalRole = (role: Role) => OPERATIONAL_ROLES.includes(role);
export const isManagerRole = (role: Role) => MANAGER_ROLES.includes(role);

// The firm's four "Admin" roles.
export const ADMIN_ROLES: readonly Role[] = ["ADMIN", ...AUDIT_ADMINISTRATIVE_ROLES, "AUDIT_ADMIN_ASSISTANT", "MASTER_ADMIN"];

// Managers see the dashboards for their own clients; Partners see the whole firm.
export const isLeadershipRole = (role: Role) => isManagerRole(role) || role === "PARTNER";

// Everyone opens the audit log. These roles see every entry; for the others, other people's
// timesheet, log-in and password entries are left out (lib/audit-visibility).
export const FULL_AUDIT_LOG: readonly Role[] = [
  "MASTER_ADMIN",
  "PARTNER",
  ...MANAGER_ROLES,
  ...SENIOR_ROLES,
  ...AUDIT_ADMINISTRATIVE_ROLES,
  "AUDIT_ADMIN_ASSISTANT",
];
