import type { AuditStage, NotificationKind, Role, TaxStage } from "@/generated/prisma/enums";
import { stageWorker } from "@/lib/jobs/stages";
import { isOperationalRole } from "@/lib/roles";
import { DEFAULT_SETTINGS } from "@/lib/settings/schema";

export type NotificationTab = "ACTION_REQUIRED" | "FYI";

export const TAB_LABELS: Record<NotificationTab, string> = {
  ACTION_REQUIRED: "Action Required",
  FYI: "FYI",
};

export const KINDS_BY_TAB: Record<NotificationTab, NotificationKind[]> = {
  ACTION_REQUIRED: ["YOUR_TURN", "NO_UPDATE_MANAGER", "NO_UPDATE_PARTNER", "NO_UPDATE_STAFF", "DESPATCH_CHECK", "DOCS_RECEIVED", "MANAGER_REVIEW", "PARTNER_REVIEW", "DEADLINE_WEEK", "DEADLINE_DAY", "DEADLINE_OVERDUE", "PARTNER_QUERY", "QUERY_ANSWERED", "XBRL_WAITING", "EXTENSION_REQUESTED", "REMARK_REQUESTED", "TIME_TO_BILL", "JOINT_MANAGER_DECLINED"],
  FYI: ["STAGE_CHANGED", "JOB_ASSIGNED", "AWAY_CONFLICT", "EXTENSION_DECIDED", "REMARK_ADDED", "NOTE_ADDED", "OUTSTANDING_BILL", "MBRS_SUBMITTED", "REPORT_ACKNOWLEDGED"],
};

// The heading of a popup.
export const KIND_TITLES: Record<NotificationKind, string> = {
  YOUR_TURN: "Your turn",
  NO_UPDATE_MANAGER: "No update",
  NO_UPDATE_PARTNER: "No update",
  NO_UPDATE_STAFF: "No activity",
  DESPATCH_CHECK: "Despatch not confirmed",
  STAGE_CHANGED: "Stage changed",
  DOCS_RECEIVED: "Documents received",
  JOB_ASSIGNED: "New assignment",
  MANAGER_REVIEW: "Manager review",
  PARTNER_REVIEW: "Partner review",
  AWAY_CONFLICT: "Away conflict",
  DEADLINE_WEEK: "Deadline this week",
  DEADLINE_DAY: "Deadline now",
  DEADLINE_OVERDUE: "Deadline overdue",
  PARTNER_QUERY: "Partner query",
  QUERY_ANSWERED: "Query answered",
  XBRL_WAITING: "XBRL to generate",
  EXTENSION_REQUESTED: "Extension requested",
  EXTENSION_DECIDED: "Extension decided",
  REMARK_REQUESTED: "Remark requested",
  REMARK_ADDED: "Remark added",
  NOTE_ADDED: "New note",
  MBRS_SUBMITTED: "MBRS submitted",
  REPORT_ACKNOWLEDGED: "Report acknowledged",
  TIME_TO_BILL: "Time to bill",
  OUTSTANDING_BILL: "Outstanding bill",
  JOINT_MANAGER_DECLINED: "Joint Manager declined",
};

export const DEADLINE_KINDS: NotificationKind[] = ["DEADLINE_WEEK", "DEADLINE_DAY", "DEADLINE_OVERDUE"];
// A tax return is chased until it is filed; a pre-audit deadline until fieldwork starts.
export const TAX_UNFILED_STAGES: TaxStage[] = ["DOCS_IN", "PREPARING", "MANAGER_REVIEW", "PARTNER_REVIEW", "FINALISATION", "CLIENT_OK"];
export const PRE_FIELDWORK_STAGES: AuditStage[] = ["DOCUMENTS_RECEIVED", "PRE_AUDIT", "READY"];

// Which reminder is due with this many days left, if any.
export function deadlineLevel(
  daysLeft: number,
  settings: { deadlineFirstDays: number; deadlineUrgentDays: number; overdueNotice: boolean } = DEFAULT_SETTINGS,
): NotificationKind | null {
  if (daysLeft < 0) return settings.overdueNotice ? "DEADLINE_OVERDUE" : null;
  if (settings.deadlineUrgentDays && daysLeft <= settings.deadlineUrgentDays) return "DEADLINE_DAY";
  return settings.deadlineFirstDays && daysLeft <= settings.deadlineFirstDays ? "DEADLINE_WEEK" : null;
}

