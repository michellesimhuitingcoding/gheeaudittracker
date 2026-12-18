import type { Metadata } from "next";
import { closedClient, stillOurClient } from "@/lib/clients/working";
import { openTaxJobWhere } from "@/lib/tax/forms";
import Link from "next/link";
import { Suspense } from "react";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable } from "@/components/ui";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { COUNTS } from "@/lib/counts/kinds";
import { todayInMyt } from "@/lib/format";
import { monthToDateUtilisation } from "@/lib/timecost/service";
import { ROLE_LABELS } from "@/lib/roles";
import { TAX_FORM_LABELS } from "@/lib/tax/forms";
import { frequentNotes } from "@/lib/timesheet/frequent";
import {
  CATEGORY_LABELS,
  TIMESHEET_ROLES,
  assignedClientWhere,
  canCoverFirmJobs,
  timesheetCategories,
} from "@/lib/timesheet/permissions";
import { canViewTimesheetOf } from "@/lib/timesheet/visibility";
import { addHours, shiftDate, weekDays, weekStart } from "@/lib/timesheet/week";
import { LOCK_LABELS } from "@/lib/timesheet/lock";
import { addTimesheetEntryAction, removeTimesheetEntryAction, updateTimesheetEntryAction } from "./actions";
import { EntryForm, RemoveEntryButton } from "./timesheet-forms";

export const metadata: Metadata = { title: "Timesheet" };

type Search = { job?: string | string[]; date?: string | string[]; staff?: string | string[]; view?: string | string[] };

