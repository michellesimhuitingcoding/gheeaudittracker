import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable, StatCard, StatGrid } from "@/components/ui";
import { requireStaff } from "@/lib/current-staff";
import { type Deadline, DUE_SOON_DAYS } from "@/lib/dashboard/summary";
import { managerDashboard } from "@/lib/dashboard/service";
import { formatDate } from "@/lib/deadlines";
import { ClientDrawer } from "@/app/drawer/client-drawer";
import { drawerHref } from "@/lib/jobs/drawer";
import { isLeadershipRole } from "@/lib/roles";
import { formatRinggit } from "@/lib/timecost/timecost";

export const metadata: Metadata = { title: "Dashboard" };

function DeadlineList({ title, deadlines, empty }: { title: string; deadlines: Deadline[]; empty: string }) {
  return (
    <Card title={title}>
      {deadlines.length === 0 ? (
        <p className="text-sm text-navy/70">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-1.5 text-sm font-medium text-navy">
          {deadlines.map((deadline) => (
            <li key={`${deadline.href}-${deadline.kind}-${deadline.date.toISOString()}`}>
              <span className="text-navy/70">{formatDate(deadline.date)}</span> ·{" "}
              <Link href={deadline.href} className="underline">
                {deadline.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const variance = (value: number | null, format: (value: number) => string) =>
  value === null ? "—" : value > 0 ? `+${format(value)}` : format(value);

async function Dashboard({ raw }: { raw: Record<string, string | string[] | undefined> }) {
  const viewer = await requireStaff();
  if (!isLeadershipRole(viewer.role)) return <NoPermission />;
  const firm = viewer.role === "PARTNER";

  const { progress, team, overBudget, overdue, dueSoon } = await managerDashboard(viewer);

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-navy/70">Workflow</h2>
        <StatGrid>
          <StatCard label="Audit jobs" value={progress.total} context={firm ? "Across the whole firm" : "On the clients you manage"} href="/progress" />
          <StatCard
            label="Waiting on you"
            value={progress.waitingOnYou}
            context={firm ? "At stages 2 or 6" : "At stages 2, 5 or 8"}
            href="/progress"
            accent="gold"
          />
          <StatCard
            label="No update for 7+ days"
            value={progress.stale}
            context="No check-in or stage move"
            href="/progress"
            accent="gold"
          />
          <StatCard
            label="Over budget"
            value={overBudget.length}
            context="Hours or cost above budget"
            href="#over-budget"
            accent="gold"
          />
        </StatGrid>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-navy/70">Team capacity</h2>
        <StatGrid>
          <StatCard label="Team members" value={team.people} context={firm ? "Operational staff on any client" : "Operational staff on your clients"} href="/team" />
          <StatCard label="Team hours this week" value={team.hoursThisWeek} context={firm ? "Logged on the firm's jobs" : "Logged on your clients' jobs"} href="/team" />
          <StatCard
            label="Team utilisation"
            value={team.utilisation.percent === null ? "—" : `${team.utilisation.percent}%`}
            context={`Month to date · ${team.utilisation.billableHours} of ${team.utilisation.availableHours} h billable`}
            href="/team"
          />
        </StatGrid>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <DeadlineList
          title="Overdue pre-audit deadlines"
          deadlines={overdue}
          empty="No pre-audit deadlines have passed on jobs still at or before Pre-audit."
        />
        <DeadlineList
          title={`Due in the next ${DUE_SOON_DAYS} days`}
          deadlines={dueSoon}
          empty={`No Form C or pre-audit deadlines in the next ${DUE_SOON_DAYS} days.`}
        />
      </div>

      <section id="over-budget" className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-navy/70">Jobs over budget</h2>
        <DataTable>
          <thead>
            <tr>
              <th>Job</th>
              <th>Hours (budget)</th>
              <th>Hours variance</th>
              <th>Cost (budget)</th>
              <th>Cost variance</th>
            </tr>
          </thead>
          <tbody>
            {overBudget.map((job) => (
              <tr key={job.id}>
                <td>
                  <Link href={drawerHref("/dashboard", raw, { clientId: job.clientId, year: job.year })} className="underline">
                    {job.clientName} FY {job.year}
                  </Link>
                </td>
                <td>
                  {job.timecost.hours} ({job.timecost.budgetHours ?? "—"})
                </td>
                <td>{variance(job.timecost.hoursVariance, String)}</td>
                <td>
                  {formatRinggit(job.timecost.cost)} (
                  {job.timecost.budgetCost === null ? "—" : formatRinggit(job.timecost.budgetCost)})
                </td>
                <td>{variance(job.timecost.costVariance, formatRinggit)}</td>
              </tr>
            ))}
            {overBudget.length === 0 && (
              <tr>
                <td colSpan={5} className="text-navy/70">
                  {firm ? "No jobs are over budget." : "No jobs on your clients are over budget."}
                </td>
              </tr>
            )}
          </tbody>
        </DataTable>
      </section>
    </div>
  );
}

async function DashboardWithParams({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <Dashboard raw={await searchParams} />;
}

export default function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  return (
    <PageShell title="Dashboard">
      <Suspense fallback={null}>
        <DashboardWithParams searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <ClientDrawer basePath="/dashboard" searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