// Manager and Partner review have their own kinds; every other turn is "your turn".
export function turnKind(stage: AuditStage | null): NotificationKind {
  if (stage === "MANAGER_REVIEW") return "MANAGER_REVIEW";
  if (stage === "PARTNER_REVIEW") return "PARTNER_REVIEW";
  return "YOUR_TURN";
}

// Kinds that wait for work to be done: they close when the job moves on.
export const TURN_KINDS: NotificationKind[] = ["YOUR_TURN", "MANAGER_REVIEW", "PARTNER_REVIEW", "DOCS_RECEIVED"];

export type PopupRow = {
  id: string;
  kind: NotificationKind;
  message: string;
  clientId: string;
  jobId?: string | null;
  createdAt: Date;
  client: { name: string };
  job: { year: number } | null;
  taxJob?: { id: string } | null;
};

type NotificationTarget = { kind: NotificationKind; clientId: string; jobId?: string | null; taxJobId?: string | null };

// Where a notification is acted on: the page, and the card on it.
export function notificationHref({ kind, clientId, jobId, taxJobId }: NotificationTarget): string {
  // Bills are settled on Budget & billing, whichever job raised the alert.
  if (kind === "TIME_TO_BILL" || kind === "OUTSTANDING_BILL") return `/billing?client=${clientId}`;
  if (taxJobId) {
    const card: Partial<Record<NotificationKind, string>> = { NOTE_ADDED: "notes" };
    return `/tax-jobs/${taxJobId}#${DEADLINE_KINDS.includes(kind) ? "due-date" : (card[kind] ?? "action")}`;
  }
  if (jobId) {
    const card: Partial<Record<NotificationKind, string>> = {
      XBRL_WAITING: "secretarial",
      MBRS_SUBMITTED: "secretarial",
      REPORT_ACKNOWLEDGED: "secretarial",
      PARTNER_QUERY: "queries",
      QUERY_ANSWERED: "queries",
      EXTENSION_REQUESTED: "pre-audit",
      EXTENSION_DECIDED: "pre-audit",
      DEADLINE_WEEK: "pre-audit",
      DEADLINE_DAY: "pre-audit",
      DEADLINE_OVERDUE: "pre-audit",
      DESPATCH_CHECK: "despatch",
      // The only audit notice of this kind asks the Manager to assign staff.
      DOCS_RECEIVED: "people",
      NOTE_ADDED: "notes",
    };
    return `/jobs/${jobId}#${card[kind] ?? "action"}`;
  }
  return kind === "REMARK_REQUESTED" || kind === "REMARK_ADDED" ? `/clients/${clientId}#remarks` : `/clients/${clientId}`;
}

// What the browser shows for a notification: a heading, the client and message, and the link.
export function popupFor(row: PopupRow) {
  return {
    id: row.id,
    kind: row.kind,
    title: KIND_TITLES[row.kind],
    message: row.message.includes(row.client.name) ? row.message : `${row.client.name}: ${row.message}`,
    href: notificationHref({ kind: row.kind, clientId: row.clientId, jobId: row.jobId, taxJobId: row.taxJob?.id }),
    createdAt: row.createdAt.toISOString(),
  };
}

export type JobPeople = {
  managerId: string | null;
  // Joint Managers, told alongside the primary Manager.
  jointManagerIds?: string[];
  partnerId: string | null;
  seniorId: string | null;
  signingPartnerIds: string[];
  assignedStaff: { staffId: string; role: Role }[];
};

// Only the people whose turn it is at `stage`. Junior/Senior work goes to the
// client's Senior, or to assigned Juniors/Seniors when there is no Senior.
export function turnRecipients(stage: AuditStage | null, people: JobPeople): string[] {
  const worker = stageWorker(stage);
  let ids: (string | null)[] = [];
  if (worker === "MANAGER") ids = [people.managerId, ...(people.jointManagerIds ?? [])];
  if (worker === "PARTNER") ids = [people.partnerId, ...people.signingPartnerIds];
  if (worker === "STAFF") {
    ids = people.seniorId
      ? [people.seniorId]
      : people.assignedStaff.filter((row) => isOperationalRole(row.role)).map((row) => row.staffId);
  }
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
}

export type ClientGroup<T> = { clientId: string; clientName: string; items: T[] };

// Groups by client; clients appear in the order of their first item.
export function groupByClient<T extends { clientId: string; clientName: string }>(items: readonly T[]): ClientGroup<T>[] {
  const groups = new Map<string, ClientGroup<T>>();
  for (const item of items) {
    const group = groups.get(item.clientId) ?? { clientId: item.clientId, clientName: item.clientName, items: [] };
    group.items.push(item);
    groups.set(item.clientId, group);
  }
  return [...groups.values()];
}
