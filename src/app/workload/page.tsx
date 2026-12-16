import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActivityBadge } from "@/components/activity-badge";
import { AvailabilityBadge } from "@/components/availability-badge";
import { formatDateTime } from "@/lib/format";
import { teamOverview, type TeamMember } from "@/lib/team/service";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { StatusPill } from "@/components/ui";
import { availability } from "@/lib/away/status";
import { daysSince } from "@/lib/checkin/activity";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { STUCK_AFTER_DAYS, daysInStageTone } from "@/lib/jobs/board";
import type { Role } from "@/generated/prisma/enums";
import { openAuditJobWhere, stageLabel } from "@/lib/jobs/stages";
import { stageTone } from "@/lib/status-tones";
import { ClientDrawer } from "@/app/drawer/client-drawer";
import { drawerHref } from "@/lib/jobs/drawer";
import { MANAGER_ROLES, ROLE_LABELS, isLeadershipRole } from "@/lib/roles";
import { buildWorkload, canViewWorkload, type WorkloadJob } from "@/lib/workload/workload";

export const metadata: Metadata = { title: "Active Portfolio" };

const OVERSEERS: readonly Role[] = ["PARTNER", ...MANAGER_ROLES];

function JobChip({ job, href }: { job: WorkloadJob; href: string }) {
  const body = (
    <>
      <span className="font-medium text-navy">{job.clientName}</span>
      <span className="rounded border border-line bg-white px-1.5 text-xs text-navy/70">FY {job.year}</span>
      <StatusPill tone={stageTone(job.stage)}>{stageLabel(job.stage)}</StatusPill>
      <StatusPill tone={daysInStageTone(job.daysInStage)}>{job.daysInStage}d</StatusPill>
    </>
  );
  const className = "inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-line bg-alabaster px-2.5 py-1.5 text-sm";
  return (
    <Link href={href} className={`${className} hover:border-cobalt`}>
      {body}
    </Link>
  );
}

