import { onServiceTeamWhere } from "@/lib/teams/service-team";
import type { Role, TimesheetCategory } from "@/generated/prisma/enums";
import { isManagerOf, managedBy } from "@/lib/clients/manager-of";
import { COUNT_CATEGORIES } from "@/lib/counts/kinds";
import { MANAGER_ROLES, OPERATIONAL_ROLES, AUDIT_ADMINISTRATIVE_ROLES } from "@/lib/roles";

export const CATEGORY_LABELS: Record<TimesheetCategory, string> = {
  WORK: "Work",
  STOCK_COUNT: "Stock count",
  CASH_COUNT: "Cash count",
  PPE_SIGHTING: "PPE sighting",
  OT: "Overtime",
  TRAINING_CPD: "Training/CPD",
  INTERNAL_AI_OPS: "Admin & Internal Ops",
  ADMIN_OT: "Admin overtime (no client)",
  ACCOUNTING: "Accounting (not used)",
};

// Categories that are not charged to a job.
export const NO_JOB_CATEGORIES: readonly TimesheetCategory[] = ["TRAINING_CPD", "INTERNAL_AI_OPS", "ADMIN_OT"];

// Categories charged to a job; these are limited to the person's own portfolio.
export const JOB_CATEGORIES: readonly TimesheetCategory[] = ["WORK", "OT", ...COUNT_CATEGORIES];

const ALL_CATEGORIES: readonly TimesheetCategory[] = ["WORK", "OT", ...COUNT_CATEGORIES, "INTERNAL_AI_OPS", "ADMIN_OT", "TRAINING_CPD"];

// Roles that keep a timesheet. Master Admin, the Audit Admin Assistant and the Secretarial roles do not.
// Everyone can view these timesheets only as the visibility table allows; only
// the owner can add, edit or remove their own entries.
export const TIMESHEET_ROLES: readonly Role[] = [
  ...OPERATIONAL_ROLES,
  ...MANAGER_ROLES,
  "PARTNER",
];

// Audit Administrative does accounting and admin work only, never audit or tax job time.
// Bookkeeping is outsourced and keeps no timesheet.
const AUDIT_ADMINISTRATIVE_CATEGORIES: readonly TimesheetCategory[] = ["INTERNAL_AI_OPS", "ADMIN_OT", "TRAINING_CPD"];

export function timesheetCategories(role: Role): readonly TimesheetCategory[] {
  if (role === "AUDIT_ADMINISTRATIVE") return AUDIT_ADMINISTRATIVE_CATEGORIES;
  return TIMESHEET_ROLES.includes(role) ? ALL_CATEGORIES : [];
}

export function canUseTimesheet(role: Role): boolean {
  return timesheetCategories(role).length > 0;
}

// Roles that may cover another team's file: they can tick "Include all firm jobs".
export const COVER_ROLES: readonly Role[] = [...MANAGER_ROLES, "PARTNER", "ADMIN", ...AUDIT_ADMINISTRATIVE_ROLES];

export const canCoverFirmJobs = (role: Role): boolean => COVER_ROLES.includes(role);

type ClientTeam = {
  partnerId: string | null;
  managerId: string | null;
  jointManagerIds?: string[];
  seniorId: string | null;
  assignedStaffIds: string[];
  signingPartnerIds?: string[];
};

// "Assigned" means named on the client: Partner, Signing Partner, Manager, Senior,
// or assisting staff (Juniors and others). Sourcing a client (owner) is not enough.
export function isAssignedToClient(staffId: string, client: ClientTeam): boolean {
  return (
    client.partnerId === staffId ||
    isManagerOf(staffId, client) ||
    client.seniorId === staffId ||
    client.assignedStaffIds.includes(staffId) ||
    Boolean(client.signingPartnerIds?.includes(staffId))
  );
}

// Prisma filter for the clients a person is assigned to.
export function assignedClientWhere(staffId: string) {
  return {
    OR: [
      { partnerId: staffId },
      managedBy(staffId),
      { seniorId: staffId },
      { assignedStaff: { some: { staffId } } },
      { signingPartners: { some: { partnerId: staffId } } },
      onServiceTeamWhere(staffId),
    ],
  };
}
