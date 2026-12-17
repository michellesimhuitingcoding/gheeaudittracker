import type { Role } from "@/generated/prisma/enums";
import { JUNIOR_ROLES, SENIOR_ROLES, AUDIT_ADMINISTRATIVE_ROLES } from "@/lib/roles";

type Person = { id: string; role: Role };

// Who may read whose timesheet (hours and what they did, never rates or costs).
// Nobody edits another person's entries.
const SEES_EVERYONE: readonly Role[] = ["PARTNER", ...AUDIT_ADMINISTRATIVE_ROLES, "MASTER_ADMIN"];

const SEES_BELOW: Partial<Record<Role, readonly Role[]>> = {
  SENIOR_1: [...JUNIOR_ROLES, ...SENIOR_ROLES],
  SENIOR_2: [...JUNIOR_ROLES, ...SENIOR_ROLES],
  ASSISTANT_MANAGER: [...JUNIOR_ROLES, ...SENIOR_ROLES, ...AUDIT_ADMINISTRATIVE_ROLES],
  MANAGER: [...JUNIOR_ROLES, ...SENIOR_ROLES, ...AUDIT_ADMINISTRATIVE_ROLES],
  SENIOR_MANAGER: [...JUNIOR_ROLES, ...SENIOR_ROLES, ...AUDIT_ADMINISTRATIVE_ROLES],
};

export const canViewTimesheetOf = (viewer: Person, subject: Person): boolean =>
  viewer.id === subject.id ||
  SEES_EVERYONE.includes(viewer.role) ||
  Boolean(SEES_BELOW[viewer.role]?.includes(subject.role));

// True if the role may read anyone's timesheet but its own.
export const canViewOthersTimesheets = (role: Role): boolean =>
  SEES_EVERYONE.includes(role) || role in SEES_BELOW;

