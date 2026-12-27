import { ambiguousYears, fyLabel } from "@/lib/periods/label";
import { despatchPending } from "@/lib/jobs/despatch-flag";
import { JOINT_NOW, isManagerOf } from "@/lib/clients/manager-of";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { picLine } from "@/lib/clients/pic-line";
import { stillOurClient } from "@/lib/clients/working";
import { todayDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { getSettings } from "@/lib/settings/service";
import { historicallyLodged, lodgementDates, lodgementStatus } from "@/lib/status/lodgement";
import { backlogYears } from "@/lib/jobs/backlog";
import { PORTFOLIO_LABELS, PORTFOLIO_SHOW, parseShow, portfolioFlags } from "@/lib/jobs/portfolio";
import { SecretarialJobs } from "@/app/jobs/secretarial-jobs";
import { BoardColumns, type BoardColumnData } from "@/app/jobs/board-columns";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { JobsTabs } from "@/components/jobs-tabs";
import { daysSince, lastActivity } from "@/lib/checkin/activity";
import { SECRETARIAL_JOB_STAGES, canChangeClientLeads, canEditClient, canViewClient, clientListFilter } from "@/lib/clients/permissions";
import { isSecretarialRole } from "@/lib/roles";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import {
  BOARD_COLUMNS,
  boardViewLabel,
  type BoardColumnKey,
  type BoardView,
  boardColumns,
  boardViewsFor,
  daysInStageTone,
  matchesBoardFilters,
  parseBoardFilters,
  parseBoardView,
} from "@/lib/jobs/board";
import { STAGE_LABELS } from "@/lib/jobs/stages";
import { updatedLabel } from "@/lib/clients/list";
import { drawerHref } from "@/lib/jobs/drawer";
import { ClientDrawer } from "@/app/drawer/client-drawer";
import { MANAGER_ROLES, PIC_ROLES } from "@/lib/roles";

export const metadata: Metadata = { title: "Jobs" };

type RawSearch = Record<string, string | string[] | undefined>;

const COLUMN_LABELS: Record<BoardColumnKey, string> = { NOT_STARTED: "Not started", ...STAGE_LABELS };
const selectClass = "rounded-md border border-line bg-white px-3 py-2 text-sm text-navy";

function boardHref(view: BoardView, managerId?: string, year?: number, group?: string, fye?: number) {
  const params = new URLSearchParams({ view });
  if (group) params.set("group", group);
  if (fye) params.set("fye", String(fye));
  if (managerId) params.set("managerId", managerId);
  if (year) params.set("year", String(year));
  return `/jobs?${params.toString()}`;
}

type PortfolioRow = { id: string; name: string; counts: number[]; href: string; selected: boolean };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// Who is carrying what, and who is stuck, by Manager or by company year end. Each figure opens those jobs below.
function Portfolios({ rows, by, show, tabs }: { rows: PortfolioRow[]; by: "manager" | "yearend"; show?: string; tabs: { key: string; label: string; href: string }[] }) {
  return (
    <section aria-label="Summary" className="overflow-x-auto rounded-xl border border-line bg-white">
      <nav aria-label="Group by" className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-sm">
        <span className="font-semibold text-navy">Group by:</span>
        {tabs.map((tab) => (
          <Link key={tab.key} href={tab.href} aria-current={by === tab.key ? "page" : undefined} className={`rounded-full border px-4 py-1.5 font-medium ${by === tab.key ? "border-navy bg-navy text-white" : "border-line bg-white text-navy hover:border-cobalt"}`}>
            {tab.label}
          </Link>
        ))}
      </nav>
      <table className="w-full min-w-[40rem] text-left text-navy">
        <thead>
          <tr className="border-b border-line text-sm">
            <th className="px-3 py-2">{by === "manager" ? "Manager" : "Company year end"}</th>
            {PORTFOLIO_SHOW.map((key) => (
              <th key={key} className="px-3 py-2">
                {PORTFOLIO_LABELS[key]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={`border-b border-line last:border-0 ${row.selected ? "bg-readonly" : ""}`}>
              <th scope="row" className="px-3 py-2 text-base font-semibold">
                {row.name}
              </th>
              {row.counts.map((count, index) => {
                const key = PORTFOLIO_SHOW[index];
                const warn = count > 0 && (key === "stuck" || key === "overdue" || key === "preAuditLate");
                return (
                  <td key={key} className="px-3 py-2">
                    {count === 0 ? (
                      <span className="text-navy/60">0</span>
                    ) : (
                      <Link
                        href={`${row.href}&show=${key}`}
                        aria-current={row.selected && show === key ? "true" : undefined}
                        className={`inline-block min-w-12 rounded-md border px-3 py-1 text-center text-lg font-bold underline ${warn ? "border-red-700 bg-red-50 text-red-800" : "border-line text-cobalt"}`}
                      >
                        {warn ? "▲ " : ""}
                        {count}
                      </Link>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {by === "manager" && <p className="px-3 py-2 text-xs text-navy/80">A company with joint Managers is counted under each of them.</p>}
    </section>
  );
}

async function JobsBoard({ searchParams }: { searchParams: Promise<RawSearch> }) {
  const viewer = await requireStaff();
  const raw = await searchParams;
  const views = boardViewsFor(viewer.role);
  const view = parseBoardView(viewer.role, Array.isArray(raw.view) ? raw.view[0] : raw.view);
  const filters = parseBoardFilters(raw);
  if (!clientListFilter(viewer, {})) return <NoPermission />;
  // Secretarial get a simple list of their own, not the board.
  if (isSecretarialRole(viewer.role)) return <SecretarialJobs viewer={viewer} filter={typeof raw.secretarial === "string" ? raw.secretarial : ""} />;

  const ambiguous = await ambiguousYears();
  const [rows, managers, seniors] = await Promise.all([
    db.auditJob.findMany({
      // Archived audits are off the board; they stay on the client's page.
      where: {
        archivedAt: null,
        client: stillOurClient,
        ...(isSecretarialRole(viewer.role) ? { stage: { in: [...SECRETARIAL_JOB_STAGES] } } : {}),
      },
      select: {
        id: true,
        year: true,
        clientId: true,
        period: { select: { endsOn: true } },
        stage: true,
        createdAt: true,
        preAuditDeadline: true,
        mbrsSubmittedAt: true,
        despatchedAt: true,
        noDespatch: true,
        client: {
          select: {
            id: true,
            name: true,
            entityType: true,
            fyeDay: true,
            fyeMonth: true,
            closureCase: { where: { withdrawnAt: null }, select: { type: true, stage: true } },
            ownerId: true,
            managerId: true,
            jointManagers: JOINT_NOW,
            partnerId: true,
            seniorId: true,
            manager: { select: { name: true } },
            senior: { select: { name: true } },
            assignedStaff: { select: { staffId: true, staff: { select: { name: true } } } },
          },
        },
        checkIns: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true, staff: { select: { name: true } } } },
        stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true, by: { select: { name: true } } } },
      },
    }),
    db.staff.findMany({ where: { role: { in: [...MANAGER_ROLES] }, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.staff.findMany({ where: { role: { in: [...PIC_ROLES] }, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  const now = new Date();
  // Older years still being audited, per company (the same backlog rule the company's page uses).
  const byClient = new Map<string, typeof rows>();
  for (const row of rows) byClient.set(row.clientId, [...(byClient.get(row.clientId) ?? []), row]);
  const backlog = new Map([...byClient].map(([id, list]) => [id, backlogYears(list[0].client, list.map((row) => ({ year: row.year, endsOn: row.period?.endsOn.toISOString().slice(0, 10), stage: row.stage })), todayInMyt(now))]));
  const lodgement = await lodgementDates(await getSettings());
  const recorded = await historicallyLodged();
  const jobs = rows.map((row) => {
    const change = row.stageChanges[0];
    const checkIn = row.checkIns[0];
    // Days in stage count from the last move; the "updated" line also counts check-ins.
    const stageSince = change?.at ?? row.createdAt;
    const touched = [
      { at: row.createdAt, by: null as string | null },
      ...(change ? [{ at: change.at, by: change.by.name }] : []),
      ...(checkIn ? [{ at: checkIn.createdAt, by: checkIn.staff.name }] : []),
    ].sort((a, b) => b.at.getTime() - a.at.getTime())[0];
    const assignedStaffIds = row.client.assignedStaff.map((entry) => entry.staffId);
    return {
      ...row,
      // The jobs on the viewer's own clients; "All Firm Jobs" is every job.
      mine: canViewClient(viewer, { ...row.client, assignedStaffIds }),
      managedByViewer: isManagerOf(viewer.id, row.client),
      sourcedByViewer: row.client.ownerId === viewer.id,
      lastActivity: lastActivity([row.createdAt, checkIn?.createdAt, change?.at]) ?? row.createdAt,
      daysInStage: daysSince(stageSince, now),
      flags: portfolioFlags({ stage: row.stage, daysInStage: daysSince(stageSince, now), preAuditDeadline: row.preAuditDeadline, year: row.year, lodgement: row.client.entityType === "SDN_BHD" && row.period && !row.mbrsSubmittedAt ? lodgementStatus({ due: lodgement(row.clientId, row.period.endsOn.toISOString().slice(0, 10)), stage: row.stage, backlog: (backlog.get(row.clientId) ?? []).includes(row.year), recorded: recorded.has(`${row.clientId}|${row.period.endsOn.toISOString().slice(0, 10)}`) }, todayInMyt(now)) : null }, backlog.get(row.clientId) ?? [], todayDate(now)),
      updated: updatedLabel(touched.at, touched.by, now),
      view: {
        stage: row.stage,
        year: row.year,
        daysInStage: daysSince(stageSince, now),
        client: { managerId: row.client.managerId, jointManagers: row.client.jointManagers },
      },
    };
  });

  const scopeOf = (option: BoardView) => {
    if (option === "firm") return jobs;
    if (option === "managed") return jobs.filter((job) => job.managedByViewer);
    if (option === "sourced") return jobs.filter((job) => job.sourcedByViewer);
    return jobs.filter((job) => job.mine);
  };
  const years = [...new Set(scopeOf(view).map((job) => job.year))].sort((a, b) => b - a);
  const show = parseShow(Array.isArray(raw.show) ? raw.show[0] : raw.show);
  // Company year end month: a filter, and the other way to group the Partner's summary.
  const fye = Number(raw.fye) >= 1 && Number(raw.fye) <= 12 ? Number(raw.fye) : undefined;
  const group: "manager" | "yearend" = raw.group === "yearend" ? "yearend" : "manager";
  const inYearEnd = (job: (typeof jobs)[number]) => !fye || job.client.fyeMonth === fye;
  const shown = scopeOf(view).filter((job) => matchesBoardFilters(job.view, filters) && inYearEnd(job) && (!show || job.flags[show]));
  // For the Partner: the load per Manager or per year end, counted from the same jobs as the board, so the numbers match what a click shows.
  const countsOf = (list: typeof jobs) => PORTFOLIO_SHOW.map((key) => list.filter((job) => job.flags[key]).length);
  const portfolios: PortfolioRow[] =
    viewer.role !== "PARTNER"
      ? []
      : group === "manager"
        ? managers
            .map((manager) => ({
              id: manager.id,
              name: manager.name,
              counts: countsOf(scopeOf(view).filter((job) => matchesBoardFilters(job.view, { ...filters, managerId: manager.id }))),
              href: boardHref(view, manager.id, filters.year, group),
              selected: filters.managerId === manager.id,
            }))
            .filter((row) => row.counts.some((count) => count > 0))
            .sort((a, b) => b.counts[2] - a.counts[2] || b.counts[5] - a.counts[5] || b.counts[0] - a.counts[0] || a.name.localeCompare(b.name))
        : MONTHS.map((name, index) => ({
            id: String(index + 1),
            name,
            counts: countsOf(scopeOf(view).filter((job) => matchesBoardFilters(job.view, filters) && job.client.fyeMonth === index + 1)),
            href: boardHref(view, filters.managerId, filters.year, group, index + 1),
            selected: fye === index + 1,
          })).filter((row) => row.counts[0] > 0);
  const columns = boardColumns(shown);
  const data: BoardColumnData[] = BOARD_COLUMNS.map((key) => ({
    key,
    label: COLUMN_LABELS[key],
    cards: columns.get(key)!.map((job) => ({
      id: job.id,
      clientId: job.client.id,
      href: drawerHref("/jobs", { ...raw, view }, { clientId: job.client.id, year: job.year, periodEnd: ambiguous.has(`${job.clientId}|${job.year}`) ? job.period?.endsOn.toISOString().slice(0, 10) : null }),
      name: job.client.name,
      closure: job.client.closureCase,
      year: job.year,
      fy: fyLabel(job, ambiguous),
      people: `${picLine(job.client.senior?.name, job.client.assignedStaff.map((row) => row.staff.name), "No PIC")} / ${job.client.manager?.name ?? "No Manager"}`,
      days: job.daysInStage,
      despatchNotDone: despatchPending({ kind: "audit", stage: job.stage, despatchedAt: job.despatchedAt, noDespatch: job.noDespatch, finishedAt: job.stageChanges[0]?.at ?? job.createdAt }),
      tone: daysInStageTone(job.daysInStage),
      updated: job.updated,
      editable: canEditClient(viewer, job.client),
      sourced: job.sourcedByViewer && !job.managedByViewer,
    })),
  }));
  const anyEditable = data.some((column) => column.cards.some((card) => card.editable));

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-navy/80">Open a job to move its stage.</p>

      {views.length > 1 && (
        <nav aria-label="Queue" className="flex flex-wrap items-center gap-1 text-sm">
          {views.map((option) => {
            const count = scopeOf(option).filter((job) => matchesBoardFilters(job.view, filters)).length;
            return (
              <Link
                key={option}
                href={boardHref(option, filters.managerId, filters.year)}
                aria-current={view === option ? "page" : undefined}
                className={
                  view === option
                    ? "rounded-md bg-cobalt px-3 py-1.5 text-white"
                    : "rounded-md border border-line bg-white px-3 py-1.5 text-navy hover:border-cobalt"
                }
              >
                {boardViewLabel(option, viewer.role)} ({count})
              </Link>
            );
          })}
        </nav>
      )}
      {views.length === 1 && <p className="text-sm font-medium text-navy">{boardViewLabel(view, viewer.role)}</p>}

      <form className="flex flex-wrap items-end gap-3 text-sm">
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="group" value={group} />
        <label className="flex flex-col gap-1 text-navy">
          Manager
          <select name="managerId" defaultValue={filters.managerId ?? ""} className={selectClass}>
            <option value="">All</option>
            {managers.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-navy">
          FY Year
          <select name="year" defaultValue={filters.year ?? ""} className={selectClass}>
            <option value="">All</option>
            {years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded-md bg-cobalt px-5 py-2 font-semibold text-white hover:bg-navy">
          Apply
        </button>
        <Link href={boardHref(view)} className="py-2 text-navy/80 underline">
          Clear
        </Link>
      </form>
      {viewer.role === "PARTNER" && (
        <Portfolios
          rows={portfolios}
          by={group}
          show={show}
          tabs={[
            { key: "manager", label: "Manager", href: boardHref(view, undefined, filters.year, "manager") },
            { key: "yearend", label: "Year end", href: boardHref(view, undefined, filters.year, "yearend") },
          ]}
        />
      )}
      {(show || fye) && (
        <p className="text-sm font-semibold text-navy">
          Showing only: {[fye ? `year end ${MONTHS[fye - 1]}` : "", show ? PORTFOLIO_LABELS[show] : ""].filter(Boolean).join(" · ")} ({shown.length}).{" "}
          <Link href={boardHref(view, undefined, filters.year, group)} className="text-cobalt underline">
            Show all
          </Link>
        </p>
      )}
      <BoardColumns
        columns={data}
        canSelect={anyEditable}
        managers={managers}
        seniors={seniors}
        canChangeManager={canChangeClientLeads(viewer)}
      />
    </div>
  );
}

export default function JobsBoardPage({ searchParams }: PageProps<"/jobs">) {
  return (
    <PageShell title="Jobs">
      <Suspense fallback={null}>
        <JobsTabs active="audit" />
      </Suspense>
      <Suspense fallback={null}>
        <JobsBoard searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <ClientDrawer basePath="/jobs" searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
