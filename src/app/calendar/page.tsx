import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { stillOurClient } from "@/lib/clients/working";
import { addPublicHolidayAction, removePublicHolidayAction } from "@/app/rates/actions";
import { PublicHolidayForm, RemoveHolidayButton } from "@/app/rates/rate-forms";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { DataTable, primaryButtonClass } from "@/components/ui";
import { eventsByDay, monthGrid, monthParam, monthRange, parseMonth, shiftMonth, type CalendarEvent } from "@/lib/calendar";
import { JOINT_NOW } from "@/lib/clients/manager-of";
import { openAuditJobWhere } from "@/lib/jobs/stages";
import { parseContent } from "@/lib/preaudit/content";
import { preAuditWaitFor } from "@/lib/preaudit/next";
import { statutoryDeadlines, yearEndText } from "@/lib/calendar-deadlines";
import { clientListFilter } from "@/lib/clients/permissions";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate, isoDate, todayDate } from "@/lib/deadlines";
import { canSetFirmDeadlines } from "@/lib/firm-deadlines";
import { hasRole } from "@/lib/permissions";
import { getSettings } from "@/lib/settings/service";
import { isTaxJobFinished } from "@/lib/tax/forms";
import { MANAGE_PUBLIC_HOLIDAYS } from "@/lib/timecost/permissions";
import { addFirmDeadlineAction, removeFirmDeadlineAction } from "./actions";
import { FirmDeadlineForm, RemoveDeadlineButton } from "./deadline-forms";

export const metadata: Metadata = { title: "Calendar" };

const MONTH_NAMES = new Intl.DateTimeFormat("en-MY", { timeZone: "UTC", month: "long", year: "numeric" });
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const EVENT_STYLES: Record<CalendarEvent["kind"], string> = {
  AUDIT: "border-cobalt/40 bg-cobalt/10 text-cobalt",
  TAX: "border-gold bg-gold/15 text-gold-ink",
  CP204: "border-gold bg-white text-gold-ink",
  SSM: "border-navy bg-navy text-gold",
  FIRM: "border-cobalt bg-cobalt text-white",
  OT: "border-cobalt bg-white text-cobalt",
  HOLIDAY: "border-line bg-line text-navy font-semibold",
  AWAY: "border-dashed border-navy/40 bg-white text-navy/80",
  PROPOSED: "border-dashed border-gold bg-white text-gold-ink",
  PLAN: "border-cobalt bg-white text-cobalt font-semibold",
};

const LEGEND: [CalendarEvent["kind"], string][] = [
  ["AUDIT", "Audit"],
  ["TAX", "Tax"],
  ["CP204", "CP204"],
  ["SSM", "SSM"],
  ["FIRM", "Firm deadline"],
  ["OT", "Overtime"],
  ["HOLIDAY", "Holiday"],
  ["AWAY", "Away"],
  ["PROPOSED", "Proposed (Pre-Audit draft)"],
  ["PLAN", "Approved plan"],
];

const DAY_MS = 24 * 60 * 60 * 1000;

