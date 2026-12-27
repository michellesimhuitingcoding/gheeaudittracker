import type { AuditStage, Role, TaxForm, TaxStage } from "@/generated/prisma/enums";
import { STUCK_AFTER_DAYS } from "@/lib/jobs/board";
import { CLOSING_STAGES, stageLabel, stageWorker } from "@/lib/jobs/stages";
import { MANAGER_ROLES } from "@/lib/roles";
import { CLOSING_TAX_STAGES, daysUntil } from "@/lib/tax/forms";
import { taxFormName } from "@/lib/tax/summary";

// Who may open the portfolio monitor: managers (their own clients), Partners, Admin and Master Admin.
export const MONITOR_ROLES: readonly Role[] = [...MANAGER_ROLES, "PARTNER", "ADMIN", "MASTER_ADMIN"];
export const canViewMonitor = (role: Role) => MONITOR_ROLES.includes(role);

export type Flag = "red" | "amber" | "green";
export const FLAG_RANK: Record<Flag, number> = { red: 2, amber: 1, green: 0 };
export const FLAG_LABELS: Record<Flag, string> = { red: "Needs attention", amber: "Watch", green: "On track" };

// The thresholds the flags use, in days.
export const AMBER_QUIET_DAYS = 8; // an audit with no stage move for this long turns amber
export const RED_TAX_DAYS = 14; // a tax form due within this many days is red
export const AMBER_TAX_DAYS = 30; // and within this many is amber

export type AuditItem = {
  // At Printing and billing: which of the two are already done.
  printed?: boolean;
  billed?: boolean;
  stage: AuditStage | null;
  daysInStage: number;
  preAuditDeadline: string | null;
  // The Partner has handed this job's pre-audit approval to the Manager.
  delegated?: boolean;
  // The Pre-Audit's own state, when the job is at Pre-audit and has one: it decides who acts next.
  preAudit?: PreAuditWait | null;
};
// quietDays is set when the job has had no activity for long enough to flag (see taxQuietDays).
export type TaxItem = {
  form: TaxForm;
  title: string;
  stage: TaxStage;
  dueDate: string | null;
  quietDays?: number | null;
  printed?: boolean;
  billed?: boolean;
};

// Stages before work starts, where a pre-audit deadline still matters.
const BEFORE_FIELDWORK: readonly (AuditStage | null)[] = [null, "DOCUMENTS_RECEIVED", "PRE_AUDIT", "READY"];

const worse = (a: Flag, b: Flag): Flag => (FLAG_RANK[a] >= FLAG_RANK[b] ? a : b);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export type Assessment = {
  flag: Flag;
  reasons: string[];
  overdue: boolean;
  // Not statutory: the firm's own Pre-Audit deadline has passed.
  preAuditLate?: boolean;
  backlog?: boolean;
  unopened?: boolean;
  // Past the lodgement date with no lodgement recorded: to be checked, not counted as confirmed overdue.
  verify?: boolean;
  due30: boolean;
  stuck: boolean;
  // The audit is in its closing steps: printing and billing.
  closing: boolean;
};

const fresh = (): Assessment => ({ flag: "green", reasons: [], overdue: false, due30: false, stuck: false, closing: false });

export function assessAudit(item: AuditItem | null, today: string): Assessment {
  if (!item) return fresh();
  const out: Assessment = fresh();
  if (item.stage && CLOSING_STAGES.includes(item.stage)) out.closing = true;
  // A complete audit is not chased.
  if (item.stage === "DESPATCH") return out;
  if (item.preAuditDeadline && BEFORE_FIELDWORK.includes(item.stage)) {
    const days = daysUntil(item.preAuditDeadline, today);
    if (days < 0) {
      out.flag = "red";
      out.preAuditLate = true;
      out.reasons.push(`Pre-audit deadline passed ${plural(-days, "day")} ago`);
    }
  }
  if (item.daysInStage > STUCK_AFTER_DAYS) {
    out.flag = "red";
    out.stuck = true;
    out.reasons.push(`Audit stuck ${plural(item.daysInStage, "day")} at ${stageLabel(item.stage)}`);
  } else if (item.daysInStage >= AMBER_QUIET_DAYS) {
    out.flag = worse(out.flag, "amber");
    out.reasons.push(`No audit update for ${plural(item.daysInStage, "day")}`);
  }
  return out;
}

