import type { EntityType, Service, TaxForm } from "@/generated/prisma/enums";
import { isAuditable } from "@/lib/jobs/service";
import { ssmDue, type SsmRules } from "@/lib/ssm/dates";
import { TAX_FORM_LABELS, addDays, calculateDueDate, mainFormFor, periodEndFor } from "@/lib/tax/forms";

export type ToOpenClient = {
  id: string;
  name: string;
  entityType: EntityType;
  services: Service[];
  fyeDay: number;
  fyeMonth: number;
  // The counts last year's job needed are a hint for this year's.
  // `endsOn` is the period's year end, when the job is linked to a financial period.
  auditJobs: { year: number; endsOn?: string; needsStockCount?: boolean; needsCashCount?: boolean; needsPpeSighting?: boolean }[];
  taxJobs: { form: TaxForm; periodEnd: Date }[];
};
export type ToOpenStatus = "plan" | "now" | "overdue";
export type ToOpen = {
  clientId: string;
  client: string;
  year: number;
  yearEnd: string;
  // Null for the audit job.
  form: TaxForm | null;
  label: string;
  due: string | null;
  status: ToOpenStatus;
  // Days since the year end while it waits; null when it is only being planned.
  waiting: number | null;
  // Days to the year end, when it is still ahead.
  yearEndIn: number | null;
  // For an audit: the counts last year's job needed.
  lastCounts: string[];
};

// A row turns red once it has waited this long.
export const WAITING_RED_DAYS = 7;
// A company that needed a count last year is flagged this long before its year end.
export const COUNT_WARNING_DAYS = 30;

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const URGENCY: Record<ToOpenStatus, number> = { overdue: 0, now: 1, plan: 2 };

// Other returns that come round every year: listed when the company had one the year before.
const YEARLY: TaxForm[] = ["FORM_B", "FORM_BE", "FORM_M", "FORM_P", "FORM_TA", "FORM_TC", "FORM_TF", "FORM_TP", "FORM_EA", "CP58", "CP500"];
// CP204 is due before its year begins, so it goes by its own due date: listed this long before it.
const ESTIMATE_DAYS_AHEAD = 60;

const monthsOn = (date: string, months: number) => {
  const [year, month, day] = date.split("-").map(Number);
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, last))).toISOString().slice(0, 10);
};

// The jobs not yet opened that the Manager should be planning or opening. Year ends up to twelve months
// back are kept, so a missed one shows as overdue. Form E, and Form C after an audit, open by themselves.
export function jobsToOpen(clients: ToOpenClient[], today: string, rules: SsmRules & { openJobsMonthsAhead: number }): ToOpen[] {
  const thisYear = Number(today.slice(0, 4));
  const ahead = monthsOn(today, rules.openJobsMonthsAhead);
  const behind = monthsOn(today, -12);
  const rows: ToOpen[] = [];

  for (const client of clients) {
    const audited = isAuditable(client);
    for (const year of [thisYear - 1, thisYear, thisYear + 1, thisYear + 2]) {
      const yearEnd = periodEndFor("FORM_C", year, client);
      const inRange = yearEnd >= behind && yearEnd <= ahead;
      const add = (form: TaxForm | null, label: string, periodEnd: string, due: string | null) => {
        const status = due && today > due ? "overdue" : today > periodEnd || form === "CP204" ? "now" : "plan";
        const since = daysBetween(periodEnd, today);
        const last = form === null ? client.auditJobs.find((job) => job.year === year - 1) : undefined;
        rows.push({
          clientId: client.id,
          client: client.name,
          year,
          yearEnd: periodEnd,
          form,
          label,
          due,
          status,
          waiting: status === "plan" ? null : Math.max(0, since),
          yearEndIn: since < 0 ? -since : null,
          lastCounts: last
            ? [last.needsStockCount && "Stock", last.needsCashCount && "Cash", last.needsPpeSighting && "PPE"].filter((tag): tag is string => Boolean(tag))
            : [],
        });
      };

      // An audit is already opened for this period when a job ends on this date; a job without a period is matched by its year.
      if (inRange && audited && !client.auditJobs.some((job) => (job.endsOn ? job.endsOn === yearEnd : job.year === year))) {
        add(null, `Audit FY ${year}`, yearEnd, ssmDue("FINANCIAL_STATEMENTS", yearEnd, rules));
      }
      if (!client.services.includes("TAX")) continue;

      // Last year's return is a hint that one is due again, so any job of that form in the year counts.
      const had = (form: TaxForm, of: number) => client.taxJobs.some((job) => job.form === form && job.periodEnd.getUTCFullYear() === of);
      // Whether this exact return is open: matched on its period end, so a second period ending in the same calendar year
      // (30/06/2026 and 31/12/2026) is still listed. Calendar-year forms always end on 31/12, so this is the year for them.
      const opened = (form: TaxForm, periodEnd: string) => client.taxJobs.some((job) => job.form === form && job.periodEnd.toISOString().slice(0, 10) === periodEnd);
      const main = mainFormFor(client.entityType);
      const forms = [...new Set([...(audited ? [] : [main]), ...YEARLY.filter((form) => had(form, year - 1))])];
      for (const form of forms) {
        const periodEnd = periodEndFor(form, year, client);
        if (periodEnd < behind || periodEnd > ahead || opened(form, periodEnd)) continue;
        add(form, `${TAX_FORM_LABELS[form]} ${year}`, periodEnd, calculateDueDate(form, periodEnd));
      }

      if ((client.entityType === "SDN_BHD" || client.entityType === "PLT") && !opened("CP204", yearEnd)) {
        const due = calculateDueDate("CP204", yearEnd)!;
        // Once the year has ended, or a year after it was due, it is too late to chase here.
        if (yearEnd >= today && due >= behind && today >= addDays(due, -ESTIMATE_DAYS_AHEAD)) add("CP204", `CP204 ${year}`, yearEnd, due);
      }
    }
  }
  // Overdue first, then open now, then plan ahead; the nearest year end first within each.
  return rows.sort((a, b) => URGENCY[a.status] - URGENCY[b.status] || a.yearEnd.localeCompare(b.yearEnd) || a.client.localeCompare(b.client) || a.label.localeCompare(b.label));
}

// The number that needs doing now, for the menu.
export const urgentCount = (rows: ToOpen[]) => rows.filter((row) => row.status !== "plan").length;

// A company that needed a count last year and whose year end is close, with the audit still not opened.
export const needsCountPlan = (row: ToOpen) => row.form === null && row.lastCounts.length > 0 && row.yearEndIn !== null && row.yearEndIn <= COUNT_WARNING_DAYS;
