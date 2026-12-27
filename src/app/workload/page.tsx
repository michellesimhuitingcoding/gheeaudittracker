import { ambiguousYears, fyLabel } from "@/lib/periods/label";
import type { Metadata } from "next";
import { JOINT_NAMED, managerLabel } from "@/lib/clients/manager-of";
import Link from "next/link";
import { Suspense } from "react";
import { stillOurClient } from "@/lib/clients/working";
import { ActivityBadge } from "@/components/activity-badge";
import { AvailabilityBadge } from "@/components/availability-badge";
import { formatDateTime, todayInMyt } from "@/lib/format";
import { CommercialCells, CommercialHeads, SummaryLine } from "@/components/commercial-figures";
import { commercialOverview, type CommercialOverview, type PersonPortfolios } from "@/lib/commercial/portfolio";
import { mayListFees } from "@/lib/commercial/permissions";
import { teamOverview, type TeamMember } from "@/lib/team/service";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { PlanningTabsBar } from "@/components/planning-tabs";
import { StatusPill } from "@/components/ui";
import { availability } from "@/lib/away/status";
import { daysSince } from "@/lib/checkin/activity";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { STUCK_AFTER_DAYS, daysInStageTone } from "@/lib/jobs/board";
import type { Role } from "@/generated/prisma/enums";
import { preAuditStatusText, preAuditWaitFor } from "@/lib/preaudit/next";
import { openAuditJobWhere, stageLabel } from "@/lib/jobs/stages";
import { stageTone } from "@/lib/status-tones";
import { ClientDrawer } from "@/app/drawer/client-drawer";
import { openTaxJobWhere, taxStageName } from "@/lib/tax/forms";
import { taxFormName } from "@/lib/tax/summary";
import { drawerHref } from "@/lib/jobs/drawer";
import { MANAGER_ROLES, ROLE_LABELS, isLeadershipRole } from "@/lib/roles";
import { mayReadAwayReason } from "@/lib/planning/capacity";
import { newestPeriodTeams } from "@/lib/planning/capacity-service";
import { buildWorkload, canViewWorkload, type WorkloadJob } from "@/lib/workload/workload";

export const metadata: Metadata = { title: "Job Planning & Allocation" };

const OVERSEERS: readonly Role[] = MANAGER_ROLES;

// A person's companies: separate counts as PIC, as assistant and as Manager, each company once, with the fee mix.
function PersonCommercial({ portfolios, managerLike }: { portfolios: PersonPortfolios | undefined; managerLike: boolean }) {
  if (!portfolios) return null;
  const main = managerLike ? portfolios.managing : portfolios.pic;
  return (
    <div className="mt-1 flex flex-col gap-1 text-xs text-navy/80">
      <span>
        {managerLike ? `${portfolios.managing.companies} ${portfolios.managing.companies === 1 ? "company" : "companies"} managed` : `${portfolios.pic.companies} companies as PIC · ${portfolios.assisting.companies} as assistant`}
        {main.dormant > 0 && ` · ${main.dormant} dormant`}
      </span>
      {main.withFigures < main.companies && <span>Sales and fees are shown for {main.withFigures} of these companies. You may not see the others.</span>}
      {main.withFigures > 0 && <SummaryLine summary={main.summary} />}
    </div>
  );
}

const TYPES = [
  { key: "", label: "All companies", entityTypes: null },
  { key: "sdn", label: "Sdn Bhd", entityTypes: ["SDN_BHD"] },
  { key: "sole", label: "Sole proprietor, partnership & association", entityTypes: ["ENTERPRISE", "PARTNERSHIP", "ASSOCIATION"] },
];

function JobChip({ job, href }: { job: WorkloadJob; href: string }) {
  return (
    <Link href={href} className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-line bg-alabaster px-2.5 py-1.5 text-sm hover:border-cobalt">
      <span className="font-medium text-navy">{job.clientName}</span>
      <span className="text-xs text-navy/80">{job.tax ? job.tax.name : `Audit ${job.fy ?? `FY ${job.year}`}`}</span>
    </Link>
  );
}

