import { db } from "@/lib/db";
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

// Admin work logged against the company itself (a clearance letter, say): the time since the last
// settlement, its cost, and what has been sent or billed.
export async function adminWork(clientId: string) {
  const [entries, bills] = await Promise.all([
    db.timesheetEntry.findMany({ where: { clientId, category: { in: BILLABLE_CATEGORIES.slice() } }, orderBy: { date: "asc" }, select: entrySelect }),
    db.timeBilling.findMany({ where: { clientId }, orderBy: { sentAt: "desc" }, include: { sentBy: { select: { name: true } }, billedBy: { select: { name: true } } } }),
  ]);
  const settledTo = bills.flatMap((bill) => (bill.billedAt ? [bill.upTo.getTime()] : [])).sort((a, b) => b - a)[0];
  const open = entries.filter((entry) => settledTo === undefined || entry.date.getTime() > settledTo);
  const actual = jobTimecost(open.map((entry) => ({ hours: Number(entry.hours), rate: numberOrNull(entry.staff.hourlyRate) })), { hours: null, cost: null });
  return { entries: open, actual, bills, waiting: bills.find((bill) => !bill.billedAt) ?? null, logged: entries.length };
}

// Each financial year's audit job and tax services, with budget, time logged and what has been billed.
export async function companyBudget(clientId: string) {
  const [audits, taxes] = await Promise.all([
    db.auditJob.findMany({ where: { clientId }, select: { ...jobSelect, year: true } }),
    db.taxJob.findMany({ where: { clientId }, orderBy: { createdAt: "asc" }, select: { ...jobSelect, form: true, title: true, periodEnd: true } }),
  ]);
  const years = [...new Set([...audits.map((job) => job.year), ...taxes.map((job) => job.periodEnd.getUTCFullYear())])].sort((a, b) => b - a);

  return years.map((year) => {
    const audit = audits.filter((job) => job.year === year);
    const tax = taxes.filter((job) => job.periodEnd.getUTCFullYear() === year);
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
      lines: [
        ...(audit.length > 0 ? [{ ...line("audit", audit), label: `Audit FY ${year}`, detail: "" }] : []),
        ...(tax.length > 0 ? [{ ...line("tax", tax), label: `Tax services ${year}`, detail: forms.join(", ") }] : []),
      ],
      // Budgets are set job by job.
      budgets: [
        ...audit.map((job) => ({ kind: "audit" as const, id: job.id, label: `Audit FY ${year}`, hours: job.budgetHours, cost: job.budgetCost })),
        ...tax.map((job) => ({ kind: "tax" as const, id: job.id, label: job.title || TAX_FORM_LABELS[job.form], hours: job.budgetHours, cost: job.budgetCost })),
      ],
    };
  });
}
