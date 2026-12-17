import type { Role } from "@/generated/prisma/enums";
import { daysSince } from "@/lib/checkin/activity";
import { db } from "@/lib/db";
import { SECRETARIAL_ROLES, SECRETARIAL_STEP_LABELS, closingStepsFor, openAuditJobWhere, pendingSecretarialSteps, stageLabel } from "@/lib/jobs/stages";
import { STATUS_LABELS, monthName } from "@/lib/overtime/rules";
import { auditWaiting, taxWaiting } from "@/lib/monitor/monitor";
import { TAX_FORM_LABELS, openTaxJobWhere, taxStageLabelFor, hasClosingSteps } from "@/lib/tax/forms";

export type WaitingItem = {
  key: string;
  href: string;
  clientName: string;
  what: string;
  stage: string;
  days: number;
};

const teamSelect = {
  name: true,
  managerId: true,
  partnerId: true,
  seniorId: true,
  entityType: true,
  signingPartners: { select: { partnerId: true } },
  assignedStaff: { select: { staffId: true } },
} as const;

type Team = {
  managerId: string | null;
  partnerId: string | null;
  seniorId: string | null;
  signingPartners: { partnerId: string }[];
  assignedStaff: { staffId: string }[];
};

const peopleOf = (client: Team) => ({
  managerId: client.managerId,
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
  waiting: { who: string; ids: string[] },
  team: Team,
  closing: { printedAt: Date | null; billedAt: Date | null },
): boolean {
  if (waiting.who.includes("Admin")) return closingStepsFor(viewer.role, closing).length > 0;
  if (waiting.who === "Staff") return viewer.id === team.seniorId || team.assignedStaff.some((row) => row.staffId === viewer.id);
  return waiting.ids.includes(viewer.id);
}

// Every open audit and tax job that is waiting on this person right now, longest wait first.
export async function waitingOnMe(viewer: { id: string; role: Role }, now = new Date()): Promise<WaitingItem[]> {
  const [auditJobs, taxJobs] = await Promise.all([
    db.auditJob.findMany({
      where: openAuditJobWhere,
      select: {
        id: true,
        year: true,
        stage: true,
        createdAt: true,
        preAuditDelegatedAt: true,
        printedAt: true,
        billedAt: true,
        client: { select: teamSelect },
        stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
      },
    }),
    db.taxJob.findMany({
      where: openTaxJobWhere,
      select: {
        id: true,
        form: true,
        title: true,
        stage: true,
        createdAt: true,
        periodEnd: true,
        printedAt: true,
        billedAt: true,
        client: { select: teamSelect },
        stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
      },
    }),
  ]);

  const items: WaitingItem[] = [];
  for (const job of auditJobs) {
    const closing = { printed: job.printedAt !== null, billed: job.billedAt !== null };
    if (!isMyTurn(viewer, auditWaiting(job.stage, peopleOf(job.client), job.preAuditDelegatedAt !== null, closing), job.client, job)) continue;
    items.push({
      key: `a-${job.id}`,
      href: `/jobs/${job.id}`,
      clientName: job.client.name,
      what: `Audit FY ${job.year}`,
      stage: stageLabel(job.stage),
      days: daysSince(job.stageChanges[0]?.at ?? job.createdAt, now),
    });
  }
  for (const job of taxJobs) {
    const closing = { printed: job.printedAt !== null, billed: job.billedAt !== null };
    if (!isMyTurn(viewer, taxWaiting(job.stage, peopleOf(job.client), closing), job.client, job)) continue;
    items.push({
      key: `t-${job.id}`,
      href: `/tax-jobs/${job.id}`,
      clientName: job.client.name,
      what: job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : `${TAX_FORM_LABELS[job.form]} ${job.periodEnd.getUTCFullYear()}`,
      stage: taxStageLabelFor(job.stage, hasClosingSteps(job.form, job.client.entityType)),
      days: daysSince(job.stageChanges[0]?.at ?? job.createdAt, now),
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
        client: { closureCase: { is: null } },
      },
      select: { id: true, year: true, printedAt: true, reportAcknowledgedAt: true, mbrsSubmittedAt: true, client: { select: { name: true } } },
    });
    for (const job of printed) {
      items.push({
        key: `s-${job.id}`,
        href: `/jobs/${job.id}`,
        clientName: job.client.name,
        what: `Audit FY ${job.year}`,
        stage: pendingSecretarialSteps(job).map((step) => SECRETARIAL_STEP_LABELS[step].todo).join("; "),
        days: daysSince(job.printedAt!, now),
      });
    }
  }
  // Overtime claims: the named Manager approves, then a Partner; a returned one comes back to its owner.
  const claims = await db.overtimeClaim.findMany({
    where: {
      OR: [
        { status: "SUBMITTED", managerId: viewer.id },
        { status: "RETURNED", staffId: viewer.id },
        ...(viewer.role === "PARTNER" ? [{ status: "REVIEWED" as const }] : []),
      ],
    },
    select: { id: true, year: true, month: true, status: true, submittedAt: true, returnedAt: true, reviewedAt: true, staff: { select: { name: true } } },
  });
  for (const claim of claims) {
    items.push({
      key: `o-${claim.id}`,
      href: "/overtime",
      clientName: claim.staff.name,
      what: `Overtime claim, ${monthName(claim)}`,
      stage: STATUS_LABELS[claim.status],
      days: daysSince(claim.returnedAt ?? claim.reviewedAt ?? claim.submittedAt, now),
    });
  }
  return items.sort((a, b) => b.days - a.days || a.clientName.localeCompare(b.clientName));
}
