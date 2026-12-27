import { backlogJobIds } from "@/lib/jobs/backlog-ids";
import { ambiguousYears, fyLabel } from "@/lib/periods/label";
import { stillOurClient } from "@/lib/clients/working";
import { JOINT_NOW } from "@/lib/clients/manager-of";
import type { Role } from "@/generated/prisma/enums";
import { daysSince } from "@/lib/checkin/activity";
import { db } from "@/lib/db";
import { SECRETARIAL_ROLES, SECRETARIAL_STEP_LABELS, closingStepsFor, openAuditJobWhere, pendingSecretarialSteps, stageLabel } from "@/lib/jobs/stages";
import { auditWaiting, taxWaiting } from "@/lib/monitor/monitor";
import { preAuditWaitFor } from "@/lib/preaudit/next";
import { PRE_AUDIT_STATE_LABELS } from "@/lib/preaudit/labels";
import { TAX_FORM_LABELS, openTaxJobWhere, taxStageName } from "@/lib/tax/forms";

export type WaitingItem = {
  key: string;
  href: string;
  clientName: string;
  what: string;
  stage: string;
  days: number;
  // For the Partner's checklist: which decision this is, the financial year end, and a Pre-Audit deadline.
  queue: "preaudit" | "review" | "prepare" | "other";
  // An older year still being audited: followed up quietly, never shown as an alert.
  backlog?: boolean;
  // Sent back to be corrected; at printing or billing; or, on the "waiting for others" list, who it waits for.
  returned?: boolean;
  closing?: boolean;
  waitingFor?: string;
  periodEnd: Date | null;
  due: Date | null;
};

const teamSelect = {
  name: true,
  managerId: true,
  jointManagers: JOINT_NOW,
  partnerId: true,
  seniorId: true,
  entityType: true,
  signingPartners: { select: { partnerId: true } },
  assignedStaff: { select: { staffId: true } },
} as const;

type Team = {
  managerId: string | null;
  jointManagers?: { staffId: string }[];
  partnerId: string | null;
  seniorId: string | null;
  signingPartners: { partnerId: string }[];
  assignedStaff: { staffId: string }[];
};

const peopleOf = (client: Team) => ({
  managerId: client.managerId,
  jointManagerIds: client.jointManagers?.map((row) => row.staffId) ?? [],
  partnerId: client.partnerId,
  seniorId: client.seniorId,
  signingPartnerIds: client.signingPartners.map((row) => row.partnerId),
  assignedStaffIds: client.assignedStaff.map((row) => row.staffId),
});

// Printing is Audit Admin's turn and billing is Admin's, for any client. Work at a staff stage is the
// turn of the person in charge and of every Junior or Senior assigned to the client, since any of them
// may move it on. Everything else is the turn of the named Manager or Partner.
function isMyTurn(
  viewer: { id: string; role: Role },
  waiting: { who: string; ids: string[]; exact?: boolean },
  team: Team,
  closing: { printedAt: Date | null; billedAt: Date | null },
): boolean {
  if (waiting.exact) return waiting.ids.includes(viewer.id);
  if (waiting.who.includes("Admin")) return closingStepsFor(viewer.role, closing).length > 0;
  if (waiting.who === "Staff") return viewer.id === team.seniorId || team.assignedStaff.some((row) => row.staffId === viewer.id);
  return waiting.ids.includes(viewer.id);
}

// Which part of the Home checklist an audit job belongs to.
function auditQueue(stage: string | null, preAudit: string | undefined): WaitingItem["queue"] {
  if (stage === "PRE_AUDIT" && (preAudit === "SUBMITTED" || preAudit === "SENT_TO_PARTNER")) return "preaudit";
  if (stage === null || stage === "DOCUMENTS_RECEIVED" || stage === "PRE_AUDIT") return "prepare";
  return stage === "MANAGER_REVIEW" || stage === "PARTNER_REVIEW" ? "review" : "other";
}

// A company this person is responsible for, as Partner, Manager, person in charge or assigned staff.
const isOwnCompany = (id: string, team: Team) =>
  team.partnerId === id || team.managerId === id || team.seniorId === id || (team.jointManagers?.some((row) => row.staffId === id) ?? false) || team.signingPartners.some((row) => row.partnerId === id) || team.assignedStaff.some((row) => row.staffId === id);

