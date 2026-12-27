import type { Prisma } from "@/generated/prisma/client";

export const AUDIT_ACTIONS = {
  STAFF_CREATED: "Added staff",
  STAFF_UPDATED: "Changed staff details",
  STAFF_DEACTIVATED: "Deactivated staff",
  STAFF_AWAY_SET: "Marked staff away",
  STAFF_AWAY_CLEARED: "Cleared away dates",
  STAFF_REACTIVATED: "Reactivated staff",
  STAFF_PASSWORD_RESET: "Reset staff password",
  STAFF_PASSWORD_RESET_BY_LINK: "Reset own password by email link",
  STAFF_PASSWORD_CHANGED: "Changed own password",
  PASSWORD_RESET_REQUESTED: "Asked Master Admin for a password reset",
  STAFF_LAST_DAY_SET: "Recorded last day",
  STAFF_LAST_DAY_CLEARED: "Cleared last day",
  CLIENT_CREATED: "Added client",
  CLIENT_UPDATED: "Changed client details",
  JOINT_MANAGER_ADDED: "Added a joint Manager",
  JOINT_MANAGER_ENDED: "Ended a joint Manager",
  JOINT_MANAGER_ACCEPTED: "A joint Manager accepted a company's job for a period",
  JOINT_MANAGER_DECLINED: "A joint Manager declined a company's job for a period",
  EXTERNAL_AUDITOR_ADDED: "Added external auditor",
  EXTERNAL_AUDITOR_UPDATED: "Changed external auditor",
  EXTERNAL_AUDITOR_REMOVED: "Removed external auditor",
  AUDIT_FIRM_ADDED: "Added audit firm",
  AUDIT_FIRM_UPDATED: "Renamed audit firm",
  AUDIT_FIRM_HIDDEN: "Hid audit firm",
  AUDIT_FIRM_SHOWN: "Restored audit firm",
  AUDIT_JOB_CREATED: "Created audit job",
  AUDIT_STAGE_CHANGED: "Moved audit stage",
  AUDIT_JOB_DESPATCHED: "Recorded audit report despatch",
  TAX_JOB_DESPATCHED: "Recorded tax report despatch",
  AUDIT_JOB_NO_DESPATCH: "Recorded: no need to despatch (audit)",
  TAX_JOB_NO_DESPATCH: "Recorded: no need to despatch (tax)",
  AUDIT_REPORT_ACKNOWLEDGED: "Recorded audit report and XBRL acknowledged",
  AUDIT_MBRS_SUBMITTED: "Recorded MBRS submitted",
  AUDIT_QUERY_RAISED: "Raised a Partner query",
  AUDIT_QUERY_ANSWERED: "Answered a Partner query",
  AUDIT_QUERY_CLOSED: "Closed a Partner query",
  AUDIT_XBRL_GENERATED: "Recorded XBRL generated",
  TAX_MITRS_UPLOADED: "Recorded MITRS submitted",
  TAX_SUBMISSION_DATE_SET: "Set tax submission date",
  TAX_PAID_DATE_SET: "Set tax paid date",
  TAX_EXTENSION_SET: "Set tax due date extension",
  TAX_EXTENSION_REMOVED: "Removed tax due date extension",
  AUDIT_ARCHIVED: "Archived the audit",
  SETTINGS_CHANGED: "Changed settings",
  BACKUP_CREATED: "Made a database backup",
  BACKUP_RESTORE_TESTED: "Tested restoring a backup",
  BACKUP_RESTORED: "Restored the database from a backup",
  AUDIT_DOCUMENT_ADDED: "Recorded a document received",
  AUDIT_DOCUMENT_REMOVED: "Removed a document received entry",
  PRE_AUDIT_DELEGATED: "Handed pre-audit approval to the Manager",
  PRE_AUDIT_STARTED: "Pre-Audit form opened",
  PRE_AUDIT_UPDATE_REQUESTED: "Pre-Audit update asked for",
  LODGEMENT_RECORDED: "Historical lodgement recorded",
  LODGEMENT_CORRECTED: "Historical lodgement corrected",
  LODGEMENT_WITHDRAWN: "Historical lodgement withdrawn",
  PRE_AUDIT_SUBMITTED: "Pre-Audit submitted for Manager review",
  PRE_AUDIT_RETURNED_TO_PIC: "Pre-Audit returned to the person in charge",
  PRE_AUDIT_SENT_TO_PARTNER: "Pre-Audit sent to the Partner",
  PRE_AUDIT_RETURNED_TO_MANAGER: "Pre-Audit returned to the Manager",
  PRE_AUDIT_APPROVED: "Pre-Audit approved and job moved to Ready",
  PRE_AUDIT_DEADLINE_CONFIRMED: "Set pre-audit deadline",
  TAX_JOB_CREATED: "Created tax job",
  TAX_BASIS_CONFIRMED: "Confirmed tax basis period",
  TAX_FORM_C_EARLY_OPENED: "Started Form C early (provisional)",
  TAX_FORM_C_RECONCILED: "Reconciled Form C to the final audit",
  TAX_STAGE_CHANGED: "Moved tax stage",
  TAX_DUE_DATE_CHANGED: "Changed tax due date",
  TAX_JOB_UPDATED: "Changed tax job details",
  FORM_E_FIELDS_CHANGED: "Changed Form E details",
  TAX_DOCUMENT_ADDED: "Recorded a tax document received",
  TAX_DOCUMENT_REMOVED: "Removed a tax document entry",
  SALES_RECORDED: "Recorded annual sales",
  PERIODS_PINNED: "Kept existing jobs on their old period dates before a year end change",
  PERIOD_CONFIRMED: "Confirmed a financial period date",
  PERIOD_TEAM_RECORDED: "Recorded the team of unfinished periods before a team change",
  PERIOD_ACCESS_SYNCED: "Kept or ended access for staff working an older unfinished period",
  JOB_PLAN_SAVED: "Saved the team planned for a company's next period",
  JOB_PLAN_WITHDRAWN: "Withdrew a planned team (an earlier plan or the standing team takes over)",
  JOB_PLAN_READY: "Marked a planned team ready for rollover",
  JOB_PLAN_ACTIVATED: "A planned team was used to open a period",
  RESIGNATION_HANDOVER: "Moved a leaving staff member's place on a company to a chosen replacement",
  SERVICE_TEAM_SET: "Set a separate Audit or Tax team for a company",
  SERVICE_TEAM_CLEARED: "Returned an Audit or Tax service to the shared team",
  OT_CLAIM_CHECKED: "Checked a staff member's logged overtime hours against their manual claim",
  ROLLOVER_RUN: "Automatic rollover run (sandbox)",
  ROLLOVER_OPENED: "Rollover opened a period's job",
  ROLLOVER_SUPPRESSED: "Switched automatic opening off or on for one year end",
  PERIOD_CORRECTED: "Corrected a financial period date",
  FEE_REVISED: "Recorded an agreed annual fee",
  REMARK_REQUESTED: "Asked for an update",
  REMARK_ADDED: "Wrote a remark",
  TAX_DOCS_RECEIVED: "Marked tax documents received",
  TAX_JOB_BUDGET_CHANGED: "Changed tax job budget",
  CLOSURE_OPENED: "Opened strike off / winding up case",
  CLOSURE_UPDATED: "Changed strike off / winding up details",
  CLOSURE_WITHDRAWN: "Withdrew strike off / winding up",
  CLOSURE_STAGE_CHANGED: "Moved strike off / winding up stage",
  CP204_REMINDER_ANSWERED: "Answered CP204 revise reminder",
  CP204_REMINDER_DATE_CHANGED: "Changed CP204 reminder date",
  TIMESHEET_ENTRY_ADDED: "Logged time",
  TIMESHEET_ENTRY_UPDATED: "Changed logged time",
  TIMESHEET_ENTRY_REMOVED: "Removed logged time",
  TIMESHEET_REVIEWED: "Marked timesheet reviewed",
  TIMESHEET_BILLED: "Marked timesheet billed",
  TIMESHEET_LOCKED_TO_DATE: "Locked time up to a day",
  TIMESHEET_UNLOCKED: "Unlocked time",
  TIMESHEET_SENT_TO_BILL: "Sent the bill figure to Admin",
  TIMESHEET_TIME_BILLED: "Marked the bill figure billed",
  JOB_CHECKED_IN: "Checked in to job",
  INTERNAL_NOTE_ADDED: "Added internal note",
  HOURLY_RATE_CHANGED: "Changed hourly rate",
  JOB_BUDGET_CHANGED: "Changed job budget",
  SSM_EXTENSION_SET: "Recorded SSM extension",
  SSM_EXTENSION_REMOVED: "Removed SSM extension",
  PRE_AUDIT_EXTENSION_REQUESTED: "Asked for pre-audit extension",
  PRE_AUDIT_EXTENSION_APPROVED: "Approved pre-audit extension",
  PRE_AUDIT_EXTENSION_REFUSED: "Refused pre-audit extension",
  CLIENT_COUNTS_CHANGED: "Changed stock count",
  AUDIT_JOB_COUNTS_CHANGED: "Changed the counts a job needs",
  JOB_OPENING_UNDONE: "Undid a job opening",
  BOOKKEEPER_CHANGED: "Changed who does the bookkeeping",
  BOOKKEEPING_BILL_ADDED: "Recorded a bookkeeping bill",
  BOOKKEEPING_BILL_UPDATED: "Changed a bookkeeping bill",
  BOOKKEEPING_BILL_REMOVED: "Removed a bookkeeping bill",
  NOTICE_POSTED: "Posted a notice",
  PILOT_MODE_CHANGED: "Switched pilot feedback on or off",
  PILOT_FEEDBACK_UPDATED: "Updated pilot feedback status",
  NOTICE_REMOVED: "Removed a notice",
  AUDIT_COUNT_DONE: "Recorded a count",
  FIRM_DEADLINE_ADDED: "Added firm deadline",
  FIRM_DEADLINE_REMOVED: "Removed firm deadline",
  PUBLIC_HOLIDAY_ADDED: "Added public holiday",
  PUBLIC_HOLIDAY_REMOVED: "Removed public holiday",
  LEAVE_ADDED: "Recorded leave",
  LEAVE_REMOVED: "Removed leave",
  LOGIN_SUCCEEDED: "Logged in",
  LOGIN_FAILED: "Failed login",
  ACCOUNT_LOCKED: "Account locked after wrong passwords",
  ACCOUNT_UNLOCKED: "Unlocked an account",
} as const;

export type AuditAction = keyof typeof AUDIT_ACTIONS;

export function isAuditAction(value: unknown): value is AuditAction {
  return typeof value === "string" && Object.hasOwn(AUDIT_ACTIONS, value);
}

export type FieldChanges = Record<string, { from: unknown; to: unknown }>;

// Fields that differ between before and after, limited to `fields`.
export function diffFields<T extends object>(before: T, after: Partial<T>, fields: readonly (keyof T)[]): FieldChanges {
  const changes: FieldChanges = {};
  for (const field of fields) {
    if (!(field in after)) continue;
    if (before[field] !== after[field]) {
      changes[String(field)] = { from: before[field], to: after[field] };
    }
  }
  return changes;
}

type AuditWriter = Pick<Prisma.TransactionClient, "auditLog">;

export function recordAudit(
  client: AuditWriter,
  entry: {
    action: AuditAction;
    actorId?: string | null;
    entityType?: string;
    entityId?: string;
    // Plain values only (strings, numbers, booleans, null).
    changes?: Record<string, unknown>;
    detail?: string;
  },
) {
  const { changes, ...rest } = entry;
  return client.auditLog.create({
    data: { ...rest, changes: changes as Prisma.InputJsonValue | undefined },
  });
}