function JobTable({ personId, jobs, hrefOf, commercial }: { personId: string; jobs: WorkloadJob[]; hrefOf: (job: WorkloadJob) => string; commercial: CommercialOverview | null }) {
  return (
    <div className="w-full min-w-0 overflow-x-auto">
      <table className="data-table fit-table">
        <thead>
          <tr>
            <th>Client</th>
            <th>Job</th>
            <th>Stage</th>
            <th>Days</th>
            <th>Manager</th>
            {commercial && <CommercialHeads />}
            <th>Allocated by</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => (
            <tr key={job.id}>
              <td>
                <Link href={hrefOf(job)} className="font-medium underline">
                  {job.clientName}
                </Link>
              </td>
              <td>{job.tax ? job.tax.name : `Audit ${job.fy ?? `FY ${job.year}`}`}</td>
              <td>
                <StatusPill tone={job.tax ? "muted" : stageTone(job.stage)}>{job.tax ? job.tax.stage : stageLabel(job.stage)}</StatusPill>
                {job.preAuditText && (
                  <Link href={`/jobs/${job.id}/pre-audit`} className="mt-1 block text-xs text-navy/80 underline">
                    {job.preAuditText}
                  </Link>
                )}
              </td>
              <td>
                <StatusPill tone={daysInStageTone(job.daysInStage)}>{job.daysInStage}d</StatusPill>
              </td>
              <td>{job.managerName ?? "—"}</td>
              {commercial && <CommercialCells row={commercial.byClient.get(job.clientId)} />}
              <td>{job.allocatedBy?.[personId] ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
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
  // Hours, utilisation and last work are for Managers and Partners only, and only for people on their clients.
  const teamFigures = isLeadershipRole(viewer.role)
    ? new Map((await teamOverview(viewer, now)).map((member) => [member.id, member]))
    : new Map<string, TeamMember>();
  const clientPeople = {
    id: true,
    name: true,
    entityType: true,
    ownerId: true,
    managerId: true,
    jointManagers: JOINT_NAMED,
    partnerId: true,
    seniorId: true,
    manager: { select: { name: true } },
    seniorAllocatedBy: { select: { name: true } },
    assignedStaff: { select: { staffId: true, allocatedBy: { select: { name: true } } } },
  } as const;
  const ambiguous = await ambiguousYears();
  const [staff, rows, taxRows] = await Promise.all([
    db.staff.findMany({
      where: { active: true },
      select: { id: true, name: true, role: true, unavailableFrom: true, unavailableTo: true, unavailableReason: true },
    }),
    db.auditJob.findMany({
      where: { AND: [showFinalised ? {} : openAuditJobWhere, { client: stillOurClient }] },
      select: {
        id: true,
        year: true,
        clientId: true,
        period: { select: { endsOn: true } },
        periodId: true,
        preAudit: { select: { state: true, currentNumber: true, delegatedToId: true, delegatedVersion: true } },
        stage: true,
        createdAt: true,
        client: { select: clientPeople },
        stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
      },
    }),
    db.taxJob.findMany({
      where: { AND: [showFinalised ? {} : openTaxJobWhere, { client: stillOurClient }] },
      select: {
        id: true,
        form: true,
        title: true,
        stage: true,
        periodEnd: true,
        periodId: true,
        createdAt: true,
        client: { select: clientPeople },
        stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
      },
    }),
  ]);

  const peopleOf = (client: (typeof rows)[number]["client"]) => ({
    clientId: client.id,
    clientName: client.name,
    ownerId: client.ownerId,
    managerId: client.managerId,
    jointManagerIds: client.jointManagers.map((entry) => entry.staffId),
    partnerId: client.partnerId,
    seniorId: client.seniorId,
    assignedStaffIds: client.assignedStaff.map((entry) => entry.staffId),
    managerName: managerLabel(client.manager?.name, client.jointManagers),
    allocatedBy: Object.fromEntries([
      ...client.assignedStaff.flatMap((entry) => (entry.allocatedBy ? [[entry.staffId, entry.allocatedBy.name]] : [])),
      ...(client.seniorId && client.seniorAllocatedBy ? [[client.seniorId, client.seniorAllocatedBy.name]] : []),
    ]),
  });
  // Two returns of the same kind for one calendar year (a short period) show their year end.
  const taxCount = new Map<string, number>();
  for (const row of taxRows) {
    const key = `${row.client.id}|${row.form}|${row.title}|${row.periodEnd.getUTCFullYear()}`;
    taxCount.set(key, (taxCount.get(key) ?? 0) + 1);
  }
  const sameTaxYear = new Set([...taxCount].filter(([, count]) => count > 1).map(([key]) => key));
  // Each job is shown under the team recorded for its own financial period; a later team change does not move it.
  const periodTeams = await newestPeriodTeams([...rows.map((row) => row.periodId), ...taxRows.map((row) => row.periodId)]);
  const teamFor = (periodId: string | null, people: ReturnType<typeof peopleOf>) => {
    const team = periodId ? periodTeams.get(periodId) : undefined;
    if (!team) return people;
    return { ...people, managerId: team.managerIds[0] ?? null, jointManagerIds: team.managerIds.slice(1), seniorId: team.seniorId, assignedStaffIds: team.assistantIds, managerName: team.managerIds.map((id) => staffName.get(id)).filter(Boolean).join(" & ") || null };
  };
  const waits = await preAuditWaitFor(rows.filter((row) => row.stage === "PRE_AUDIT"));
  const staffName = new Map(staff.map((row) => [row.id, row.name]));
  const jobs: WorkloadJob[] = [
    ...rows.map((row) => ({
      ...teamFor(row.periodId, peopleOf(row.client)),
      id: row.id,
      year: row.year,
      fy: fyLabel(row, ambiguous),
      stage: row.stage,
      preAuditText: row.stage === "PRE_AUDIT" ? preAuditStatusText(waits.get(row.id), (id) => staffName.get(id) ?? "the named Manager") : undefined,
      daysInStage: daysSince(row.stageChanges[0]?.at ?? row.createdAt, now),
    })),
    ...taxRows.map((row) => ({
      ...teamFor(row.periodId, peopleOf(row.client)),
      id: row.id,
      year: row.periodEnd.getUTCFullYear(),
      stage: null,
      daysInStage: daysSince(row.stageChanges[0]?.at ?? row.createdAt, now),
      tax: {
        name: `${taxFormName(row)} ${row.periodEnd.getUTCFullYear()}${sameTaxYear.has(`${row.client.id}|${row.form}|${row.title}|${row.periodEnd.getUTCFullYear()}`) ? ` (year end ${row.periodEnd.toISOString().slice(0, 10).split("-").reverse().join("/")})` : ""}`,
        stage: taxStageName(row.stage, row.form, row.client.entityType),
      },
    })),
  ];
  // Company type filter for the job lists. Sales and fee totals are not filtered.
  const type = TYPES.find((option) => option.key === rawParams.type) ?? TYPES[0];
  const ofType = new Set([...rows, ...taxRows].filter((row) => !type.entityTypes || type.entityTypes.includes(row.client.entityType)).map((row) => row.id));
  const { groups, unassigned, totals } = buildWorkload(staff, jobs.filter((job) => ofType.has(job.id)));
  const listHref = (next: { type?: string; finished?: boolean; plan?: number }) => {
    const query = new URLSearchParams();
    const typeKey = next.type ?? type.key;
    if (typeKey) query.set("type", typeKey);
    if (next.finished ?? showFinalised) query.set("finished", "1");
    if (next.plan ?? planParam) query.set("plan", String(next.plan ?? planParam));
    return query.size ? `/workload?${query}` : "/workload";
  };
  // Sales and agreed fees are for Managers, Partners and the Admin side only, and only for companies the person may see.
  const thisYear = Number(todayInMyt().slice(0, 4));
  const planParam = Number(Array.isArray(rawParams.plan) ? rawParams.plan[0] : rawParams.plan);
  const planYear = planParam >= thisYear - 1 && planParam <= thisYear + 2 ? planParam : thisYear;
  const commercial = mayListFees(viewer.role) ? await commercialOverview(viewer, planYear) : null;
  // Dates for everyone; the reason only for the person, the Manager grades, Partners and the Master Admin.
  const readReason = (id: string) => mayReadAwayReason(viewer, id, isLeadershipRole);
  const awayOf = new Map(staff.map((person) => [person.id, availability(readReason(person.id) ? person : { ...person, unavailableReason: null }, now)]));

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
          href={listHref({ finished: !showFinalised })}
          className="text-navy/80 underline"
        >
          {showFinalised ? "Hide finished jobs" : "Show finished jobs"}
        </Link>
        {(isLeadershipRole(viewer.role) || viewer.role === "MASTER_ADMIN") && (
          <Link href="/workload/handover" className="font-semibold text-cobalt underline">
            Resignation handover
          </Link>
        )}
      </div>

      <nav aria-label="Company type" className="flex flex-wrap items-center gap-2 text-sm">
        {TYPES.map((option) => (
          <Link key={option.key} href={listHref({ type: option.key })} aria-current={option === type ? "true" : undefined} className={`rounded-full border px-4 py-1.5 font-medium ${option === type ? "border-navy bg-navy text-white" : "border-line bg-white text-navy hover:border-cobalt"}`}>
            {option.label}
          </Link>
        ))}
      </nav>

      {commercial && (
        <section aria-label="Sales and agreed fees" className="flex flex-col gap-2 rounded-lg border border-line bg-white p-3">
          <div className="flex flex-wrap items-center gap-3 text-sm text-navy">
            <h2 className="text-sm font-bold uppercase tracking-wider">Sales and agreed fees, year ending {planYear}</h2>
            {[thisYear, thisYear + 1].map((year) => (
              <Link key={year} href={listHref({ plan: year })} className={year === planYear ? "font-semibold underline" : "text-navy/80 underline"}>
                {year}
              </Link>
            ))}
          </div>
          <p className="text-sm text-navy">
            <strong>{commercial.firm.companies}</strong> companies ({commercial.firm.dormant} dormant), each counted once. Figures are shown for {commercial.firm.withFigures} of them.
          </p>
          <SummaryLine summary={commercial.firm.summary} />
          <p className="text-xs text-navy/80">
            Confirmed is the figure for this year. Carried forward is an earlier year&rsquo;s confirmed figure, shown only as a guide. A person&rsquo;s totals below count their own companies, so they do not add up to this total. Company counts are everyone&rsquo;s whole workload; sales and fees add up only for companies you may see.
          </p>
        </section>
      )}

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
                    <span className="text-navy/80">
                      {handled.length} {handled.length === 1 ? "open job" : "open jobs"}
                      {stuck > 0 && <span className="font-medium text-gold-ink"> · {stuck} stuck over 14 days</span>}
                    </span>
                    {status && <AvailabilityBadge {...status} />}
                    {commercial && (
                      <div className="basis-full">
                        <PersonCommercial portfolios={commercial.byPerson.get(person.id)} managerLike />
                      </div>
                    )}
                  </li>
                );
              }
              return (
                <li key={person.id} className="flex flex-col gap-2 p-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-medium text-navy">{person.name}</span>
                    <span className="text-xs text-navy/80">
                      {ROLE_LABELS[person.role]} · {handled.length} {handled.length === 1 ? "job" : "jobs"}
                    </span>
                    {status && <AvailabilityBadge {...status} />}
                    {commercial && <PersonCommercial portfolios={commercial.byPerson.get(person.id)} managerLike={false} />}
                    {figures && (
                      <dl className="mt-1 flex flex-col gap-0.5 text-xs text-navy/80">
                        <div>{figures.hoursThisWeek} h this week</div>
                        <div>
                          Utilisation{" "}
                          {figures.utilisation.percent === null ? "—" : `${figures.utilisation.percent}%`} ({figures.utilisation.billableHours} of{" "}
                          {figures.utilisation.availableHours} h)
                        </div>
                        <div>
                          {figures.lastCheckIn ? (
                            <span className="flex flex-wrap items-center gap-1">
                              Last worked on a job {formatDateTime(figures.lastCheckIn)}
                              <ActivityBadge lastActivity={figures.lastCheckIn} now={now} />
                            </span>
                          ) : (
                            "No work recorded"
                          )}
                        </div>
                      </dl>
                    )}
                  </div>
                  {handled.length === 0 ? (
                    <span className="flex-1 text-sm text-navy/80">No open jobs</span>
                  ) : (
                    <JobTable personId={person.id} jobs={handled} hrefOf={chipHref} commercial={commercial} />
                  )}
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
    <PageShell title="Job Planning & Allocation">
      <Suspense fallback={null}>
        <PlanningTabsBar active="allocation" />
      </Suspense>
      <Suspense fallback={null}>
        <Workload searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <ClientDrawer basePath="/workload" searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