function parseDate(value: string | string[] | undefined, today: string): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return today;
  const date = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) return today;
  return raw > today ? today : raw;
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function Timesheet({ searchParams }: { searchParams: Promise<Search> }) {
  const viewer = await requireStaff();
  const search = await searchParams;
  const canLog = timesheetCategories(viewer.role).length > 0;

  // You can read the timesheets the visibility table allows; only your own can be changed.
  const everyone = await db.staff.findMany({
    where: { active: true, role: { in: [...TIMESHEET_ROLES] } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, role: true },
  });
  const people = everyone.filter((person) => canViewTimesheetOf(viewer, person));
  const requested = first(search.staff);
  const subject = people.find((person) => person.id === requested) ?? (canLog ? viewer : people[0]);
  if (!subject) return <p className="text-navy/70">There are no timesheets for you to view.</p>;
  const isOwn = subject.id === viewer.id;
  const allowed = isOwn ? timesheetCategories(viewer.role) : [];

  const today = todayInMyt();
  const date = parseDate(search.date, today);
  const jobSelect = {
    id: true,
    year: true,
    client: { select: { name: true, needsStockCount: true, needsCashCount: true, needsPpeSighting: true } },
  } as const;
  const jobOrder = [{ client: { name: "asc" } }, { year: "desc" }] as const;
  const canCover = isOwn && canCoverFirmJobs(viewer.role);
  const staffQuery = isOwn ? "" : `&staff=${subject.id}`;
  const view = first(search.view) === "week" ? "week" : "list";
  const start = weekStart(date);
  const href = (params: { date?: string; view?: string }) =>
    `/timesheet?date=${params.date ?? date}&view=${params.view ?? view}${staffQuery}`;

  const taxSelect = { id: true, form: true, title: true, periodEnd: true, client: { select: { name: true } } } as const;
  const [jobs, firmJobs, history, entries, utilisation, weekEntries, recent, taxJobs, firmTaxJobs, adminClients, firmAdminClients] = await Promise.all([
    // Work and Overtime are limited to the jobs you are assigned to.
    isOwn
      ? db.auditJob.findMany({
          where: { client: { ...assignedClientWhere(viewer.id), ...stillOurClient }, timesheetLock: "OPEN" },
          orderBy: [...jobOrder],
          select: jobSelect,
        })
      : [],
    canCover
      ? db.auditJob.findMany({ where: { timesheetLock: "OPEN", client: stillOurClient }, orderBy: [...jobOrder], select: jobSelect })
      : [],
    // Your own past notes, to learn the phrases you use most.
    isOwn
      ? db.timesheetEntry.findMany({
          where: { staffId: subject.id, note: { not: null } },
          orderBy: { createdAt: "desc" },
          take: 2000,
          select: { category: true, note: true, createdAt: true },
        })
      : [],
    db.timesheetEntry.findMany({
      where: { staffId: subject.id, date: new Date(`${date}T00:00:00Z`) },
      orderBy: { createdAt: "asc" },
      include: {
        job: { select: { year: true, timesheetLock: true, timeLockedTo: true, client: { select: { name: true } } } },
        taxJob: { select: { ...taxSelect, timesheetLock: true, timeLockedTo: true } },
        client: { select: { name: true } },
      },
    }),
    // Partners log overtime only, so utilisation does not apply to them.
    subject.role === "PARTNER" ? null : monthToDateUtilisation([subject.id]).then((rows) => rows.get(subject.id)!),
    view === "week"
      ? db.timesheetEntry.findMany({
          where: { staffId: subject.id, date: { gte: new Date(`${start}T00:00:00Z`), lte: new Date(`${shiftDate(start, 6)}T00:00:00Z`) } },
          select: {
            date: true,
            hours: true,
            category: true,
            aiAssisted: true,
            jobId: true,
            taxJobId: true,
            clientId: true,
            client: { select: { name: true } },
            job: { select: { year: true, client: { select: { name: true } } } },
            taxJob: { select: taxSelect },
          },
        })
      : [],
    // The last four different jobs this person logged time to, for one-click picking.
    isOwn
      ? db.timesheetEntry.findMany({
          where: { staffId: subject.id, OR: [{ jobId: { not: null } }, { taxJobId: { not: null } }] },
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
          distinct: ["jobId", "taxJobId"],
          take: 12,
          select: { jobId: true, taxJobId: true },
        })
      : [],
    isOwn
      ? db.taxJob.findMany({
          where: { client: { ...assignedClientWhere(viewer.id), ...stillOurClient }, ...openTaxJobWhere, timesheetLock: "OPEN" },
          orderBy: [{ client: { name: "asc" } }, { periodEnd: "desc" }],
          select: taxSelect,
        })
      : [],
    canCover
      ? db.taxJob.findMany({ where: { ...openTaxJobWhere, timesheetLock: "OPEN", client: stillOurClient }, orderBy: [{ client: { name: "asc" } }, { periodEnd: "desc" }], select: taxSelect })
      : [],
    // Companies that have changed auditor or are closing: admin work is logged against the company.
    isOwn
      ? db.client.findMany({ where: { AND: [assignedClientWhere(viewer.id), closedClient] }, orderBy: { name: "asc" }, select: { id: true, name: true } })
      : [],
    canCover ? db.client.findMany({ where: closedClient, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
  ]);
  // Time already settled with the Manager is locked.
  const adminLocks = new Map(
    (
      await db.timeBilling.groupBy({
        by: ["clientId"],
        where: { clientId: { in: entries.flatMap((entry) => (entry.clientId ? [entry.clientId] : [])) } },
        _max: { upTo: true },
      })
    ).map((row) => [row.clientId, row._max.upTo]),
  );
  // One job box holds both kinds of job: audit jobs by id, tax jobs as "tax:<id>".
  const auditOption = (job: (typeof jobs)[number]) => ({
    value: job.id,
    label: `${job.client.name} · FY ${job.year}`,
    group: "Audit Jobs",
    counts: COUNTS.filter((count) => job.client[count.flag]).map((count) => count.category as string),
  });
  const taxOption = (job: (typeof taxJobs)[number]) => ({
    value: `tax:${job.id}`,
    label: `${job.client.name} · ${taxJobLabel(job)}`,
    group: "Tax Jobs",
  });
  const clientOption = (client: { id: string; name: string }) => ({
    value: `client:${client.id}`,
    label: `${client.name} · Admin work`,
    group: "Clearance / admin work",
  });
  const jobOptions = [...jobs.map(auditOption), ...taxJobs.map(taxOption), ...adminClients.map(clientOption)];
  const chosenJob = first(search.job);
  const firmOptions = canCover ? [...firmJobs.map(auditOption), ...firmTaxJobs.map(taxOption), ...firmAdminClients.map(clientOption)] : null;
  const openValues = new Set(jobOptions.map((job) => job.value));
  const pinnedIds = recent
    .map((row) => (row.taxJobId ? `tax:${row.taxJobId}` : row.jobId))
    .filter((value): value is string => Boolean(value) && openValues.has(value as string))
    .slice(0, 4);
  const entryJobValue = (entry: { jobId: string | null; taxJobId: string | null; clientId: string | null }) =>
    entry.taxJobId ? `tax:${entry.taxJobId}` : entry.clientId ? `client:${entry.clientId}` : (entry.jobId ?? "");
  const frequent = frequentNotes(history) as Record<string, string[]>;
  const categoryOptions = allowed.map((category) => ({ value: category, label: CATEGORY_LABELS[category] }));
  const total = entries.reduce((sum, entry) => sum + Math.round(Number(entry.hours) * 100), 0) / 100;

  return (
    <div className="flex flex-col gap-8">
      <form className="flex flex-wrap items-end gap-2 text-sm">
        <input type="hidden" name="date" value={date} />
        <input type="hidden" name="view" value={view} />
        <label className="flex flex-col gap-1 text-navy">
          Viewing
          <select
            name="staff"
            defaultValue={subject.id}
            className="min-w-64 rounded-md border border-line bg-white px-3 py-2 text-sm text-navy"
          >
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
                {person.id === viewer.id ? " (me)" : ""} · {ROLE_LABELS[person.role]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded-md bg-cobalt px-5 py-2 font-semibold text-white hover:bg-navy">
          View
        </button>
        {!isOwn && <span className="pb-2 text-navy/70">View only. Only {subject.name} can change these entries.</span>}
      </form>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <nav className="flex overflow-hidden rounded-md border border-line" aria-label="Timesheet view">
          {(["list", "week"] as const).map((key) => (
            <Link
              key={key}
              href={href({ view: key })}
              className={`px-4 py-2 font-medium ${view === key ? "bg-navy text-white" : "bg-white text-navy hover:bg-alabaster"}`}
            >
              {key === "list" ? "List" : "Weekly Grid"}
            </Link>
          ))}
        </nav>
        {isOwn && canLog && (
          <a href="#log-entry" className="rounded-md bg-cobalt px-4 py-2 font-semibold text-white hover:bg-navy">
            + Log Entry
          </a>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-4 text-sm">
        <Link href={view === "week" ? href({ date: shiftDate(start, -7) }) : href({ date: shiftDate(date, -1) })} className="underline">
          {view === "week" ? "Previous week" : "Previous day"}
        </Link>
        <form className="flex items-end gap-2">
          <input type="hidden" name="view" value={view} />
          {!isOwn && <input type="hidden" name="staff" value={subject.id} />}
          <label className="flex flex-col gap-1 text-navy">
            Date
            <input
              name="date"
              type="date"
              defaultValue={date}
              max={today}
              className="rounded-md border border-line bg-white px-3 py-2 text-sm text-navy"
            />
          </label>
          <button type="submit" className="rounded-md bg-cobalt px-5 py-2 font-semibold text-white hover:bg-navy">
            Go
          </button>
        </form>
        {view === "week" && shiftDate(start, 7) <= today && (
          <Link href={href({ date: shiftDate(start, 7) })} className="underline">
            Next week
          </Link>
        )}
        {view === "list" && date < today && (
          <Link href={href({ date: shiftDate(date, 1) })} className="underline">
            Next day
          </Link>
        )}
        {utilisation && (
          <span className="text-navy/70">
            Utilisation this month: {utilisation.percent === null ? "—" : `${utilisation.percent}%`} (
            {utilisation.billableHours} billable of {utilisation.availableHours} available hours)
          </span>
        )}
      </div>

      {isOwn && (
        <div id="log-entry" className="scroll-mt-4">
        <Card title="Log time">
          <EntryForm
            key={`${date}|${chosenJob ?? ""}`}
            initialJobId={chosenJob}
            action={addTimesheetEntryAction}
            date={date}
            ownJobs={jobOptions}
            firmJobs={firmOptions}
            pinnedIds={pinnedIds}
            frequent={frequent}
            categories={categoryOptions}
            submitLabel="Add entry"
          />
        </Card>
        </div>
      )}

      {view === "week" && <WeekGrid start={start} entries={weekEntries} name={isOwn ? "Your" : `${subject.name}\u2019s`} href={href} />}

      {view === "list" && (
      <section className="flex flex-col gap-3">
        <h2 className="font-medium text-navy">
          {isOwn ? "Entries" : `${subject.name}\u2019s entries`} · {total} hours
        </h2>
        <DataTable>
          <thead>
            <tr>
              <th>Job</th>
              <th>Category</th>
              <th>Hours</th>
              <th>Note</th>
              {isOwn && <th />}
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td>
                  {entry.job
                    ? `${entry.job.client.name} · FY ${entry.job.year}`
                    : entry.taxJob
                      ? `${entry.taxJob.client.name} · ${taxJobLabel(entry.taxJob)}`
                      : entry.client
                        ? `${entry.client.name} · Admin work`
                        : "—"}
                </td>
                <td>{CATEGORY_LABELS[entry.category]}</td>
                <td>{entry.hours.toString()}</td>
                <td className="whitespace-pre-wrap">
                  {entry.note ?? "—"}
                  {entry.aiAssisted && <span className="ml-2 text-xs font-medium text-gold-ink">AI-assisted</span>}
                </td>
                {isOwn && (
                  <td>
                    {entry.clientId && adminLocks.get(entry.clientId) && entry.date <= adminLocks.get(entry.clientId)! ? (
                      <span className="text-sm text-navy/60">Locked by the Manager</span>
                    ) : entry.job && entry.job.timesheetLock !== "OPEN" ? (
                      <span className="text-sm text-navy/60">Locked ({LOCK_LABELS[entry.job.timesheetLock]})</span>
                    ) : (entry.job ?? entry.taxJob)?.timeLockedTo && entry.date <= (entry.job ?? entry.taxJob)!.timeLockedTo! ? (
                      <span className="text-sm text-navy/60">Locked by the Manager</span>
                    ) : entry.taxJob && entry.taxJob.timesheetLock !== "OPEN" ? (
                      <span className="text-sm text-navy/60">Locked ({LOCK_LABELS[entry.taxJob.timesheetLock]})</span>
                    ) : (
                      <div className="flex flex-col gap-2">
                        <details>
                          <summary className="cursor-pointer text-sm underline">Edit</summary>
                          <div className="pt-3">
                            <EntryForm
                              action={updateTimesheetEntryAction.bind(null, entry.id)}
                              date={date}
                              ownJobs={jobOptions}
                              firmJobs={firmOptions}
                              frequent={frequent}
                              categories={categoryOptions}
                              defaults={{
                                category: entry.category,
                                jobId: entryJobValue(entry),
                                hours: entry.hours.toString(),
                                note: entry.note ?? "",
                                aiAssisted: entry.aiAssisted,
                                includeAllFirm: Boolean(entryJobValue(entry) && !openValues.has(entryJobValue(entry)) && firmOptions),
                              }}
                              submitLabel="Save"
                            />
                          </div>
                        </details>
                        <RemoveEntryButton action={removeTimesheetEntryAction.bind(null, entry.id)} />
                      </div>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {entries.length === 0 && (
              <tr>
                <td colSpan={isOwn ? 5 : 4} className="text-navy/70">
                  No time logged on this day.
                </td>
              </tr>
            )}
          </tbody>
        </DataTable>
      </section>
      )}
    </div>
  );
}

type WeekEntry = {
  date: Date;
  hours: { toString(): string };
  category: keyof typeof CATEGORY_LABELS;
  aiAssisted: boolean;
  jobId: string | null;
  taxJobId: string | null;
  clientId: string | null;
  client: { name: string } | null;
  job: { year: number; client: { name: string } } | null;
  taxJob: TaxJobRef | null;
};

type TaxJobRef = {
  form: keyof typeof TAX_FORM_LABELS;
  title: string;
  periodEnd: Date;
  client: { name: string };
};

function taxJobLabel(job: { form: keyof typeof TAX_FORM_LABELS; title: string; periodEnd: Date }) {
  const name = job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form];
  return `${name} ${job.periodEnd.getUTCFullYear()}`;
}

// Monday to Saturday (Sunday only if something was logged), one row per job or category.
function WeekGrid({
  start,
  entries,
  name,
  href,
}: {
  start: string;
  entries: WeekEntry[];
  name: string;
  href: (params: { date?: string; view?: string }) => string;
}) {
  const hasSunday = entries.some((entry) => entry.date.toISOString().slice(0, 10) === shiftDate(start, 6));
  const days = weekDays(start, hasSunday);
  const rows = new Map<string, { label: string; byDay: Map<string, number> }>();
  for (const entry of entries) {
    const charged = entry.jobId ?? entry.taxJobId ?? entry.clientId;
    const key = charged ? `${charged}:${entry.category}` : entry.category;
    const label = entry.job
      ? `${entry.job.client.name} · FY ${entry.job.year}`
      : entry.taxJob
        ? `${entry.taxJob.client.name} · ${taxJobLabel(entry.taxJob)}`
        : entry.client
          ? `${entry.client.name} · Admin work`
          : CATEGORY_LABELS[entry.category];
    const row = rows.get(key) ?? { label: `${label}${charged ? ` (${CATEGORY_LABELS[entry.category]})` : ""}`, byDay: new Map() };
    const day = entry.date.toISOString().slice(0, 10);
    row.byDay.set(day, addHours(row.byDay.get(day) ?? 0, Number(entry.hours)));
    rows.set(key, row);
  }
  const ordered = [...rows.values()].sort((a, b) => a.label.localeCompare(b.label));
  const dayTotal = (date: string) => ordered.reduce((sum, row) => addHours(sum, row.byDay.get(date) ?? 0), 0);
  const weekTotal = days.reduce((sum, day) => addHours(sum, dayTotal(day.date)), 0);

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium text-navy">
        {name} week of {start} · {weekTotal} hours
      </h2>
      <DataTable>
        <thead>
          <tr>
            <th>Job or category</th>
            {days.map((day) => (
              <th key={day.date} className="text-right">
                <Link href={href({ date: day.date, view: "list" })} className="underline">
                  {day.name} {day.date.slice(8)}
                </Link>
              </th>
            ))}
            <th className="text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          {ordered.map((row) => (
            <tr key={row.label}>
              <td>{row.label}</td>
              {days.map((day) => (
                <td key={day.date} className="text-right">
                  {row.byDay.get(day.date) ?? ""}
                </td>
              ))}
              <td className="text-right font-medium">{days.reduce((sum, day) => addHours(sum, row.byDay.get(day.date) ?? 0), 0)}</td>
            </tr>
          ))}
          {ordered.length === 0 && (
            <tr>
              <td colSpan={days.length + 2} className="text-navy/70">
                No time logged this week.
              </td>
            </tr>
          )}
          <tr className="font-medium">
            <td>Total</td>
            {days.map((day) => (
              <td key={day.date} className="text-right">
                {dayTotal(day.date) || ""}
              </td>
            ))}
            <td className="text-right">{weekTotal}</td>
          </tr>
        </tbody>
      </DataTable>
    </section>
  );
}

export default function TimesheetPage({ searchParams }: PageProps<"/timesheet">) {
  return (
    <PageShell title="Timesheet">
      <Suspense fallback={null}>
        <Timesheet searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
