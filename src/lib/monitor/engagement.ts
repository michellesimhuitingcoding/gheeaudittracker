import { formCApplies } from "@/lib/deadlines";

// The overall engagement status of one company, worked out from the jobs that exist. Nothing here is typed in by anyone,
// so there is no second status to keep up to date, and no fixed order the obligations must follow.
//  - Completed: the obligation has been done for every job we hold.
//  - Outstanding: at least one job is open, or a step is still to record.
//  - Not applicable: the company does not have that service or form.
//  - Not recorded: the obligation applies, but no job or date has been recorded yet. It is not assumed done.

export type ItemStatus = "COMPLETED" | "OUTSTANDING" | "NOT_APPLICABLE" | "NOT_RECORDED";
export type EngagementInput = {
  services: string[];
  entityType: string;
  auditable: boolean;
  // Every audit job the company has, with whether it is still open and which period it is for.
  auditJobs: { open: boolean; mbrsDone: boolean; periodEnd?: string | null; year?: number }[];
  // Every tax job the company has. mitrsDone is only meaningful for Form C and Form PT.
  taxJobs: { form: string; open: boolean; mitrsDone: boolean; periodEnd?: string }[];
  // The latest financial period that has already ended. An old closed job never stands in for it: if nothing
  // has been opened for this period, the obligation is "not recorded", not "completed".
  expectedEnd?: string | null;
};
export type EngagementItem = { key: "AUDIT" | "FORM_C" | "MITRS" | "MBRS" | "OTHER_TAX"; label: string; status: ItemStatus; detail: string };
export type Overall = "COMPLETE" | "OUTSTANDING" | "NOT_RECORDED" | "NOT_APPLICABLE";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const dmy = (iso: string) => iso.split("-").reverse().join("/");

export function engagementOf(input: EngagementInput): { items: EngagementItem[]; overall: Overall } {
  const items: EngagementItem[] = [];
  const hasTax = input.services.includes("TAX");
  const openAudit = input.auditJobs.filter((job) => job.open);
  const end = input.expectedEnd ?? null;
  const auditForEnd = !end || input.auditJobs.some((job) => job.periodEnd === end || (!job.periodEnd && job.year === Number(end.slice(0, 4))));
  const returnForEnd = (returns: { periodEnd?: string }[]) => !end || returns.some((job) => job.periodEnd === end);
  if (input.services.includes("AUDIT") && input.auditable) {
    items.push(
      input.auditJobs.length === 0
        ? { key: "AUDIT", label: "Audit", status: "NOT_RECORDED", detail: "No audit job recorded" }
        : openAudit.length > 0
          ? { key: "AUDIT", label: "Audit", status: "OUTSTANDING", detail: `${plural(openAudit.length, "open period")}` }
          : !auditForEnd
            ? { key: "AUDIT", label: "Audit", status: "NOT_RECORDED", detail: `No audit job for the year end ${dmy(end!)}` }
            : { key: "AUDIT", label: "Audit", status: "COMPLETED", detail: "No open audit" },
    );
  } else items.push({ key: "AUDIT", label: "Audit", status: "NOT_APPLICABLE", detail: "No audit service" });

  const returns = input.taxJobs.filter((job) => job.form === "FORM_C" || job.form === "FORM_PT");
  if (hasTax && formCApplies(input.entityType)) {
    const open = returns.filter((job) => job.open);
    items.push(
      returns.length === 0
        ? { key: "FORM_C", label: "Form C / PT", status: "NOT_RECORDED", detail: "No Form C job recorded" }
        : open.length > 0
          ? { key: "FORM_C", label: "Form C / PT", status: "OUTSTANDING", detail: plural(open.length, "open return") }
          : !returnForEnd(returns)
            ? { key: "FORM_C", label: "Form C / PT", status: "NOT_RECORDED", detail: `No return opened for the year end ${dmy(end!)}` }
            : { key: "FORM_C", label: "Form C / PT", status: "COMPLETED", detail: "Submitted" },
    );
    const noMitrs = returns.filter((job) => !job.mitrsDone);
    items.push(
      returns.length === 0
        ? { key: "MITRS", label: "MITRS", status: "NOT_RECORDED", detail: "No return to report yet" }
        : !returnForEnd(returns) && noMitrs.length === 0
          ? { key: "MITRS", label: "MITRS", status: "NOT_RECORDED", detail: `No return opened for the year end ${dmy(end!)}` }
        : noMitrs.length > 0
          ? { key: "MITRS", label: "MITRS", status: "OUTSTANDING", detail: `${plural(noMitrs.length, "submission")} to record` }
          : { key: "MITRS", label: "MITRS", status: "COMPLETED", detail: "Recorded" },
    );
  } else {
    items.push({ key: "FORM_C", label: "Form C / PT", status: "NOT_APPLICABLE", detail: hasTax ? "No Form C for this entity" : "No tax service" });
    items.push({ key: "MITRS", label: "MITRS", status: "NOT_APPLICABLE", detail: hasTax ? "No Form C for this entity" : "No tax service" });
  }

  if (input.services.includes("SECRETARIAL")) {
    const owing = openAudit.filter((job) => !job.mbrsDone);
    items.push(
      input.auditJobs.length === 0
        ? { key: "MBRS", label: "MBRS", status: "NOT_RECORDED", detail: "No audit period recorded" }
        : owing.length > 0
          ? { key: "MBRS", label: "MBRS", status: "OUTSTANDING", detail: `${plural(owing.length, "submission")} to record` }
          : !auditForEnd
            ? { key: "MBRS", label: "MBRS", status: "NOT_RECORDED", detail: `No audit period for the year end ${dmy(end!)}` }
            : { key: "MBRS", label: "MBRS", status: "COMPLETED", detail: "Recorded" },
    );
  } else items.push({ key: "MBRS", label: "MBRS", status: "NOT_APPLICABLE", detail: "No secretarial service" });

  // Other tax obligations (CP204, Form E and the rest) are judged only on jobs that exist. No job means nothing is assumed owed.
  const others = input.taxJobs.filter((job) => job.form !== "FORM_C" && job.form !== "FORM_PT");
  if (others.length > 0) {
    const open = others.filter((job) => job.open);
    items.push(open.length > 0 ? { key: "OTHER_TAX", label: "Other tax", status: "OUTSTANDING", detail: plural(open.length, "open obligation") } : { key: "OTHER_TAX", label: "Other tax", status: "COMPLETED", detail: "None open" });
  }

  const statuses = items.map((item) => item.status);
  const overall: Overall = statuses.includes("OUTSTANDING") ? "OUTSTANDING" : statuses.includes("NOT_RECORDED") ? "NOT_RECORDED" : statuses.includes("COMPLETED") ? "COMPLETE" : "NOT_APPLICABLE";
  return { items, overall };
}