// Open tax jobs only; a job that is already Filed is not chased.
export function assessTax(items: readonly TaxItem[], today: string): Assessment {
  const out: Assessment = fresh();
  for (const item of items) {
    if (CLOSING_TAX_STAGES.includes(item.stage)) out.closing = true;
    // Once filed, the job is no longer chased for its due date.
    if (item.stage === "FILED" || item.stage === "DONE" || CLOSING_TAX_STAGES.includes(item.stage) || !item.dueDate) continue;
    const days = daysUntil(item.dueDate, today);
    const name = taxFormName(item);
    if (item.quietDays) {
      out.flag = worse(out.flag, "amber");
      out.reasons.push(`${name}: no activity for ${plural(item.quietDays, "day")}`);
    }
    if (days < 0) {
      out.flag = "red";
      out.overdue = true;
      out.reasons.push(`${name} overdue ${plural(-days, "day")}`);
    } else if (days <= AMBER_TAX_DAYS) {
      out.due30 = true;
      out.flag = worse(out.flag, days <= RED_TAX_DAYS ? "red" : "amber");
      out.reasons.push(`${name} due in ${plural(days, "day")}`);
    }
  }
  return out;
}

export function assess(audit: AuditItem | null, tax: readonly TaxItem[], today: string): Assessment {
  const a = assessAudit(audit, today);
  const t = assessTax(tax, today);
  return {
    flag: worse(a.flag, t.flag),
    reasons: [...t.reasons, ...a.reasons],
    overdue: a.overdue || t.overdue,
    due30: a.due30 || t.due30,
    preAuditLate: a.preAuditLate,
    stuck: a.stuck || t.stuck,
    closing: a.closing || t.closing,
  };
}

export type PeriodUrgency = { label: string; overdue: boolean };

// Adds every older open period and every step still owed after filing to a company's urgency, so the flag never rests on the
// newest job alone. An older period still open is amber; red once its own due date has passed. A step owed after filing
// (MBRS after the audit, MITRS after Form C or PT) is amber and is also kept apart, so it can be shown on its own line.
export function withPeriodUrgency(base: Assessment, backlog: readonly PeriodUrgency[], afterFiling: readonly string[], late: readonly string[] = [], verify: readonly string[] = []): Assessment & { afterFiling: string[] } {
  const out = { ...base, backlog: backlog.length > 0, reasons: [...base.reasons], afterFiling: [...afterFiling] };
  // The latest ended period past its lodgement date.
  for (const label of late) {
    out.flag = "red";
    out.overdue = true;
    out.reasons.push(`${label}: past its due date`);
  }
  for (const period of backlog) {
    out.flag = worse(out.flag, period.overdue ? "red" : "amber");
    if (period.overdue) out.overdue = true;
    out.reasons.push(`${period.label}: older period still open${period.overdue ? ", past its due date" : ""}`);
  }
  for (const label of verify) {
    out.flag = worse(out.flag, "amber");
    out.verify = true;
    out.reasons.push(`${label}: lodgement not recorded, please verify`);
  }
  if (afterFiling.length > 0) out.flag = worse(out.flag, "amber");
  return out;
}

type People = {
  managerId: string | null;
  jointManagerIds?: string[];
  partnerId: string | null;
  seniorId: string | null;
  signingPartnerIds: string[];
  assignedStaffIds: string[];
};

export type Waiting = "Staff" | "Manager" | "Partner" | "Client" | "Admin" | "Audit Admin" | "Audit Admin and Admin";

const managersOf = (people: People): string[] => [people.managerId, ...(people.jointManagerIds ?? [])].filter((id): id is string => Boolean(id));
const staffOf = (people: People) => (people.seniorId ? [people.seniorId] : people.assignedStaffIds);

// Which of printing and billing are still to do at Printing and billing (both, if not known).
type ClosingDone = { printed: boolean; billed: boolean };
function closingWaiting(done: ClosingDone | undefined): { who: Waiting; ids: string[] } {
  const printing = !done?.printed;
  const billing = !done?.billed;
  return { who: printing && billing ? "Audit Admin and Admin" : printing ? "Audit Admin" : "Admin", ids: [] };
}

export type PreAuditWait = { state: "DRAFT" | "SUBMITTED" | "SENT_TO_PARTNER" | "APPROVED"; delegatedToId: string | null; delegatedVersion: number | null; currentNumber: number; submitterIds: string[]; preparerIds: string[] };

// Who acts next on a Pre-Audit: the preparers while it is a draft, the Manager once submitted, then the signing Partner, or the one named Manager.
export function preAuditWaiting(preAudit: PreAuditWait, people: People): { who: Waiting; ids: string[]; exact: true } {
  if (preAudit.state === "SUBMITTED") return { who: "Manager", ids: managersOf(people), exact: true };
  if (preAudit.state === "SENT_TO_PARTNER") {
    if (preAudit.delegatedToId && preAudit.delegatedVersion === preAudit.currentNumber) return { who: "Manager", ids: [preAudit.delegatedToId], exact: true };
    return { who: "Partner", ids: [people.partnerId, ...people.signingPartnerIds].filter((id): id is string => Boolean(id)), exact: true };
  }
  return { who: "Staff", ids: preAudit.preparerIds, exact: true };
}

