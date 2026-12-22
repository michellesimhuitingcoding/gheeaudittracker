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
  // Every tax job the company has. mitrsDone is only meaningful for Form C and Form PT. `filed` is true once the return
  // itself has been submitted (Filed or later, or a submission date recorded), whether or not MITRS is still to do.
  taxJobs: { form: string; open: boolean; mitrsDone: boolean; filed?: boolean; periodEnd?: string }[];
  // The company's main return when it is not Form C or PT (Form B, BE, P, TF), and the period end its latest return is for.
  mainForm?: string;
  mainFormLabel?: string;
  mainReturnEnd?: string | null;
  // The latest financial period that has already ended. An old closed job never stands in for it: if nothing
  // has been opened for this period, the obligation is "not recorded", not "completed".
  expectedEnd?: string | null;
};
export type EngagementItem = { key: "AUDIT" | "FORM_C" | "MITRS" | "MBRS" | "MAIN_RETURN" | "OTHER_TAX"; label: string; status: ItemStatus; detail: string };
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
    // The return is judged on its own filing. A filed return waiting only for MITRS is not an open return: MITRS has its own line.
    const unfiled = returns.filter((job) => job.open && !(job.filed ?? false));
    items.push(
      returns.length === 0
        ? { key: "FORM_C", label: "Form C / PT", status: "NOT_RECORDED", detail: "No Form C job recorded" }
        : unfiled.length > 0
          ? { key: "FORM_C", label: "Form C / PT", status: "OUTSTANDING", detail: `${plural(unfiled.length, "return")} not yet filed` }
          : !returnForEnd(returns)
            ? { key: "FORM_C", label: "Form C / PT", status: "NOT_RECORDED", detail: `No return opened for the year end ${dmy(end!)}` }
            : { key: "FORM_C", label: "Form C / PT", status: "COMPLETED", detail: "Submitted" },
    );
    // MITRS follows the filing: due on each filed return, and waiting (still outstanding) on a return not yet filed.
    const toRecord = returns.filter((job) => !job.mitrsDone && (job.filed ?? !job.open));
    const waiting = returns.filter((job) => !job.mitrsDone && !(job.filed ?? !job.open));
    items.push(
      returns.length === 0
        ? { key: "MITRS", label: "MITRS", status: "NOT_RECORDED", detail: "No return to report yet" }
        : toRecord.length > 0 || waiting.length > 0
          ? {
              key: "MITRS",
              label: "MITRS",
              status: "OUTSTANDING",
              detail: [toRecord.length > 0 ? `${plural(toRecord.length, "submission")} to record` : null, waiting.length > 0 ? `${waiting.length} waiting for the return to be filed` : null].filter(Boolean).join(" · "),
            }
          : !returnForEnd(returns)
            ? { key: "MITRS", label: "MITRS", status: "NOT_RECORDED", detail: `No return opened for the year end ${dmy(end!)}` }
            : { key: "MITRS", label: "MITRS", status: "COMPLETED", detail: "Recorded" },
    );
  } else {
    items.push({ key: "FORM_C", label: "Form C / PT", status: "NOT_APPLICABLE", detail: hasTax ? "No Form C for this entity" : "No tax service" });
    items.push({ key: "MITRS", label: "MITRS", status: "NOT_APPLICABLE", detail: hasTax ? "No Form C for this entity" : "No tax service" });
  }

  if (input.services.includes("SECRETARIAL")) {
    // Every audit job counts, open or finished: a completed audit whose MBRS is not recorded is still owed.
    const owing = input.auditJobs.filter((job) => !job.mbrsDone);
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

  // The main return of a company that files something other than Form C or PT (Form B for an Enterprise, BE, P, TF). Its latest
  // ended period must have a job, exactly as for Form C, or it is "not recorded": an older finished return never stands in for it.
  const main = hasTax && input.mainForm && !["FORM_C", "FORM_PT"].includes(input.mainForm) ? input.mainForm : null;
  if (main) {
    const label = input.mainFormLabel ?? main;
    const mine = input.taxJobs.filter((job) => job.form === main);
    const unfiled = mine.filter((job) => job.open && !(job.filed ?? false));
    const latest = input.mainReturnEnd ?? null;
    items.push(
      mine.length === 0
        ? { key: "MAIN_RETURN", label, status: "NOT_RECORDED", detail: `No ${label} job recorded` }
        : unfiled.length > 0
          ? { key: "MAIN_RETURN", label, status: "OUTSTANDING", detail: `${plural(unfiled.length, "return")} not yet filed` }
          : latest && !mine.some((job) => job.periodEnd === latest)
            ? { key: "MAIN_RETURN", label, status: "NOT_RECORDED", detail: `No ${label} opened for the period ending ${dmy(latest)}` }
            : { key: "MAIN_RETURN", label, status: "COMPLETED", detail: "Filed" },
    );
  }

  // Other tax obligations (CP204, Form E and the rest) are judged only on jobs that exist. No job means nothing is assumed owed.
  const others = input.taxJobs.filter((job) => job.form !== "FORM_C" && job.form !== "FORM_PT" && job.form !== main);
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

// Every audit and tax job of the company, open or finished, each with its own period, plus the periods recorded but not yet opened.
export type FilterFacts = {
  services: string[];
  audits: { periodEnd: string | null; stage: string | null; preAudit: string | null; reportAcknowledged: boolean; mbrsDone: boolean; hasXbrl: boolean; open: boolean; archived: boolean }[];
  taxes: { form: string; periodEnd: string; open: boolean; filed: boolean; mitrsDone: boolean }[];
  unopened: { end: string; audit: boolean; tax: boolean }[];
};
// Pseudo stages for the stage filter: an audit finished and archived, and a period with no audit job opened yet.
export const STAGE_COMPLETED = "COMPLETED";
export const STAGE_NOT_OPENED = "NOT_OPENED";
// All the period ends a company has, from every job and every recorded or expected period.
export const periodEndsOfFacts = (facts: FilterFacts): string[] => [...new Set([...facts.audits.map((a) => a.periodEnd), ...facts.taxes.map((t) => t.periodEnd), ...facts.unopened.map((u) => u.end)].filter((d): d is string => !!d))];

// A company is listed once if it matches. Filters that describe one job (audit stage, Pre-Audit, secretarial status) must all be
// met by the SAME audit job, and the tax form by one tax job, so two different periods can never satisfy different halves of a filter.
// The period filter applies to the job it is combined with, or to either kind of job when it stands alone.
export function matchesDetail(f: DetailFilters, facts: FilterFacts): boolean {
  if (f.service !== "all" && !facts.services.includes(SERVICE_KEY[f.service])) return false;
  const auditFilter = !!(f.stage || f.preaudit || f.secretarial);
  const taxFilter = !!f.form;
  const notOpened = f.stage === STAGE_NOT_OPENED;
  const auditOk = (a: FilterFacts["audits"][number]) =>
    (!f.stage || (f.stage === STAGE_COMPLETED ? a.archived : a.stage === f.stage)) &&
    (!f.preaudit || (a.stage === "PRE_AUDIT" && (f.preaudit === "NONE" ? a.preAudit === null : a.preAudit === f.preaudit))) &&
    (!f.secretarial || (f.secretarial === "ack_pending" ? a.hasXbrl && !a.reportAcknowledged : f.secretarial === "mbrs_pending" ? a.hasXbrl && !a.mbrsDone : a.mbrsDone)) &&
    (!f.period || a.periodEnd === f.period);
  const taxOk = (t: FilterFacts["taxes"][number]) => (!f.form || t.form === f.form) && (!f.period || t.periodEnd === f.period);
  if (notOpened) return facts.unopened.some((u) => u.audit && (!f.period || u.end === f.period)) && !f.preaudit && !f.secretarial;
  if (auditFilter && !facts.audits.some(auditOk)) return false;
  if (taxFilter && !facts.taxes.some(taxOk)) return false;
  // A period on its own follows the service chosen: Audit and Secretarial look at audit jobs, Tax at tax jobs, All at either.
  if (f.period && !auditFilter && !taxFilter) {
    if (f.service === "tax") return facts.taxes.some(taxOk) || facts.unopened.some((u) => u.tax && u.end === f.period);
    if (f.service === "audit" || f.service === "secretarial") return facts.audits.some(auditOk) || facts.unopened.some((u) => u.audit && u.end === f.period);
    return facts.audits.some(auditOk) || facts.taxes.some(taxOk) || facts.unopened.some((u) => u.end === f.period);
  }
  return true;
}
