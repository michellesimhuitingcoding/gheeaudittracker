import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActivityBadge } from "@/components/activity-badge";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { DataTable, StatCard, StatGrid, StatusPill } from "@/components/ui";
import { requireStaff } from "@/lib/current-staff";
import { formatDateTime } from "@/lib/format";
import { STAGES, stageLabel } from "@/lib/jobs/stages";
import { myProgress } from "@/lib/progress/service";
import { ClientDrawer } from "@/app/drawer/client-drawer";
import { ClosureBadge } from "@/components/closure-badge";
import { closureBadges } from "@/lib/closures/service";
import { drawerHref } from "@/lib/jobs/drawer";
import { isLeadershipRole } from "@/lib/roles";
import { stageTone } from "@/lib/status-tones";

export const metadata: Metadata = { title: "My Progress" };

async function Progress({ raw }: { raw: Record<string, string | string[] | undefined> }) {
  const viewer = await requireStaff();
  if (!isLeadershipRole(viewer.role)) return <NoPermission />;
  const firm = viewer.role === "PARTNER";

  const now = new Date();
  const { jobs, summary } = await myProgress(viewer, now);
  const badges = await closureBadges(jobs.map((job) => job.clientId));

  return (
    <div className="flex flex-col gap-6">
      <StatGrid>
        <StatCard label="Audit jobs" value={summary.total} context={firm ? "Across the whole firm" : "On the clients you manage"} />
        <StatCard label="Waiting on you" value={summary.waitingOnYou} context={firm ? "At stages 2 or 6" : "At stages 2, 5 or 8"} accent="gold" />
        <StatCard label="No update for 7+ days" value={summary.stale} context="No check-in or stage move" accent="gold" />
      </StatGrid>

      <section className="flex flex-col gap-3">
        <h2 className="font-medium text-navy">Jobs by stage</h2>
        <ul className="flex flex-wrap gap-2 text-xs">
          {[null, ...STAGES].map((stage) => (
            <li key={stage ?? "none"}>
              <StatusPill tone={stageTone(stage)}>
                {stageLabel(stage)}: {summary.byStage.get(stage) ?? 0}
              </StatusPill>
            </li>
          ))}
        </ul>
      </section>

      <DataTable>
        <thead>
          <tr>
            <th>Client</th>
            <th>Year</th>
            <th>Stage</th>
            <th>Activity</th>
            <th>Last update (MYT)</th>
            <th>Hours logged</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => (
            <tr key={job.id}>
              <td>
                <Link href={drawerHref("/progress", raw, { clientId: job.clientId, year: job.year })} className="underline">
                  {job.clientName}
                </Link>{" "}
                <ClosureBadge closure={badges.get(job.clientId)} />
              </td>
              <td>
                <Link href={drawerHref("/progress", raw, { clientId: job.clientId, year: job.year })} className="underline">
                  FY {job.year}
                </Link>
              </td>
              <td>
                <StatusPill tone={stageTone(job.stage)}>{stageLabel(job.stage)}</StatusPill>
              </td>
              <td>
                <ActivityBadge lastActivity={job.lastActivity} now={now} />
              </td>
              <td>
                {formatDateTime(job.lastActivity)}
                {job.lastUpdatedBy && <div className="text-navy/70">Stage moved by {job.lastUpdatedBy}</div>}
              </td>
              <td>{job.hours}</td>
            </tr>
          ))}
          {jobs.length === 0 && (
            <tr>
              <td colSpan={6} className="text-navy/70">
                {firm ? "No audit jobs yet." : "No audit jobs on your clients."}
              </td>
            </tr>
          )}
        </tbody>
      </DataTable>
    </div>
  );
}

async function ProgressWithParams({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <Progress raw={await searchParams} />;
}

export default function ProgressPage({ searchParams }: PageProps<"/progress">) {
  return (
    <PageShell title="My Progress">
      <Suspense fallback={null}>
        <ProgressWithParams searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <ClientDrawer basePath="/progress" searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