async function Workload({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const rawParams = await searchParams;
  const chipHref = (job: WorkloadJob) => drawerHref("/workload", rawParams, { clientId: job.clientId, year: job.year });
  const viewer = await requireStaff();
  if (!canViewWorkload(viewer.role)) return <NoPermission />;
  const raw = rawParams.finished;
  const showFinalised = (Array.isArray(raw) ? raw[0] : raw) === "1";

  const now = new Date();
  // Hours, utilisation and last check-in are for Managers and Partners only, and only for people on their clients.
  const teamFigures = isLeadershipRole(viewer.role)
    ? new Map((await teamOverview(viewer, now)).map((member) => [member.id, member]))
    : new Map<string, TeamMember>();
  const [staff, rows] = await Promise.all([
    db.staff.findMany({
      where: { active: true },
      select: { id: true, name: true, role: true, unavailableFrom: true, unavailableTo: true, unavailableReason: true },
    }),
    db.auditJob.findMany({
      where: showFinalised ? {} : openAuditJobWhere,
      select: {
        id: true,
        year: true,
        stage: true,
        createdAt: true,
        client: {
          select: {
            id: true,
            name: true,
            ownerId: true,
            managerId: true,
            partnerId: true,
            seniorId: true,
            assignedStaff: { select: { staffId: true } },
          },
        },
        stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
      },
    }),
  ]);

  const jobs: WorkloadJob[] = rows.map((row) => {
    return {
      id: row.id,
      clientId: row.client.id,
      clientName: row.client.name,
      year: row.year,
      stage: row.stage,
      daysInStage: daysSince(row.stageChanges[0]?.at ?? row.createdAt, now),
      ownerId: row.client.ownerId,
      managerId: row.client.managerId,
      partnerId: row.client.partnerId,
      seniorId: row.client.seniorId,
      assignedStaffIds: row.client.assignedStaff.map((entry) => entry.staffId),
    };
  });
  const { groups, unassigned, totals } = buildWorkload(staff, jobs);
  const awayOf = new Map(staff.map((person) => [person.id, availability(person, now)]));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-navy">
        <span>
          <strong>{totals.open}</strong> open jobs
        </span>
        <span>
          <strong>{totals.stuck}</strong> stuck over 14 days
        </span>
        <span>
          <strong>{unassigned.length}</strong> with nobody assigned
        </span>
        <Link
          href={showFinalised ? "/workload" : "/workload?finished=1"}
          className="text-navy/70 underline"
        >
          {showFinalised ? "Hide finished jobs" : "Show finished jobs"}
        </Link>
      </div>

      {unassigned.length > 0 && (
        <section aria-label="Nobody assigned" className="flex flex-col gap-2 rounded-lg border border-gold bg-white p-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-navy">Nobody assigned yet ({unassigned.length})</h2>
          <div className="flex flex-wrap gap-2">
            {unassigned.map((job) => (
              <JobChip key={job.id} job={job} href={chipHref(job)} />
            ))}
          </div>
        </section>
      )}

      {groups.map((group) => (
        <section key={group.key} aria-label={group.label} className="overflow-hidden rounded-lg border border-line bg-white">
          <h2 className="bg-navy px-3 py-2 text-xs font-bold uppercase tracking-wider text-white">
            {group.label} ({group.members.length})
          </h2>
          <ul className="divide-y divide-line">
            {group.members.map(({ person, jobs: handled }) => {
              const status = awayOf.get(person.id);
              const figures = teamFigures.get(person.id);
              // Partners and Managers oversee the same jobs the team below already shows, so they get counts, not a copy of every job.
              if (OVERSEERS.includes(person.role)) {
                const stuck = handled.filter((job) => job.daysInStage > STUCK_AFTER_DAYS).length;
                return (
                  <li key={person.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3 text-sm">
                    <span className="w-56 font-medium text-navy">{person.name}</span>
                    <span className="text-navy/70">
                      {handled.length} {handled.length === 1 ? "open job" : "open jobs"}
                      {stuck > 0 && <span className="font-medium text-gold-ink"> · {stuck} stuck over 14 days</span>}
                    </span>
                    {status && <AvailabilityBadge {...status} />}
                  </li>
                );
              }
              return (
                <li key={person.id} className="flex flex-col gap-2 p-3 md:flex-row md:gap-4">
                  <div className="flex shrink-0 flex-col items-start gap-1 md:w-56">
                    <span className="font-medium text-navy">{person.name}</span>
                    <span className="text-xs text-navy/60">
                      {ROLE_LABELS[person.role]} · {handled.length} {handled.length === 1 ? "job" : "jobs"}
                    </span>
                    {status && <AvailabilityBadge {...status} />}
                    {figures && (
                      <dl className="mt-1 flex flex-col gap-0.5 text-xs text-navy/70">
                        <div>{figures.hoursThisWeek} h this week</div>
                        <div>
                          Utilisation{" "}
                          {figures.utilisation.percent === null ? "—" : `${figures.utilisation.percent}%`} ({figures.utilisation.billableHours} of{" "}
                          {figures.utilisation.availableHours} h)
                        </div>
                        <div>
                          {figures.lastCheckIn ? (
                            <span className="flex flex-wrap items-center gap-1">
                              Last check-in {formatDateTime(figures.lastCheckIn)}
                              <ActivityBadge lastActivity={figures.lastCheckIn} now={now} />
                            </span>
                          ) : (
                            "No check-ins"
                          )}
                        </div>
                      </dl>
                    )}
                  </div>
                  <div className="flex flex-1 flex-wrap content-start gap-2">
                    {handled.length === 0 ? (
                      <span className="text-sm text-navy/60">No open jobs</span>
                    ) : (
                      handled.map((job) => <JobChip key={job.id} job={job} href={chipHref(job)} />)
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

export default function WorkloadPage({ searchParams }: PageProps<"/workload">) {
  return (
    <PageShell title="Active Portfolio">
      <Suspense fallback={null}>
        <Workload searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <ClientDrawer basePath="/workload" searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
