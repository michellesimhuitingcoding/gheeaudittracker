import type { EntityType, Service, TaxForm } from "@/generated/prisma/enums";
import { formCApplies, formatDate, isoDate } from "@/lib/deadlines";
import { TAX_FORM_LABELS, addDays, calculateDueDate, periodEndFor, revisionWindows } from "@/lib/tax/forms";

export type DeadlineKind = "AUDIT" | "TAX" | "CP204" | "SSM";
// yearEnd is empty for the annual return, which follows the incorporation date.
export type Due = { date: string; kind: DeadlineKind; label: string; yearEnd: string | null };

export type DeadlineClient = {
  id: string;
  entityType: EntityType;
  services: Service[];
  fyeDay: number;
  fyeMonth: number;
  incorporationDate: Date | null;
  // Being struck off or wound up: no new statutory dates are worked out for it.
  closing: boolean;
};

export type DeadlineTaxJob = {
  clientId: string;
  form: TaxForm;
  title: string;
  periodEnd: Date;
  dueDate: Date | null;
  finished: boolean;
  revisions: { month: number; dueOn: Date }[];
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ORDINAL: Record<number, string> = { 6: "6th", 9: "9th", 11: "11th" };

// The last day of the month six months after the year end: accounts must be audited and sent to members.
const sixMonthsAfter = (yearEnd: string) => {
  const year = Number(yearEnd.slice(0, 4));
  const month = Number(yearEnd.slice(5, 7)) + 6;
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
};

const jobName = (job: DeadlineTaxJob) =>
  job.form === "CP204" ? "CP204 submission" : job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form];

// Every statutory date between `from` and `to`, each listed once however many clients share it.
export function statutoryDeadlines(clients: readonly DeadlineClient[], jobs: readonly DeadlineTaxJob[], from: string, to: string): Due[] {
  const found = new Map<string, Due>();
  const add = (date: string, kind: DeadlineKind, label: string, yearEnd: string | null) => {
    if (date >= from && date <= to) found.set(`${date}|${label}|${yearEnd}`, { date, kind, label, yearEnd });
  };
  const jobKey = (clientId: string, form: TaxForm, periodEnd: string) => `${clientId}|${form}|${periodEnd}`;
  const byKey = new Map(jobs.map((job) => [jobKey(job.clientId, job.form, isoDate(job.periodEnd)), job]));
  const firstYear = Number(from.slice(0, 4)) - 2;
  const lastYear = Number(to.slice(0, 4)) + 2;

  for (const client of clients) {
    if (client.closing) continue;
    const company = client.entityType === "SDN_BHD";
    const taxed = formCApplies(client.entityType) && client.services.includes("TAX");
    for (let year = firstYear; year <= lastYear; year++) {
      const yearEnd = periodEndFor("FORM_C", year, client);
      if (company && client.services.includes("AUDIT")) add(sixMonthsAfter(yearEnd), "AUDIT", "Audit", yearEnd);
      if (company) add(addDays(sixMonthsAfter(yearEnd), 30), "SSM", "SSM financial statements", yearEnd);
      if (company && client.incorporationDate && year > client.incorporationDate.getUTCFullYear()) {
        const month = client.incorporationDate.getUTCMonth();
        const anniversary = new Date(Date.UTC(year, month, client.incorporationDate.getUTCDate())).toISOString().slice(0, 10);
        add(addDays(anniversary, 30), "SSM", `SSM annual return (incorporated in ${MONTHS[month]})`, null);
      }
      if (!taxed) continue;
      const form: TaxForm = client.entityType === "PLT" ? "FORM_PT" : "FORM_C";
      // A job that exists shows its own due date below (it may have been extended).
      const returnDue = calculateDueDate(form, yearEnd);
      if (returnDue && !byKey.has(jobKey(client.id, form, yearEnd))) add(returnDue, "TAX", TAX_FORM_LABELS[form], yearEnd);
      const estimate = byKey.get(jobKey(client.id, "CP204", yearEnd));
      const estimateDue = calculateDueDate("CP204", yearEnd);
      if (estimateDue && !estimate) add(estimateDue, "CP204", "CP204 submission", yearEnd);
      const revisions = estimate?.revisions.length
        ? estimate.revisions.map((row) => ({ month: row.month, dueOn: isoDate(row.dueOn) }))
        : revisionWindows(yearEnd);
      for (const revision of revisions) add(revision.dueOn, "CP204", `CP204 revision, ${ORDINAL[revision.month]} month`, yearEnd);
    }
  }
  for (const job of jobs) {
    if (job.finished || !job.dueDate) continue;
    add(isoDate(job.dueDate), job.form === "CP204" ? "CP204" : "TAX", jobName(job), isoDate(job.periodEnd));
  }
  return [...found.values()].sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label) || (a.yearEnd ?? "").localeCompare(b.yearEnd ?? ""));
}

export const yearEndText = (yearEnd: string) => formatDate(new Date(`${yearEnd}T00:00:00Z`));
