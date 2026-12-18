import { despatchPending } from "@/lib/jobs/despatch-flag";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { picLine } from "@/lib/clients/pic-line";
import { stillOurClient } from "@/lib/clients/working";
import { BoardColumns, type BoardColumnData } from "@/app/jobs/board-columns";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { JobsTabs } from "@/components/jobs-tabs";
import { daysSince, lastActivity } from "@/lib/checkin/activity";
import { SECRETARIAL_HEADS_UP_STAGES, SECRETARIAL_JOB_STAGES, canChangeClientLeads, canEditClient, canViewClient, clientListFilter } from "@/lib/clients/permissions";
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

function boardHref(view: BoardView, managerId?: string, year?: number) {
  const params = new URLSearchParams({ view });
  if (managerId) params.set("managerId", managerId);
  if (year) params.set("year", String(year));
  return `/jobs?${params.toString()}`;
}

async function JobsBoard({ searchParams }: { searchParams: Promise<RawSearch> }) {
  const viewer = await requireStaff();
  const raw = await searchParams;
  const views = boardViewsFor(viewer.role);
  const view = parseBoardView(viewer.role, Array.isArray(raw.view) ? raw.view[0] : raw.view);
  const filters = parseBoardFilters(raw);
  if (!clientListFilter(viewer, {})) return <NoPermission />;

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
        stage: true,
        createdAt: true,
        despatchedAt: true,
        noDespatch: true,
        client: {
          select: {
            id: true,
            name: true,
            closureCase: { where: { withdrawnAt: null }, select: { type: true, stage: true } },
            ownerId: true,
            managerId: true,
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

  // Secretarial also see the audits just before Final review, read only, so they can plan the MBRS.
  const headsUp = isSecretarialRole(viewer.role)
    ? await db.auditJob.findMany({
        where: { archivedAt: null, client: stillOurClient, stage: { in: [...SECRETARIAL_HEADS_UP_STAGES] } },
        orderBy: [{ year: "desc" }, { createdAt: "asc" }],
        select: { id: true, year: true, stage: true, client: { select: { name: true } } },
      })
    : [];

  const now = new Date();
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
      managedByViewer: row.client.managerId === viewer.id,
      sourcedByViewer: row.client.ownerId === viewer.id,
      lastActivity: lastActivity([row.createdAt, checkIn?.createdAt, change?.at]) ?? row.createdAt,
      daysInStage: daysSince(stageSince, now),
      updated: updatedLabel(touched.at, touched.by, now),
      view: {
        stage: row.stage,
        year: row.year,
        daysInStage: daysSince(stageSince, now),
        client: { managerId: row.client.managerId },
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
  const shown = scopeOf(view).filter((job) => matchesBoardFilters(job.view, filters));
  const columns = boardColumns(shown);
  const data: BoardColumnData[] = BOARD_COLUMNS.map((key) => ({
    key,
    label: COLUMN_LABELS[key],
    cards: columns.get(key)!.map((job) => ({
      id: job.id,
      clientId: job.client.id,
      href: drawerHref("/jobs", { ...raw, view }, { clientId: job.client.id, year: job.year }),
      name: job.client.name,
      closure: job.client.closureCase,
      year: job.year,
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

      {headsUp.length > 0 && (
        <section aria-label="Coming up" className="rounded-lg border border-line bg-white p-4">
          <h2 className="text-sm font-semibold text-navy">Coming up ({headsUp.length})</h2>
          <p className="mb-3 text-xs text-navy/80">
            These audits are close to Final review. Plan the MBRS and get ready to acknowledge the report and the XBRL. You can open them once they reach Final review.
          </p>
          <ul className="divide-y divide-line text-sm text-navy">
            {headsUp.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span>
                  {job.client.name} <span className="text-navy/80">· FY {job.year}</span>
                </span>
                <span className="text-xs text-navy/80">{job.stage ? STAGE_LABELS[job.stage] : ""}</span>
              </li>
            ))}
          </ul>
        </section>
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
