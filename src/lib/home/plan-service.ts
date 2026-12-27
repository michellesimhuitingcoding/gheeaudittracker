import { stillOurClient } from "@/lib/clients/working";
import type { Role } from "@/generated/prisma/enums";
import { assignedClientWhere } from "@/lib/timesheet/permissions";
import { isLeadershipRole } from "@/lib/roles";
import { managerDashboard } from "@/lib/dashboard/service";
import { db } from "@/lib/db";
import { todayDate } from "@/lib/deadlines";
import { buildPlan, type PlanInput, type PlanLine } from "@/lib/home/plan";
import { extensionRequestsFor, type ExtensionItem } from "@/lib/home/extensions";
import type { Deadline } from "@/lib/dashboard/summary";
import type { OverBudgetRef } from "@/lib/home/partner";
import { cp204ForHome, type Cp204Item } from "@/lib/home/cp204";
import { statutoryOverdue, type StatutoryItem } from "@/lib/home/statutory";
import { waitingOnMe, type WaitingItem } from "@/lib/home/waiting";
import { jobsToOpen, needsCountPlan, urgentCount } from "@/lib/jobs/to-open";
import { canOpenJobs, toOpenFor } from "@/lib/jobs/to-open-service";
import { openCounts } from "@/lib/notifications/service";
import { getSettings } from "@/lib/settings/service";
import { todayInMyt } from "@/lib/format";

type Viewer = { id: string; role: Role };

export type DayPlan = {
  lines: PlanLine[];
  // Everything waiting on the person, for the fold below the plan.
  waiting: WaitingItem[];
  actionAlerts: number;
  updates: number;
  // Shown instead of an empty plan to someone with no work: "No jobs are assigned to you."
  noWork: boolean;
  // Requests for more Pre-Audit time for this Partner to decide, shown under their own heading.
  extensions: ExtensionItem[];
  overdueDeadlines: number;
  overBudget: number;
  // The same facts as lists, for the Home checklist.
  overdueList: Deadline[];
  overBudgetList: OverBudgetRef[];
  soonList: Deadline[];
  toOpen: number;
  countPlans: PlanInput["countPlans"];
  cp204: Cp204Item[];
  statutory: StatutoryItem[];
  waitingOthers: WaitingItem[];
};

// The companies whose person in charge is this staff member, for the stock count line.
async function countPlansFor(viewer: Viewer, now: Date): Promise<PlanInput["countPlans"]> {
  const companies = await db.client.findMany({
    where: { seniorId: viewer.id, removedAt: null, status: "ACTIVE", closureCase: { isNot: { withdrawnAt: null } }, AND: [stillOurClient] },
    select: {
      id: true,
      name: true,
      entityType: true,
      services: true,
      fyeDay: true,
      fyeMonth: true,
      auditJobs: { select: { year: true, needsStockCount: true, needsCashCount: true, needsPpeSighting: true } },
      taxJobs: { select: { form: true, periodEnd: true } },
    },
  });
  const rows = jobsToOpen(companies, todayInMyt(now), await getSettings()).filter(needsCountPlan);
  return rows.map((row) => ({ clientId: row.clientId, client: row.client, daysToYearEnd: row.yearEndIn ?? 0, counts: row.lastCounts }));
}

// What this person should do today, from what the system already knows: overdue deadlines, jobs at their turn,
// deadlines coming up, alerts and, for a Manager, jobs waiting to be opened.
export async function dayPlanFor(viewer: Viewer, now = new Date()): Promise<DayPlan> {
  const leader = isLeadershipRole(viewer.role);
  const others: WaitingItem[] = [];
  const [allWaiting, counts, dashboard, toOpen, countPlans, extensions, cp204, statutory] = await Promise.all([
    waitingOnMe(viewer, now, others),
    openCounts(viewer.id),
    leader ? managerDashboard(viewer, now) : null,
    canOpenJobs(viewer.role) ? toOpenFor(viewer).then((result) => urgentCount(result.rows)) : 0,
    countPlansFor(viewer, now),
    extensionRequestsFor(viewer),
    cp204ForHome(viewer, now),
    statutoryOverdue(viewer, now),
  ]);
  // A job listed as an extension request is not repeated as ordinary waiting work, unless its Pre-Audit also waits for approval.
  const listedApart = new Set(extensions.filter((item) => !item.alsoApproval).map((item) => `a-${item.jobId}`));
  const waiting = allWaiting.filter((item) => !listedApart.has(item.key));
  const lines = buildPlan({
    today: todayDate(now),
    overdue: dashboard?.overdue ?? [],
    soon: dashboard?.dueSoon ?? [],
    waiting,
    toOpen,
    actionAlerts: counts.ACTION_REQUIRED,
    countPlans,
  });
  // Someone with no company assigned gets told so, instead of an empty list.
  const noWork =
    lines.length === 0 && !leader && ["JUNIOR_1", "JUNIOR_2", "ACCOUNT_ASSISTANT", "SENIOR_1", "SENIOR_2"].includes(viewer.role) && (await db.client.count({ where: { AND: [assignedClientWhere(viewer.id), stillOurClient] } })) === 0;
  return {
    lines,
    waiting,
    actionAlerts: counts.ACTION_REQUIRED,
    updates: counts.FYI,
    noWork,
    extensions,
    overdueDeadlines: dashboard?.overdue.length ?? 0,
    overBudget: dashboard?.overBudget.length ?? 0,
    overdueList: dashboard?.overdue ?? [],
    overBudgetList: dashboard?.overBudget ?? [],
    soonList: dashboard?.dueSoon ?? [],
    toOpen,
    countPlans,
    cp204,
    statutory,
    waitingOthers: others,
  };
}
