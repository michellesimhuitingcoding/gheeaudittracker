import { db } from "@/lib/db";
import { calendarYearOwner, isCalendarYearKey } from "@/lib/periods/dates";
import { TAX_FORM_LABELS } from "@/lib/tax/forms";
import { jobTimecost } from "@/lib/timecost/timecost";
import { BILLABLE_CATEGORIES } from "@/lib/timecost/utilisation";

const entrySelect = {
  id: true,
  date: true,
  hours: true,
  note: true,
  category: true,
  staff: { select: { id: true, name: true, role: true, hourlyRate: true } },
} as const;

const jobSelect = {
  id: true,
  budgetHours: true,
  budgetCost: true,
  timeBillings: { orderBy: { sentAt: "desc" }, include: { sentBy: { select: { name: true } }, billedBy: { select: { name: true } } } },
  timesheetEntries: { where: { category: { in: BILLABLE_CATEGORIES.slice() } }, orderBy: { date: "asc" }, select: entrySelect },
} as const;

// A budget adds up only the jobs that have one.
const total = (values: (number | null)[]) => {
  const set = values.filter((value): value is number => value !== null);
  return set.length === 0 ? null : set.reduce((sum, value) => sum + value, 0);
};
const numberOrNull = (value: { toString(): string } | null) => (value === null ? null : Number(value));

// Bills for admin work on the company itself (it has changed auditor or is closing): newest first.
export async function adminBills(clientId: string) {
  const bills = await db.timeBilling.findMany({
    where: { clientId },
    orderBy: { sentAt: "desc" },
    include: { sentBy: { select: { name: true } }, billedBy: { select: { name: true } } },
  });
  return { bills, waiting: bills.find((bill) => !bill.billedAt) ?? null };
}

const iso = (date: Date) => date.toISOString().slice(0, 10);
const dmy = (value: string) => value.split("-").reverse().join("/");

// Each financial period's audit job and tax services, with budget, time logged and what has been billed. A period is
// keyed by its year end, so two periods in one calendar year (after a change of year end) stay apart. Returns that
// follow the calendar year have no period of their own and sit with the latest period that ends in that year.
export async function companyBudget(clientId: string) {
  const [audits, taxes] = await Promise.all([
    db.auditJob.findMany({ where: { clientId }, select: { ...jobSelect, year: true, period: { select: { endsOn: true } } } }),
    db.taxJob.findMany({ where: { clientId }, orderBy: { createdAt: "asc" }, select: { ...jobSelect, form: true, title: true, periodEnd: true, period: { select: { endsOn: true } } } }),
  ]);
  const keyOfAudit = (job: (typeof audits)[number]) => (job.period ? iso(job.period.endsOn) : `${job.year}-12-31`);
  const keys = new Set<string>([...audits.map(keyOfAudit), ...taxes.flatMap((job) => (job.period ? [iso(job.period.endsOn)] : []))]);
  // The company's period ends in each year, from its recorded periods (a calendar-year return is placed against these).
  const periodEnds = (await db.financialPeriod.findMany({ where: { clientId }, select: { endsOn: true } })).map((row) => iso(row.endsOn));
  const keyOfTax = (job: (typeof taxes)[number]) => (job.period ? iso(job.period.endsOn) : calendarYearOwner(job.periodEnd.getUTCFullYear(), periodEnds));
  for (const job of taxes) keys.add(keyOfTax(job));
  // Newest year first; within a year the period ends, then the calendar-year returns that stand on their own.
  const sortKey = (key: string) => (isCalendarYearKey(key) ? `${key.slice(3)}-12-31~` : key);
  const buckets = [...keys].sort((a, b) => sortKey(b).localeCompare(sortKey(a)));

  return buckets.map((periodEnd) => {
    const calendarOnly = isCalendarYearKey(periodEnd);
    const year = Number(calendarOnly ? periodEnd.slice(3) : periodEnd.slice(0, 4));
    const several = !calendarOnly && buckets.filter((key) => !isCalendarYearKey(key) && Number(key.slice(0, 4)) === year).length > 1;
    const suffix = calendarOnly ? " (calendar-year returns)" : several ? ` (year end ${dmy(periodEnd)})` : "";
    const audit = audits.filter((job) => keyOfAudit(job) === periodEnd);
    const tax = taxes.filter((job) => keyOfTax(job) === periodEnd);
    const line = (kind: "audit" | "tax", jobs: typeof audit | typeof tax) => {
      const entries = jobs.flatMap((job) => job.timesheetEntries).sort((a, b) => a.date.getTime() - b.date.getTime());
      const bills = jobs.flatMap((job) => job.timeBillings);
      const budget = { hours: total(jobs.map((job) => numberOrNull(job.budgetHours))), cost: total(jobs.map((job) => numberOrNull(job.budgetCost))) };
      const actual = jobTimecost(
        entries.map((entry) => ({ hours: Number(entry.hours), rate: numberOrNull(entry.staff.hourlyRate) })),
        budget,
      );
      const billed = total(bills.map((bill) => Number(bill.amount)));
      const waiting = bills.find((bill) => !bill.billedAt);
      return { kind, entries, bills, actual, billed, waiting };
    };
    const forms = tax.map((job) => job.title || TAX_FORM_LABELS[job.form]);
    return {
      year,
      periodEnd,
      // What the cards show: the year, with the year end when the company has more than one period in it.
      title: `${year}${suffix}`,
      lines: [
        ...(audit.length > 0 ? [{ ...line("audit", audit), label: `Audit FY ${year}${suffix}`, detail: "" }] : []),
        ...(tax.length > 0 ? [{ ...line("tax", tax), label: `Tax services ${year}${suffix}`, detail: forms.join(", ") }] : []),
      ],
      // Budgets are set job by job.
      budgets: [
        ...audit.map((job) => ({ kind: "audit" as const, id: job.id, label: `Audit FY ${year}${suffix}`, hours: job.budgetHours, cost: job.budgetCost })),
        ...tax.map((job) => ({ kind: "tax" as const, id: job.id, label: job.title || TAX_FORM_LABELS[job.form], hours: job.budgetHours, cost: job.budgetCost })),
      ],
    };
  });
}
