import { backlogJobIds } from "@/lib/jobs/backlog-ids";
import { preAuditNextSteps } from "@/lib/preaudit/next";
import { PRE_AUDIT_STATE_LABELS } from "@/lib/preaudit/labels";
import { stillOurClient } from "@/lib/clients/working";
import type { AuditStage, Role } from "@/generated/prisma/enums";
import { clientListFilter } from "@/lib/clients/permissions";
import { type Deadline, DUE_SOON_DAYS, isOverBudget, splitDeadlines } from "@/lib/dashboard/summary";
import { db } from "@/lib/db";
import { isLeadershipRole } from "@/lib/roles";
import { formCApplies, todayDate } from "@/lib/deadlines";
import { periodEnds } from "@/lib/calendar-deadlines";
import { ambiguousYears, fyLabel } from "@/lib/periods/label";
import { calculateDueDate, isTaxJobFinished } from "@/lib/tax/forms";
import { ForbiddenError } from "@/lib/permissions";
import { type JobTimecost, compareToBudget, jobTimecost } from "@/lib/timecost/timecost";
import { BILLABLE_CATEGORIES } from "@/lib/timecost/utilisation";

// A pre-audit deadline stops mattering once the job has moved past Pre-audit.
const BEFORE_READY: readonly AuditStage[] = ["DOCUMENTS_RECEIVED", "PRE_AUDIT"];

export type OverBudgetJob = { id: string; year: number; fy: string; clientId: string; clientName: string; timecost: JobTimecost };

export type ManagerDashboard = {
  overBudget: OverBudgetJob[];
  overdue: Deadline[];
  dueSoon: Deadline[];
};

