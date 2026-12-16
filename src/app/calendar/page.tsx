import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import {
  eventsByDay,
  monthGrid,
  monthParam,
  monthRange,
  parseMonth,
  shiftMonth,
  type CalendarEvent,
} from "@/lib/calendar";
import { clientListFilter } from "@/lib/clients/permissions";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { TAX_FORM_LABELS, openTaxJobWhere } from "@/lib/tax/forms";
import { formCApplies, formCDuesBetween, isoDate, todayDate } from "@/lib/deadlines";

export const metadata: Metadata = { title: "Calendar" };

const MONTH_NAMES = new Intl.DateTimeFormat("en-MY", { timeZone: "UTC", month: "long", year: "numeric" });
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const EVENT_STYLES: Record<CalendarEvent["kind"], string> = {
  FORM_C: "border-navy bg-navy text-gold",
  PRE_AUDIT: "border-cobalt/30 bg-cobalt/10 text-cobalt",
  TAX_DUE: "border-gold bg-gold/15 text-gold-ink",
};

async function Calendar({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireStaff();
  const visible = clientListFilter(viewer);
  if (!visible) return <NoPermission />;

  const raw = (await searchParams).month;
  const today = todayDate();
  const month = parseMonth(Array.isArray(raw) ? raw[0] : raw, today);
  const { from, to } = monthRange(month);

  const [clients, jobs, taxJobs] = await Promise.all([
    db.client.findMany({
      where: { AND: [visible, { status: "ACTIVE", entityType: { in: ["SDN_BHD", "PLT"] } }] },
      select: { id: true, name: true, entityType: true, fyeDay: true, fyeMonth: true },
    }),
    db.auditJob.findMany({
      where: { client: visible, preAuditDeadline: { gte: from, lte: to } },
      select: { id: true, year: true, preAuditDeadline: true, client: { select: { name: true } } },
    }),
    // Tax jobs that are not finished, by their due date (the date the team set, if it was changed).
    db.taxJob.findMany({
      where: { AND: [{ client: visible }, openTaxJobWhere, { dueDate: { gte: from, lte: to } }] },
      select: { id: true, form: true, title: true, dueDate: true, clientId: true, client: { select: { name: true } } },
    }),
  ]);
  // A client's Form C job already shows its own due date, so the statutory date is not shown twice.
  const formCJobDays = new Set(taxJobs.filter((job) => job.form === "FORM_C").map((job) => `${job.clientId}|${isoDate(job.dueDate!)}`));

  const events: CalendarEvent[] = [
    ...clients
      .filter((client) => formCApplies(client.entityType))
      .flatMap((client) =>
        formCDuesBetween(client.fyeDay, client.fyeMonth, from, to)
          .filter((date) => !formCJobDays.has(`${client.id}|${isoDate(date)}`))
          .map((date) => ({
          date,
          kind: "FORM_C" as const,
          label: `Form C · ${client.name}`,
          href: `/clients/${client.id}`,
        })),
      ),
    ...taxJobs.map((job) => ({
      date: job.dueDate!,
      kind: "TAX_DUE" as const,
      label: `${job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form]} · ${job.client.name}`,
      href: `/tax-jobs/${job.id}`,
    })),
    ...jobs.map((job) => ({
      date: job.preAuditDeadline!,
      kind: "PRE_AUDIT" as const,
      label: `Pre-audit · ${job.client.name} FY ${job.year}`,
      href: `/jobs/${job.id}`,
    })),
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
        <Link href="/calendar" className="text-sm text-navy/70 underline">
          Today
        </Link>
        <div className="ml-auto flex gap-3 text-xs">
          <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${EVENT_STYLES.TAX_DUE}`}>Tax job due</span>
          <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${EVENT_STYLES.FORM_C}`}>Form C due (statutory)</span>
          <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${EVENT_STYLES.PRE_AUDIT}`}>Pre-audit deadline</span>
        </div>
      </div>

      <div className="grid grid-cols-7 border-l border-t border-line bg-white text-sm">
        {WEEKDAYS.map((day) => (
          <div key={day} className="border-b border-r border-line bg-alabaster p-2 text-xs font-medium text-navy/70">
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
                className={`flex min-h-28 flex-col gap-1 border-b border-r border-line p-1.5 ${inMonth ? "" : "bg-alabaster text-navy/50"}`}
              >
                <span
                  className={`self-end text-xs ${key === todayKey ? "rounded-full bg-cobalt px-1.5 text-white" : ""}`}
                >
                  {day.getUTCDate()}
                </span>
                {inMonth &&
                  byDay.get(key)?.map((event) =>
                    event.href ? (
                      <Link
                        key={`${event.kind}-${event.href ?? event.label}`}
                        href={event.href}
                        className={`truncate rounded border px-1.5 py-0.5 text-xs ${EVENT_STYLES[event.kind]}`}
                        title={event.label}
                      >
                        {event.label}
                      </Link>
                    ) : (
                      <span
                        key={`${event.kind}-${event.href ?? event.label}`}
                        className={`truncate rounded border px-1.5 py-0.5 text-xs ${EVENT_STYLES[event.kind]}`}
                        title={event.label}
                      >
                        {event.label}
                      </span>
                    ),
                  )}
              </div>
            );
          })}
      </div>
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
