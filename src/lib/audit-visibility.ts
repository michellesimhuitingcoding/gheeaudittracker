import type { Role } from "@/generated/prisma/enums";
import { AUDIT_ACTIONS, type AuditAction } from "@/lib/audit";
import { FULL_AUDIT_LOG } from "@/lib/roles";
import { BOOKKEEPING_AMOUNT_ROLES } from "@/lib/bookkeeping/roles";
import { VIEW_TIMECOST, canSeeRate } from "@/lib/timecost/permissions";

type Viewer = { id: string; role: Role };

// Entries about one person's own time, log-ins and password.
const PERSONAL = /^(TIMESHEET_|LOGIN_|PASSWORD_|STAFF_PASSWORD_)/;
export const PERSONAL_ACTIONS = (Object.keys(AUDIT_ACTIONS) as AuditAction[]).filter((action) => PERSONAL.test(action));

// Which entries the viewer may read: the where clause for the audit log query.
export function auditScope(viewer: Viewer) {
  if (FULL_AUDIT_LOG.includes(viewer.role)) return {};
  return { OR: [{ action: { notIn: PERSONAL_ACTIONS } }, { actorId: viewer.id }] };
}

// Takes money out of an entry's changes for anyone who may not see it. `subject` is the staff member
// the entry is about, for hourly rate changes.
export function visibleChanges(viewer: Viewer, changes: unknown, subject?: { id: string; role: Role }): unknown {
  if (typeof changes !== "object" || changes === null || Array.isArray(changes)) return changes;
  const budget = VIEW_TIMECOST.includes(viewer.role) || viewer.role === "MASTER_ADMIN";
  const rate = canSeeRate(viewer, subject ?? { id: "", role: "PARTNER" });
  // Bookkeeping amounts are for the people who handle or oversee them.
  const bookkeeping = BOOKKEEPING_AMOUNT_ROLES.includes(viewer.role);
  return Object.fromEntries(
    Object.entries(changes).filter(([key]) => (key === "hourlyRate" ? rate : key === "budgetCost" ? budget : key === "bookkeepingAmount" ? bookkeeping : true)),
  );
}
