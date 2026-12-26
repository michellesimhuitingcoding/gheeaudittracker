import { ExtensionRequestList } from "./extension-requests";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { ClientDrawer } from "@/app/drawer/client-drawer";
import { DayPlan } from "@/app/day-plan";
import { HomeHeader } from "@/app/home-header";
import { HomeAlerts } from "@/app/home-alerts";
import { HomeDashboard } from "@/app/home-dashboard";
import { MorningBriefing } from "@/app/morning-briefing";
import { Notices } from "@/app/notices";
import { TimesheetReminder } from "@/app/timesheet-reminder";
import { WaitingList } from "@/app/waiting-list";
import { despatchWaitingOn } from "@/lib/home/despatch-waiting";
import { PartnerChecklist } from "@/app/partner-checklist";
import { PageShell } from "@/components/page-shell";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { todayDate } from "@/lib/deadlines";
import { partnerQueues } from "@/lib/home/partner";
import { festiveFor } from "@/lib/home/festive";
import { todayInMyt } from "@/lib/format";
import { dayPlanFor } from "@/lib/home/plan-service";
import { isLeadershipRole } from "@/lib/roles";

type RawSearch = Record<string, string | string[] | undefined>;

// A section kept shut until opened, so the page starts short. The heading says what is inside.
function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="rounded-lg border border-line bg-white">
      <summary className="cursor-pointer px-4 py-3.5 text-base font-semibold text-navy hover:bg-alabaster">{title}</summary>
      <div className="flex flex-col gap-4 border-t border-line p-4">{children}</div>
    </details>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// One place for the day: any notice, the briefing, then the few things to do first. The full lists
// are one click below.
async function Home({ searchParams }: { searchParams: Promise<RawSearch> }) {
  const staff = await requireStaff();
  const raw = await searchParams;
  const today = todayInMyt();
  const [plan, holidays, despatchWaiting] = await Promise.all([
    dayPlanFor(staff),
    db.publicHoliday.findMany({ where: { date: { gte: new Date(`${today}T00:00:00Z`), lte: new Date(Date.parse(`${today}T00:00:00Z`) + 3 * 86_400_000) } } }),
    despatchWaitingOn(staff),
  ]);
  const festive = festiveFor(holidays.map((holiday) => ({ date: holiday.date.toISOString().slice(0, 10), name: holiday.name })), today);
  const leader = isLeadershipRole(staff.role);
  const queues = staff.role === "PARTNER" ? partnerQueues({ today: todayDate(), waiting: plan.waiting, overdue: plan.overdueList, overBudget: plan.overBudgetList }) : null;
  // The header counts what the screen below lists.
  const todo = queues ? queues.reduce((sum, queue) => sum + queue.rows.length, plan.extensions.length) : plan.lines.length;

  return (
    <div className="flex flex-col gap-6">
      <HomeHeader viewer={staff} todo={todo} festive={festive} />
      <Notices viewer={staff} />
      {queues ? (
        <>
          <PartnerChecklist queues={queues} extensions={plan.extensions.length} extensionList={<ExtensionRequestList items={plan.extensions} />} />
        </>
      ) : (
        <>
          <ExtensionRequestList items={plan.extensions} />
          <DayPlan plan={plan} />
        </>
      )}
      <div className="flex flex-col gap-3">
        <TimesheetReminder viewer={staff} />
        <MorningBriefing viewer={staff} />
        <Fold title={`Alerts: ${plan.actionAlerts} need your action · ${plan.updates} to read`}>
          <HomeAlerts viewer={staff} />
        </Fold>
        {staff.role !== "PARTNER" && plan.waiting.length > 0 && (
          <Fold title={`Everything waiting on you (${plan.waiting.length})`}>
            <WaitingList items={plan.waiting} />
          </Fold>
        )}
        {despatchWaiting.length > 0 && (
          <Fold title={`${plural(despatchWaiting.length, "job")} waiting to be despatched`}>
            <WaitingList items={despatchWaiting} />
          </Fold>
        )}
        {leader && (
          <Fold title={`Deadlines and budget: ${plural(plan.overdueDeadlines, "overdue deadline")} · ${plural(plan.overBudget, "job")} over budget`}>
            <HomeDashboard raw={raw} />
          </Fold>
        )}
      </div>
    </div>
  );
}

export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <PageShell title="Home">
      <Suspense fallback={null}>
        <Home searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <ClientDrawer basePath="/" searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