// Every open audit and tax job that is waiting on this person right now, longest wait first.
// `others`, when given, collects the open work on this person's own companies that is waiting on somebody else.
export async function waitingOnMe(viewer: { id: string; role: Role }, now = new Date(), others?: WaitingItem[]): Promise<WaitingItem[]> {
  const ambiguous = await ambiguousYears();
  const [auditJobs, taxJobs] = await Promise.all([
    db.auditJob.findMany({
      where: { ...openAuditJobWhere, client: stillOurClient },
      select: {
        id: true,
        year: true,
        clientId: true,
        period: { select: { endsOn: true } },
        stage: true,
        createdAt: true,
        preAuditDelegatedAt: true,
        preAuditDeadline: true,
        periodId: true,
        preAudit: { select: { state: true, currentNumber: true, delegatedToId: true, delegatedVersion: true } },
        printedAt: true,
        billedAt: true,
        client: { select: { ...teamSelect, assignedStaff: { select: { staffId: true, retainedForPeriodId: true } } } },
        stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
      },
    }),
    db.taxJob.findMany({
      where: { ...openTaxJobWhere, client: stillOurClient },
      select: {
        id: true,
        form: true,
        title: true,
        stage: true,
        createdAt: true,
        periodEnd: true,
        dueDate: true,
        printedAt: true,
        billedAt: true,
        client: { select: teamSelect },
        stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
      },
    }),
  ]);

  const items: WaitingItem[] = [];
  const preAudits = await preAuditWaitFor(auditJobs);
  const backlog = await backlogJobIds(auditJobs.map((job) => job.clientId), now);
  for (const job of auditJobs) {
    const closing = { printed: job.printedAt !== null, billed: job.billedAt !== null };
    const waiting = auditWaiting(job.stage, peopleOf(job.client), job.preAuditDelegatedAt !== null, closing, preAudits.get(job.id));
    const mine = isMyTurn(viewer, waiting, job.client, job);
    if (!mine && !(others && isOwnCompany(viewer.id, job.client))) continue;
    (mine ? items : others!).push({
      key: `a-${job.id}`,
      waitingFor: mine ? undefined : waiting.who,
      returned: job.stage === "CLEAR_REVIEW",
      closing: job.stage === "PRINTING" || job.stage === "BILL",
      href: job.stage === "PRE_AUDIT" && job.preAudit ? `/jobs/${job.id}/pre-audit` : `/jobs/${job.id}`,
      clientName: job.client.name,
      what: `Audit ${fyLabel(job, ambiguous)}`,
      stage: job.stage === "PRE_AUDIT" && job.preAudit ? `${stageLabel(job.stage)}: ${PRE_AUDIT_STATE_LABELS[job.preAudit.state].toLowerCase()}` : stageLabel(job.stage),
      days: daysSince(job.stageChanges[0]?.at ?? job.createdAt, now),
      queue: auditQueue(job.stage, job.preAudit?.state),
      backlog: backlog.has(job.id),
      periodEnd: job.period?.endsOn ?? null,
      due: job.stage === "PRE_AUDIT" ? job.preAuditDeadline : null,
    });
  }
  for (const job of taxJobs) {
    const closing = { printed: job.printedAt !== null, billed: job.billedAt !== null };
    const waiting = taxWaiting(job.stage, peopleOf(job.client), closing);
    const mine = isMyTurn(viewer, waiting, job.client, job);
    if (!mine && !(others && isOwnCompany(viewer.id, job.client))) continue;
    (mine ? items : others!).push({
      key: `t-${job.id}`,
      href: `/tax-jobs/${job.id}`,
      clientName: job.client.name,
      what: job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : `${TAX_FORM_LABELS[job.form]} ${job.periodEnd.getUTCFullYear()}`,
      stage: taxStageName(job.stage, job.form, job.client.entityType),
      days: daysSince(job.stageChanges[0]?.at ?? job.createdAt, now),
      queue: job.stage === "PARTNER_REVIEW" || job.stage === "MANAGER_REVIEW" ? "review" : "other",
      periodEnd: job.periodEnd,
      due: job.stage === "FILED" ? null : job.dueDate,
      waitingFor: mine ? undefined : waiting.who,
      closing: job.stage === "PRINTING" || job.stage === "BILL",
    });
  }
  // Secretarial: printed reports still to acknowledge, or with the MBRS still to submit. These stay on the
  // list after the audit is complete, until both dates are recorded.
  if (SECRETARIAL_ROLES.includes(viewer.role)) {
    const printed = await db.auditJob.findMany({
      where: {
        printedAt: { not: null },
        xbrlGeneratedAt: { not: null },
        stage: { in: ["PRINTING", "BILL", "DESPATCH"] },
        OR: [{ reportAcknowledgedAt: null }, { mbrsSubmittedAt: null }],
        // Only the companies whose secretarial work is with us; for the others the client's team records the dates.
        client: { AND: [stillOurClient, { services: { has: "SECRETARIAL" } }] },
      },
      select: { id: true, year: true, clientId: true, period: { select: { endsOn: true } }, printedAt: true, reportAcknowledgedAt: true, mbrsSubmittedAt: true, client: { select: { name: true } } },
    });
    for (const job of printed) {
      items.push({
        key: `s-${job.id}`,
        href: `/jobs/${job.id}`,
        clientName: job.client.name,
        what: `Audit ${fyLabel(job, ambiguous)}`,
        stage: pendingSecretarialSteps(job).map((step) => SECRETARIAL_STEP_LABELS[step].todo).join("; "),
        days: daysSince(job.printedAt!, now),
        queue: "other",
        periodEnd: job.period?.endsOn ?? null,
        due: null,
      });
    }
  }
  return items.sort((a, b) => b.days - a.days || a.clientName.localeCompare(b.clientName));
}