export const OVERALL_LABELS: Record<Overall, string> = {
  COMPLETE: "All applicable obligations complete",
  OUTSTANDING: "Obligations outstanding",
  NOT_RECORDED: "Some information not recorded",
  NOT_APPLICABLE: "No applicable obligations",
};
export const ITEM_LABELS: Record<ItemStatus, string> = { COMPLETED: "Completed", OUTSTANDING: "Outstanding", NOT_APPLICABLE: "Not applicable", NOT_RECORDED: "Not recorded" };

// ---- the service and detail filters ----

export const SERVICES = ["all", "audit", "tax", "secretarial"] as const;
export type ServiceFilter = (typeof SERVICES)[number];
export const SERVICE_LABELS: Record<ServiceFilter, string> = { all: "All services", audit: "Audit", tax: "Tax", secretarial: "Secretarial" };
const SERVICE_KEY: Record<Exclude<ServiceFilter, "all">, string> = { audit: "AUDIT", tax: "TAX", secretarial: "SECRETARIAL" };

export type DetailFilters = { service: ServiceFilter; period: string; stage: string; preaudit: string; form: string; secretarial: string };
export const PRE_AUDIT_FILTERS = ["", "NONE", "DRAFT", "SUBMITTED", "SENT_TO_PARTNER", "APPROVED"] as const;
export const SECRETARIAL_FILTERS = ["", "ack_pending", "mbrs_pending", "mbrs_done"] as const;

export function parseDetailFilters(raw: Record<string, string | undefined>): DetailFilters {
  const pick = <T extends string>(value: string | undefined, allowed: readonly T[], fallback: T): T => value !== undefined && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
  return {
    service: pick(raw.service, SERVICES, "all"),
    period: /^\d{4}-\d{2}-\d{2}$/.test(raw.period ?? "") ? raw.period! : "",
    stage: /^[A-Z_]{3,30}$/.test(raw.stage ?? "") ? raw.stage! : "",
    preaudit: pick(raw.preaudit, PRE_AUDIT_FILTERS, ""),
    form: /^[A-Z0-9_]{2,12}$/.test(raw.form ?? "") ? raw.form! : "",
    secretarial: pick(raw.secretarial, SECRETARIAL_FILTERS, ""),
  };
}
export const hasDetailFilters = (f: DetailFilters) => f.service !== "all" || !!(f.period || f.stage || f.preaudit || f.form || f.secretarial);

export type FilterFacts = {
  services: string[];
  audits: { periodEnd: string | null; stage: string | null; preAudit: string | null; reportAcknowledged: boolean; mbrsDone: boolean; hasXbrl: boolean }[];
  taxes: { form: string; periodEnd: string }[];
};

// A company is listed once if it matches. Filters that describe one job (audit stage, Pre-Audit, secretarial status) must all be
// met by the SAME audit job, and the tax form by one tax job, so two different periods can never satisfy different halves of a filter.
// The period filter applies to the job it is combined with, or to either kind of job when it stands alone.
export function matchesDetail(f: DetailFilters, facts: FilterFacts): boolean {
  if (f.service !== "all" && !facts.services.includes(SERVICE_KEY[f.service])) return false;
  const auditFilter = !!(f.stage || f.preaudit || f.secretarial);
  const taxFilter = !!f.form;
  const auditOk = (a: FilterFacts["audits"][number]) =>
    (!f.stage || a.stage === f.stage) &&
    (!f.preaudit || (a.stage === "PRE_AUDIT" && (f.preaudit === "NONE" ? a.preAudit === null : a.preAudit === f.preaudit))) &&
    (!f.secretarial || (f.secretarial === "ack_pending" ? a.hasXbrl && !a.reportAcknowledged : f.secretarial === "mbrs_pending" ? a.hasXbrl && !a.mbrsDone : a.mbrsDone)) &&
    (!f.period || a.periodEnd === f.period);
  const taxOk = (t: FilterFacts["taxes"][number]) => (!f.form || t.form === f.form) && (!f.period || t.periodEnd === f.period);
  if (auditFilter && !facts.audits.some(auditOk)) return false;
  if (taxFilter && !facts.taxes.some(taxOk)) return false;
  if (f.period && !auditFilter && !taxFilter) return facts.audits.some(auditOk) || facts.taxes.some(taxOk);
  return true;
}
