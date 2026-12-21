import type { EntityType, Service, TaxForm } from "@/generated/prisma/enums";
import { formCApplies, formatDate, isoDate } from "@/lib/deadlines";
import { DEFAULT_SSM_RULES, type SsmKindName, type SsmRules, anniversaryIn, circulationDate, ssmDue } from "@/lib/ssm/dates";
import { TAX_FORM_LABELS, mitrsDueDate, needsMitrs, calculateDueDate, periodEndFor, revisionWindows } from "@/lib/tax/forms";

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
  // Later dates SSM has given this client.
  extensions?: { kind: SsmKindName; forDate: Date; newDue: Date }[];
  // The year ends of the company's recorded financial periods (ISO dates). Without them every year end follows the
  // current year end, as before.
  periods?: readonly string[];
};

// The year ends to work dates from. Recorded periods are always used. A year end worked out from today's year end is
// added unless the company has changed its year end and the date falls before its latest recorded period: those
// older dates would be guesses, so they are not made up.
export function periodEnds(client: Pick<DeadlineClient, "fyeDay" | "fyeMonth" | "periods">, firstYear: number, lastYear: number): string[] {
  const recorded = client.periods ?? [];
  const latest = recorded.reduce((max, end) => (end > max ? end : max), "");
  const unchanged = recorded.every((end) => end === periodEndFor("FORM_C", Number(end.slice(0, 4)), client));
  const ends = new Set<string>(recorded);
  for (let year = firstYear; year <= lastYear; year++) {
    const derived = periodEndFor("FORM_C", year, client);
    if (recorded.length === 0 || unchanged || derived > latest) ends.add(derived);
  }
  return [...ends].sort();
}

export type DeadlineTaxJob = {
  clientId: string;
  form: TaxForm;
  title: string;
  periodEnd: Date;
  dueDate: Date | null;
  // Set when staff changed the due date.
  dueDateEditedAt?: Date | null;
  finished: boolean;
  revisions: { month: number; dueOn: Date }[];
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ORDINAL: Record<number, string> = { 6: "6th", 9: "9th", 11: "11th" };

const jobName = (job: DeadlineTaxJob) =>
  job.form === "CP204" ? "CP204 submission" : job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form];

// Every statutory date between `from` and `to`, each listed once however many clients share it.
export function statutoryDeadlines(
  clients: readonly DeadlineClient[],
  jobs: readonly DeadlineTaxJob[],
  from: string,
  to: string,
  rules: SsmRules = DEFAULT_SSM_RULES,
  // Government extensions, keyed "FORM|usual date", giving the new date.
  extended: ReadonlyMap<string, string> = new Map(),
): Due[] {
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
    const ssm = (kind: SsmKindName, forDate: string, label: string, yearEnd: string | null) => {
      const extended = client.extensions?.find((row) => row.kind === kind && isoDate(row.forDate) === forDate);
      add(extended ? isoDate(extended.newDue) : ssmDue(kind, forDate, rules), "SSM", extended ? `${label} (extended)` : label, yearEnd);
    };
    for (const yearEnd of periodEnds(client, firstYear, lastYear)) {
      if (company && client.services.includes("AUDIT")) add(circulationDate(yearEnd, rules.ssmCircularMonths), "AUDIT", "Audit", yearEnd);
      if (company) ssm("FINANCIAL_STATEMENTS", yearEnd, "SSM financial statements", yearEnd);
      if (!taxed) continue;
      const form: TaxForm = client.entityType === "PLT" ? "FORM_PT" : "FORM_C";
      // A job that exists shows its own due date below (it may have been extended).
      const usual = calculateDueDate(form, yearEnd);
      const later = extended.get(`${form}|${usual}`);
      const returnDue = later ?? usual;
      if (returnDue && !byKey.has(jobKey(client.id, form, yearEnd))) {
        add(returnDue, "TAX", TAX_FORM_LABELS[form], yearEnd);
        add(mitrsDueDate(returnDue, Boolean(later)), "TAX", `MITRS (${TAX_FORM_LABELS[form]})`, yearEnd);
      }
      const estimate = byKey.get(jobKey(client.id, "CP204", yearEnd));
      const usualEstimate = calculateDueDate("CP204", yearEnd);
      const estimateDue = extended.get(`CP204|${usualEstimate}`) ?? usualEstimate;
      if (estimateDue && !estimate) add(estimateDue, "CP204", "CP204 submission", yearEnd);
      const revisions = estimate?.revisions.length
        ? estimate.revisions.map((row) => ({ month: row.month, dueOn: isoDate(row.dueOn) }))
        : revisionWindows(yearEnd);
      for (const revision of revisions) add(revision.dueOn, "CP204", `CP204 revision, ${ORDINAL[revision.month]} month`, yearEnd);
    }
    for (let year = firstYear; year <= lastYear; year++) {
      if (company && client.incorporationDate && year > client.incorporationDate.getUTCFullYear()) {
        const month = client.incorporationDate.getUTCMonth();
        ssm("ANNUAL_RETURN", anniversaryIn(client.incorporationDate, year), `SSM annual return (incorporated in ${MONTHS[month]})`, null);
      }
    }
  }
  for (const job of jobs) {
    if (job.finished || !job.dueDate) continue;
    add(isoDate(job.dueDate), job.form === "CP204" ? "CP204" : "TAX", jobName(job), isoDate(job.periodEnd));
    if (needsMitrs(job.form)) add(mitrsDueDate(isoDate(job.dueDate), Boolean(job.dueDateEditedAt)), "TAX", `MITRS (${TAX_FORM_LABELS[job.form]})`, isoDate(job.periodEnd));
  }
  return [...found.values()].sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label) || (a.yearEnd ?? "").localeCompare(b.yearEnd ?? ""));
}

export const yearEndText = (yearEnd: string) => formatDate(new Date(`${yearEnd}T00:00:00Z`));