async function Calendar({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireStaff();
  const visible = clientListFilter(viewer);
  if (!visible) return <NoPermission />;

  const raw = (await searchParams).month;
  const today = todayDate();
  const month = parseMonth(Array.isArray(raw) ? raw[0] : raw, today);
  const { from, to } = monthRange(month);

  const canSet = hasRole(viewer.role, MANAGE_PUBLIC_HOLIDAYS) && canSetFirmDeadlines(viewer.role);
  // The overview covers the whole firm and names no client, so everyone sees the same dates.
  const [holidays, firmDeadlines, clients, taxJobs, away, settings, extensions, preAuditJobs] = await Promise.all([
    db.publicHoliday.findMany({ where: { date: { gte: from, lte: to } }, orderBy: { date: "asc" } }),
    db.firmDeadline.findMany({ where: { date: { gte: from, lte: to } }, orderBy: [{ date: "asc" }, { title: "asc" }] }),
    db.client.findMany({
      where: { status: "ACTIVE" },
      select: { id: true, entityType: true, services: true, fyeDay: true, fyeMonth: true, incorporationDate: true, financialPeriods: { select: { endsOn: true } }, ssmExtensions: { select: { kind: true, forDate: true, newDue: true } }, closureCase: { where: { withdrawnAt: null }, select: { id: true } } },
    }),
    db.taxJob.findMany({
      where: { client: { AND: [{ status: "ACTIVE" }, stillOurClient] } },
      select: {
        clientId: true,
        form: true,
        title: true,
        stage: true,
        periodEnd: true,
        dueDate: true,
        dueDateEditedAt: true,
        despatchedAt: true,
        noDespatch: true,
        revisionReminders: { select: { month: true, dueOn: true } },
      },
    }),
    db.staff.findMany({
      where: { active: true, unavailableFrom: { lte: to }, unavailableTo: { gte: from } },
      select: { name: true, unavailableFrom: true, unavailableTo: true },
    }),
    getSettings(),
    db.taxExtension.findMany(),
    // Pre-Audit milestones, only for the people on that job (preparers, its Managers and Partners): detailed planning is not firm-wide.
    db.auditJob.findMany({
      where: { ...openAuditJobWhere, client: { AND: [visible, stillOurClient] }, preAudit: { isNot: null } },
      select: {
        id: true,
        periodId: true,
        period: { select: { endsOn: true } },
        client: { select: { managerId: true, jointManagers: JOINT_NOW, partnerId: true, seniorId: true, signingPartners: { select: { partnerId: true } }, assignedStaff: { select: { staffId: true, retainedForPeriodId: true } } } },
        preAudit: { select: { state: true, currentNumber: true, delegatedToId: true, delegatedVersion: true, versions: { select: { number: true, content: true } } } },
      },
    }),
  ]);

  const due = statutoryDeadlines(
    clients.map((client) => ({ ...client, closing: client.closureCase !== null, extensions: client.ssmExtensions, periods: client.financialPeriods.map((row) => isoDate(row.endsOn)) })),
    taxJobs.map((job) => ({ ...job, finished: isTaxJobFinished(job), revisions: job.revisionReminders })),
    isoDate(from),
    isoDate(to),
    settings,
    new Map(extensions.map((row) => [`${row.form}|${isoDate(row.originalDue)}`, isoDate(row.newDue)])),
  );
  const waits = await preAuditWaitFor(preAuditJobs);
  const planned = preAuditJobs.flatMap((job) => {
    const mine = [job.client.managerId, ...job.client.jointManagers.map((row) => row.staffId), job.client.partnerId, ...job.client.signingPartners.map((row) => row.partnerId), ...(waits.get(job.id)?.preparerIds ?? [])].includes(viewer.id);
    const version = job.preAudit?.versions.find((row) => row.number === job.preAudit?.currentNumber);
    if (!mine || !version || !job.period) return [];
    const work = parseContent(version.content).work;
    const approved = job.preAudit?.state === "APPROVED";
    const ye = yearEndText(isoDate(job.period.endsOn));
    return ([["Completion", work.proposedCompletion], ["Manager review", work.proposedManagerReview], ["Partner review", work.proposedPartnerReview]] as const)
      .filter(([, date]) => date && date >= isoDate(from) && date <= isoDate(to))
      .map(([name, date]) => ({ date: new Date(`${date}T00:00:00Z`), kind: (approved ? "PLAN" : "PROPOSED") as CalendarEvent["kind"], label: `${approved ? "Plan" : "Proposed"} ${name.toLowerCase()} · YE ${ye}`, yearEnd: null as string | null }));
  });
  const asDate = (value: string) => new Date(`${value}T00:00:00Z`);
  const otDay = settings.otSubmissionDay ? Math.min(settings.otSubmissionDay, to.getUTCDate()) : 0;

  // Dates in the list under the grid, soonest first: deadlines and holidays.
  const listed = [
    ...due.map((row) => ({ date: asDate(row.date), kind: row.kind as CalendarEvent["kind"], label: row.label, yearEnd: row.yearEnd ? yearEndText(row.yearEnd) : null })),
    ...firmDeadlines.map((row) => ({ date: row.date, kind: "FIRM" as const, label: row.title, yearEnd: null })),
    ...(otDay ? [{ date: new Date(Date.UTC(month.year, month.month - 1, otDay)), kind: "OT" as const, label: "Overtime submission", yearEnd: null }] : []),
    ...holidays.map((row) => ({ date: row.date, kind: "HOLIDAY" as const, label: row.name, yearEnd: null })),
    ...planned,
  ].sort((a, b) => a.date.getTime() - b.date.getTime());

  const events: CalendarEvent[] = [
    ...listed.map((row) => ({ date: row.date, kind: row.kind, label: row.yearEnd ? `${row.label} · YE ${row.yearEnd}` : row.label })),
    ...away.flatMap((person) => {
      const days: CalendarEvent[] = [];
      const start = Math.max(person.unavailableFrom!.getTime(), from.getTime());
      const end = Math.min(person.unavailableTo!.getTime(), to.getTime());
      for (let time = start; time <= end; time += DAY_MS) days.push({ date: new Date(time), kind: "AWAY", label: `Away · ${person.name}` });
      return days;
    }),
  ];
  const byDay = eventsByDay(events);
  const todayKey = isoDate(today);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <Link href={`/calendar?month=${monthParam(shiftMonth(month, -1))}`} className="text-sm underline">
          ← Previous
        </Link>
        <h2 className="text-lg font-medium text-navy">{MONTH_NAMES.format(from)}</h2>
        <Link href={`/calendar?month=${monthParam(shiftMonth(month, 1))}`} className="text-sm underline">
          Next →
        </Link>
        <Link href="/calendar" className="text-sm text-navy/80 underline">
          Today
        </Link>
        <div className="ml-auto flex flex-wrap gap-2 text-xs">
          {LEGEND.map(([kind, label]) => (
            <span key={kind} className={`rounded-full border px-2.5 py-0.5 font-semibold ${EVENT_STYLES[kind]}`}>
              {label}
            </span>
          ))}
        </div>
      </div>

      {canSet && (
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
          <details className="rounded-lg border border-line bg-white">
            <summary className={`m-3 inline-block cursor-pointer list-none ${primaryButtonClass}`}>Set holidays</summary>
            <div className="flex flex-col gap-3 border-t border-line p-4">
              <PublicHolidayForm action={addPublicHolidayAction} />
              <ul className="flex flex-col divide-y divide-line text-sm">
                {holidays.map((holiday) => (
                  <li key={holiday.id} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      {formatDate(holiday.date)} · {holiday.name}
                    </span>
                    <RemoveHolidayButton action={removePublicHolidayAction.bind(null, holiday.id)} />
                  </li>
                ))}
              </ul>
            </div>
          </details>
          <details className="rounded-lg border border-line bg-white">
            <summary className={`m-3 inline-block cursor-pointer list-none ${primaryButtonClass}`}>Add firm deadline</summary>
            <div className="flex flex-col gap-3 border-t border-line p-4">
              <FirmDeadlineForm action={addFirmDeadlineAction} />
              <ul className="flex flex-col divide-y divide-line text-sm">
                {firmDeadlines.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      {formatDate(row.date)} · {row.title}
                    </span>
                    <RemoveDeadlineButton action={removeFirmDeadlineAction.bind(null, row.id)} title={row.title} />
                  </li>
                ))}
              </ul>
            </div>
          </details>
        </div>
      )}

      <div className="grid grid-cols-7 border-l border-t border-line bg-white text-sm">
        {WEEKDAYS.map((day) => (
          <div key={day} className="border-b border-r border-line bg-alabaster p-2 text-xs font-medium text-navy/80">
            {day}
          </div>
        ))}
        {monthGrid(month)
          .flat()
          .map((day) => {
            const key = isoDate(day);
            const inMonth = day.getUTCMonth() + 1 === month.month;
            return (
              <div
                key={key}
                className={`flex min-h-28 flex-col gap-1 border-b border-r border-line p-1.5 ${inMonth ? "" : "bg-alabaster text-navy/80"}`}
              >
                <span
                  className={`self-end text-xs ${key === todayKey ? "rounded-full bg-cobalt px-1.5 text-white" : ""}`}
                >
                  {day.getUTCDate()}
                </span>
                {inMonth &&
                  byDay.get(key)?.map((event) => (
                    <span key={`${event.kind}-${event.label}`} className={`rounded border px-1.5 py-0.5 text-xs ${EVENT_STYLES[event.kind]}`}>
                      {event.label}
                    </span>
                  ))}
              </div>
            );
          })}
      </div>

      <section aria-label="Due this month" className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-navy/80">Due in {MONTH_NAMES.format(from)}</h2>
        <DataTable>
          <thead>
            <tr>
              <th>Due by</th>
              <th>Deadline</th>
              <th>For year end</th>
            </tr>
          </thead>
          <tbody>
            {listed.map((row) => (
              <tr key={`${row.date.toISOString()}-${row.label}-${row.yearEnd}`}>
                <td className="whitespace-nowrap">{formatDate(row.date)}</td>
                <td>{row.label}</td>
                <td>{row.yearEnd ?? "—"}</td>
              </tr>
            ))}
            {listed.length === 0 && (
              <tr>
                <td colSpan={3} className="text-navy/80">
                  Nothing due this month.
                </td>
              </tr>
            )}
          </tbody>
        </DataTable>
      </section>
    </div>
  );
}

export default function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  return (
    <PageShell title="Calendar">
      <Suspense fallback={null}>
        <Calendar searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