export function auditWaiting(stage: AuditStage | null, people: People, delegated = false, closing?: ClosingDone, preAudit?: PreAuditWait | null): { who: Waiting; ids: string[]; exact?: boolean } {
  if (stage === "PRINTING") return closingWaiting(closing);
  if (stage === "PRE_AUDIT" && preAudit) return preAuditWaiting(preAudit, people);
  // No Pre-Audit form yet: the team has to prepare it before any Partner or Manager can decide anything.
  if (stage === "PRE_AUDIT" && !delegated) return { who: "Staff", ids: staffOf(people) };
  const worker = stageWorker(stage);
  if (stage === "PRE_AUDIT" && delegated) {
    return { who: "Manager", ids: managersOf(people) };
  }
  if (worker === "MANAGER") return { who: "Manager", ids: managersOf(people) };
  if (worker === "PARTNER") {
    return { who: "Partner", ids: [people.partnerId, ...people.signingPartnerIds].filter((id): id is string => Boolean(id)) };
  }
  if (worker === "ADMIN") return { who: "Admin", ids: [] };
  return { who: "Staff", ids: staffOf(people) };
}

export function taxWaiting(stage: TaxStage, people: People, closing?: ClosingDone): { who: Waiting; ids: string[] } {
  if (stage === "MANAGER_REVIEW" || stage === "FINALISATION") return { who: "Manager", ids: managersOf(people) };
  if (stage === "PARTNER_REVIEW") {
    return { who: "Partner", ids: [people.partnerId, ...people.signingPartnerIds].filter((id): id is string => Boolean(id)) };
  }
  if (stage === "PRINTING") return closingWaiting(closing);
  if (stage === "BILL") return { who: "Admin", ids: [] };
  if (stage === "CLIENT_OK") return { who: "Client", ids: [] };
  return { who: "Staff", ids: staffOf(people) };
}

export function waitingText(audit: AuditItem | null, tax: readonly TaxItem[], people: People): string {
  const parts: string[] = [];
  if (audit) parts.push(`Audit: ${auditWaiting(audit.stage, people, audit.delegated, { printed: audit.printed ?? false, billed: audit.billed ?? false }, audit.preAudit).who}`);
  const open = tax.filter((item) => item.stage !== "DONE");
  if (open.length > 0) {
    const first = [...open].sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"))[0];
    parts.push(`Tax: ${taxWaiting(first.stage, people, { printed: first.printed ?? false, billed: first.billed ?? false }).who}`);
  }
  return parts.join(" · ") || "—";
}

export const MONITOR_FILTERS = ["all", "overdue", "verify", "preaudit", "backlog", "unopened", "due30", "stuck", "closing"] as const;
export type MonitorFilter = (typeof MONITOR_FILTERS)[number];

export const MONITOR_FILTER_LABELS: Record<MonitorFilter, string> = {
  all: "All clients",
  overdue: "Overdue (statutory)",
  verify: "Lodgement to verify",
  preaudit: "Pre-Audit late",
  backlog: "Backlog",
  unopened: "Job not opened",
  due30: "Tax due in 30 days",
  stuck: "Audit stuck",
  closing: "Printing and billing",
};

export function parseMonitorFilter(value: string | undefined): MonitorFilter {
  return (MONITOR_FILTERS as readonly string[]).includes(value ?? "") ? (value as MonitorFilter) : "all";
}

type Matchable = Pick<Assessment, "overdue" | "due30" | "stuck" | "closing" | "preAuditLate" | "backlog" | "unopened" | "verify">;

export function matchesMonitorFilter(filter: MonitorFilter, row: Matchable): boolean {
  if (filter === "overdue") return row.overdue;
  if (filter === "verify") return row.verify === true;
  if (filter === "preaudit") return row.preAuditLate === true;
  if (filter === "backlog") return row.backlog === true;
  if (filter === "unopened") return row.unopened === true;
  if (filter === "due30") return row.due30;
  if (filter === "stuck") return row.stuck;
  if (filter === "closing") return row.closing;
  return true;
}

// Worst first, then the soonest tax due, then the longest quiet audit, then A to Z.
export function byUrgency(
  a: { flag: Flag; nextDue: string | null; daysInStage: number; name: string },
  b: { flag: Flag; nextDue: string | null; daysInStage: number; name: string },
): number {
  return (
    FLAG_RANK[b.flag] - FLAG_RANK[a.flag] ||
    (a.nextDue ?? "9999").localeCompare(b.nextDue ?? "9999") ||
    b.daysInStage - a.daysInStage ||
    a.name.localeCompare(b.name, "en", { sensitivity: "base" })
  );
}