// WORKFLOW.md §20 Manager Dashboard: budget vs actual and deadlines on the Manager's own clients.
// Job progress is on the Jobs board and the Portfolio monitor, and team hours on Team Overview.
export async function managerDashboard(viewer: { id: string; role: Role }, now = new Date()): Promise<ManagerDashboard> {
  if (!isLeadershipRole(viewer.role)) throw new ForbiddenError();
  const clientFilter = clientListFilter(viewer);
  if (!clientFilter) throw new ForbiddenError();

  const today = todayDate(now);
  const horizon = new Date(today.getTime() + DUE_SOON_DAYS * 86_400_000);

  const ambiguous = await ambiguousYears();
  const [budgeted, clients, preAudit, extensions] = await Promise.all([
    db.auditJob.findMany({
      where: { client: { AND: [clientFilter, stillOurClient] }, OR: [{ budgetHours: { not: null } }, { budgetCost: { not: null } }] },
      select: {
        id: true,
        year: true,
        period: { select: { endsOn: true } },
        budgetHours: true,
        budgetCost: true,
        timesheetLock: true,
        frozenHours: true,
        frozenCost: true,
        frozenUnratedHours: true,
        client: { select: { id: true, name: true } },
      },
    }),
    db.client.findMany({
      where: { AND: [clientFilter, stillOurClient, { status: "ACTIVE", entityType: { in: ["SDN_BHD", "PLT"] } }] },
      select: {
        id: true,
        name: true,
        entityType: true,
        fyeDay: true,
        fyeMonth: true,
        financialPeriods: { select: { endsOn: true } },
        taxJobs: { where: { form: { in: ["FORM_C", "FORM_PT"] } }, select: { form: true, title: true, stage: true, periodEnd: true, dueDate: true, despatchedAt: true, noDespatch: true } },
      },
    }),
    db.auditJob.findMany({
      where: {
        client: { AND: [clientFilter, stillOurClient] },
        preAuditDeadline: { lte: horizon },
        OR: [{ stage: null }, { stage: { in: [...BEFORE_READY] } }],
      },
      select: { id: true, year: true, clientId: true, period: { select: { endsOn: true } }, preAuditDeadline: true, periodId: true, preAudit: { select: { state: true, currentNumber: true, delegatedToId: true, delegatedVersion: true } }, client: { select: { name: true, seniorId: true, assignedStaff: { select: { staffId: true, retainedForPeriodId: true } } } } },
    }),
    db.taxExtension.findMany(),
  ]);

  // Rates are live until the timesheet is reviewed, which freezes the timecost (WORKFLOW.md §10).
  const isFrozen = (job: (typeof budgeted)[number]) =>
    job.timesheetLock !== "OPEN" && job.frozenHours !== null && job.frozenCost !== null;
  const liveEntries = await db.timesheetEntry.findMany({
    where: { jobId: { in: budgeted.filter((job) => !isFrozen(job)).map((job) => job.id) }, category: { in: [...BILLABLE_CATEGORIES] } },
    select: { jobId: true, hours: true, staff: { select: { hourlyRate: true } } },
  });

  const overBudget = budgeted
    .map((job) => {
      const budget = {
        hours: job.budgetHours === null ? null : Number(job.budgetHours),
        cost: job.budgetCost === null ? null : Number(job.budgetCost),
      };
      const timecost = isFrozen(job)
        ? compareToBudget(
            {
              hours: Number(job.frozenHours),
              cost: Number(job.frozenCost),
              unratedHours: Number(job.frozenUnratedHours ?? 0),
            },
            budget,
          )
        : jobTimecost(
            liveEntries
              .filter((row) => row.jobId === job.id)
              .map((row) => ({
                hours: Number(row.hours),
                rate: row.staff.hourlyRate === null ? null : Number(row.staff.hourlyRate),
              })),
            budget,
          );
      return { id: job.id, year: job.year, fy: fyLabel({ clientId: job.client.id, year: job.year, period: job.period }, ambiguous), clientId: job.client.id, clientName: job.client.name, timecost };
    })
    .filter((job) => isOverBudget(job.timecost))
    .sort((a, b) => a.clientName.localeCompare(b.clientName) || b.year - a.year);

  // The Form C each company owes for each of its financial periods. A period with a Form C job uses that job's own due date
  // (it may have been extended) and drops out once the return is filed. A period without one uses the usual date, with any
  // government extension. Periods come from the company's recorded financial periods, and from its current year end for the
  // ones not yet recorded, so a company that changed its year end is not shown a date for a period it never had.
  const extended = new Map(extensions.map((row) => [`${row.form}|${row.originalDue.toISOString().slice(0, 10)}`, row.newDue.toISOString().slice(0, 10)]));
  const todayIso = today.toISOString().slice(0, 10);
  const horizonIso = horizon.toISOString().slice(0, 10);
  const formCDue = clients
    .filter((client) => formCApplies(client.entityType))
    .flatMap((client) => {
      const form = client.entityType === "PLT" ? "FORM_PT" : "FORM_C";
      const ends = periodEnds({ ...client, periods: client.financialPeriods.map((row) => row.endsOn.toISOString().slice(0, 10)) }, today.getUTCFullYear() - 2, horizon.getUTCFullYear());
      return ends.flatMap((end) => {
        const job = client.taxJobs.find((row) => row.form === form && row.periodEnd.toISOString().slice(0, 10) === end);
        if (job && isTaxJobFinished(job)) return [];
        const usual = calculateDueDate(form, end);
        const date = job?.dueDate ? job.dueDate.toISOString().slice(0, 10) : usual ? (extended.get(`${form}|${usual}`) ?? usual) : null;
        if (!date || date < todayIso || date > horizonIso) return [];
        return [{ date: new Date(`${date}T00:00:00Z`), kind: "FORM_C" as const, label: `Form C · ${client.name} · year end ${end.split("-").reverse().join("/")}`, href: `/clients/${client.id}` }];
      });
    });
  const nextSteps = await preAuditNextSteps(preAudit);
  const backlog = await backlogJobIds(preAudit.map((job) => job.clientId), now);
  const deadlines: Deadline[] = [
    ...formCDue,
    ...preAudit.map((job) => ({
      date: job.preAuditDeadline!,
      kind: "PRE_AUDIT" as const,
      next: nextSteps.get(job.id),
      backlog: backlog.has(job.id),
      label: `Pre-audit · ${job.client.name} ${fyLabel(job, ambiguous)}${job.preAudit ? ` · ${PRE_AUDIT_STATE_LABELS[job.preAudit.state]}` : ""}`,
      href: `/jobs/${job.id}/pre-audit`,
    })),
  ];

  return { overBudget, ...splitDeadlines(deadlines, today) };
}
