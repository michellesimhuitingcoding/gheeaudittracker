import type { Role, TimesheetCategory } from "@/generated/prisma/enums";
import { isManagerRole, isOperationalRole, MANAGER_ROLES, OPERATIONAL_ROLES } from "@/lib/roles";

export const CATEGORY_LABELS: Record<TimesheetCategory, string> = {
  WORK: "Work",
  OT: "Overtime",
  TRAINING_CPD: "Training/CPD",
  AI_INTERNAL: "AI & Internal Ops",
};

// Categories that are not charged to a job.
export const NO_JOB_CATEGORIES: readonly TimesheetCategory[] = ["TRAINING_CPD", "AI_INTERNAL"];

const ALL_CATEGORIES: readonly TimesheetCategory[] = ["WORK", "OT", "AI_INTERNAL", "TRAINING_CPD"];

// WORKFLOW.md §10: Junior, Senior and Manager log daily; Partner logs only OT;
// Admin, Audit Admin and Secretarial roles have no timesheet.
export function timesheetCategories(role: Role): readonly TimesheetCategory[] {
  if (isOperationalRole(role) || isManagerRole(role)) return ALL_CATEGORIES;
  if (role === "PARTNER") return ["OT"];
  return [];
}

export function canUseTimesheet(role: Role): boolean {
  return timesheetCategories(role).length > 0;
}

// Roles that keep a timesheet. Everyone can view these timesheets on the
// Timesheet page; only the owner can add, edit or remove their own entries.
export const TIMESHEET_ROLES: readonly Role[] = [...OPERATIONAL_ROLES, ...MANAGER_ROLES, "PARTNER"];
