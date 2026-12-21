import type { Prisma } from "@/generated/prisma/client";
import { isManagerOf } from "@/lib/clients/manager-of";
import type { EntityType, Role, TaxForm, TaxStage } from "@/generated/prisma/enums";
import { BILLING_ROLES, PRINTING_ROLES } from "@/lib/jobs/stages";
import { MANAGER_ROLES, OPERATIONAL_ROLES } from "@/lib/roles";

export const TAX_FORM_LABELS: Record<TaxForm, string> = {
  FORM_C: "Form C",
  FORM_PT: "Form PT",
  FORM_B: "Form B",
  FORM_BE: "Form BE",
  FORM_M: "Form M",
  FORM_P: "Form P",
  FORM_TA: "Form TA",
  FORM_TC: "Form TC",
  FORM_TF: "Form TF",
  FORM_TP: "Form TP",
  FORM_E: "Form E",
  FORM_EA: "Form EA",
  CP58: "CP58",
  CP22: "CP22",
  CP22A: "CP22A",
  CP21: "CP21",
  CP204: "CP204",
  CP204A: "CP204A",
  CP204B: "CP204B",
  CP500: "CP500",
  CP37: "CP37",
  CP37A: "CP37A",
  CP37D: "CP37D",
  FORM_Q: "Form Q",
  FORM_N: "Form N",
  OTHER: "Other tax service",
};

// What each form is for, as LHDN names it, shown beside the code when choosing.
export const TAX_FORM_NAMES: Record<TaxForm, string> = {
  FORM_C: "Company (Sdn Bhd)",
  FORM_PT: "Limited liability partnership (PLT)",
  FORM_B: "Individual with business income (Enterprise)",
  FORM_BE: "Individual with no business income",
  FORM_M: "Non-resident individual",
  FORM_P: "Partnership",
  FORM_TA: "Trust body",
  FORM_TC: "Unit trust or property trust",
  FORM_TF: "Association",
  FORM_TP: "Deceased person's estate",
  FORM_E: "Employer's annual return",
  FORM_EA: "Employee remuneration statements",
  CP58: "Incentive payments to agents, dealers and distributors",
  CP22: "New employee notification",
  CP22A: "Employee leaving notification",
  CP21: "Employee leaving Malaysia",
  CP204: "Tax estimate",
  CP204A: "Revised tax estimate",
  CP204B: "Notification of a change in accounting period",
  CP500: "Instalment payments (individual with business)",
  CP37: "Withholding tax: royalty and interest (section 109)",
  CP37A: "Withholding tax: contract payments to non-residents (section 107A)",
  CP37D: "Withholding tax: special classes of income (section 109B)",
  FORM_Q: "Appeal against an assessment",
  FORM_N: "Late appeal (extension of time to file Form Q)",
  OTHER: "Any other service, named by hand",
};

// The choice list grouped the way a tax agent thinks of the work.
export const TAX_FORM_GROUPS: { label: string; forms: TaxForm[] }[] = [
  { label: "Annual returns", forms: ["FORM_C", "FORM_PT", "FORM_B", "FORM_BE", "FORM_M", "FORM_P", "FORM_TA", "FORM_TC", "FORM_TF", "FORM_TP"] },
  { label: "Employer", forms: ["FORM_E", "FORM_EA", "CP58", "CP22", "CP22A", "CP21"] },
  { label: "Tax in advance", forms: ["CP204", "CP204A", "CP204B", "CP500"] },
  { label: "Withholding tax", forms: ["CP37", "CP37A", "CP37D"] },
  { label: "Appeals", forms: ["FORM_Q", "FORM_N"] },
  { label: "Other", forms: ["OTHER"] },
];

// Suggestions for naming an "Other tax service" (any wording works).
export const OTHER_SERVICE_IDEAS = [
  "CP39 monthly tax deduction (PCB)",
  "RPGT: disposal of property (CKHT 1A)",
  "RPGT: acquisition (CKHT 1)",
  "RPGT: other forms (CKHT 3, 4, 5)",
  "Tax audit or investigation",
  "Tax clearance or refund",
  "Tax registration (TIN)",
  "Stamp duty",
  "Tax advisory",
] as const;

// The return a client of each type normally files for its year end.
const MAIN_FORM: Record<EntityType, TaxForm> = {
  SDN_BHD: "FORM_C",
  PLT: "FORM_PT",
  ENTERPRISE: "FORM_B",
  PARTNERSHIP: "FORM_P",
  ASSOCIATION: "FORM_TF",
  INDIVIDUAL: "FORM_BE",
};

export const mainFormFor = (entityType: EntityType): TaxForm => MAIN_FORM[entityType];

// Filter tabs on the Tax jobs page.
export const TAX_FILTERS = ["all", "sdn", "plt", "enterprise", "appeals", "other"] as const;
export type TaxFilter = (typeof TAX_FILTERS)[number];
export const TAX_FILTER_LABELS: Record<TaxFilter, string> = {
  all: "All",
  sdn: "Sdn Bhd (Form C)",
  plt: "PLT (Form PT)",
  enterprise: "Enterprise (Form B)",
  appeals: "Appeals",
  other: "Other",
};

export function parseTaxFilter(value: string | undefined): TaxFilter {
  return TAX_FILTERS.find((filter) => filter === value) ?? "all";
}

export function inTaxFilter(filter: TaxFilter, job: { form: TaxForm }): boolean {
  if (filter === "all") return true;
  if (filter === "sdn") return job.form === "FORM_C";
  if (filter === "plt") return job.form === "FORM_PT";
  if (filter === "enterprise") return job.form === "FORM_B";
  if (filter === "appeals") return job.form === "FORM_Q" || job.form === "FORM_N";
  return !["FORM_C", "FORM_PT", "FORM_B", "FORM_Q", "FORM_N"].includes(job.form);
}

export const TAX_STAGE_LABELS: Record<TaxStage, string> = {
  DOCS_IN: "Docs In",
  PREPARING: "Preparing",
  MANAGER_REVIEW: "Manager Review",
  PARTNER_REVIEW: "Partner Review",
  FINALISATION: "Finalisation",
  CLIENT_OK: "Client OK",
  FILED: "Filed",
  PRINTING: "Printing and billing",
  BILL: "Billing (old stage)",
  DESPATCH: "Client sign and despatch",
  DONE: "Done",
};

// Bill is an old stage (billing is now done together with printing); it is kept only for old history rows.
export const TAX_STAGES = (Object.keys(TAX_STAGE_LABELS) as TaxStage[]).filter((stage) => stage !== "BILL");

// Enterprise tax returns end like an audit report: after filing, Audit Admin prints and Admin bills (in either
// order), then the signed report is despatched (the last stage). Other tax jobs go from Filed to Done.
export const CLOSING_TAX_STAGES: readonly TaxStage[] = ["PRINTING", "BILL", "DESPATCH"];
// A sole proprietor files Form B as an Enterprise or as an Individual client, so both get printing, billing and despatch.
export const hasClosingSteps = (form: TaxForm, entityType: EntityType): boolean => (entityType === "ENTERPRISE" || entityType === "INDIVIDUAL") && form === "FORM_B";

// The names staff see on a job with closing steps: the Enterprise report and tax computation,
// the client signing it, and its submission to LHDN.
export const taxStageLabelFor = (stage: TaxStage, closing: boolean): string =>
  closing && stage === "PREPARING"
    ? "Report and tax computation"
    : closing && stage === "CLIENT_OK"
      ? "Client sign"
      : closing && stage === "FILED"
        ? "Submitted to LHDN"
        : TAX_STAGE_LABELS[stage];

// A company's Form C and a PLT's Form PT are each followed by a MITRS submission, which finishes the job.
export const needsMitrs = (form: TaxForm): boolean => form === "FORM_C" || form === "FORM_PT";

export const MITRS_DAYS = 30;

// MITRS is due 30 days after the return's due date, counting the e-filing grace of one calendar month
// (to the month end). A date staff changed (an approved extension) is taken as the final date. YYYY-MM-DD.
export const mitrsDueDate = (returnDue: string, changed = false): string => {
  const last = changed ? returnDue : endOfMonthAfter(returnDue, 1);
  return new Date(Date.parse(`${last}T00:00:00Z`) + MITRS_DAYS * 86_400_000).toISOString().slice(0, 10);
};

// A Form C follows the audit: drafting, the two reviews, finalisation, client signature, submission
// and then MITRS.
const FORM_C_LABELS: Partial<Record<TaxStage, string>> = {
  PREPARING: "Drafting",
  MANAGER_REVIEW: "Manager review",
  PARTNER_REVIEW: "Partner review",
  CLIENT_OK: "Client signature",
  FILED: "Submission",
  DONE: "MITRS",
};

// Form E runs like other tax jobs, with its steps named for payroll and the client's signed draft.
const FORM_E_LABELS: Partial<Record<TaxStage, string>> = { DOCS_IN: "Payroll from client", CLIENT_OK: "Client signs draft", FILED: "Submitted" };

export const taxStageName = (stage: TaxStage, form: TaxForm, entityType: EntityType): string =>
  (form === "FORM_E" ? FORM_E_LABELS[stage] : undefined) ??
  (form === "FORM_C" ? FORM_C_LABELS[stage] : form === "FORM_PT" && stage === "DONE" ? "MITRS" : undefined) ?? taxStageLabelFor(stage, hasClosingSteps(form, entityType));

// Forms that can leave the client with tax to pay. Employer and notification forms do not, and CP204
// is paid by monthly instalments, which are not tracked.
const NOTHING_TO_PAY: readonly TaxForm[] = ["FORM_E", "FORM_EA", "CP58", "CP22", "CP22A", "CP21", "CP204", "CP204A", "CP204B"];
export const recordsTaxPaid = (form: TaxForm): boolean => !NOTHING_TO_PAY.includes(form);

export const isTaxJobFinished = (job: { stage: TaxStage; despatchedAt: Date | null; noDespatch?: boolean }): boolean =>
  job.stage === "DONE" || (job.stage === "DESPATCH" && (job.despatchedAt !== null || job.noDespatch === true));

// A job is finished at Done, or (with closing steps) once its despatch is recorded.
export const openTaxJobWhere: Prisma.TaxJobWhereInput = {
  OR: [{ stage: { notIn: ["DONE", "DESPATCH"] } }, { stage: "DESPATCH", despatchedAt: null, noDespatch: false }],
};

// Form E is filed every year by an employer. It applies when the client has staff, or has an
// E number (then an empty return is still due). Only the ones we file for get a job.
export function formEApplies(client: { hasEmployees: string; employerENo: string | null }): boolean {
  return client.hasEmployees === "YES" || Boolean(client.employerENo?.trim());
}

export const isNilFormE = (client: { hasEmployees: string }) => client.hasEmployees !== "YES";

// Form E jobs open by themselves from 1 February to 30 June (the due date is 30 April) for the calendar
// year just ended. Outside those months nothing opens by itself; the manual button still works.
export function formEYearToOpen(today: string): number | null {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  return month >= 2 && month <= 6 ? year - 1 : null;
}

// Forms that are routine filings: no Partner Review, whoever the client is.
const NO_PARTNER_REVIEW: readonly TaxForm[] = [
  "FORM_EA", "CP58", "CP22", "CP22A", "CP21", "CP204", "CP204A", "CP204B", "CP500", "CP37", "CP37A", "CP37D", "OTHER",
];

// Enterprise and individual clients skip Partner Review, and so do routine filings:
// Manager Review goes straight to Client OK.
export function skipsPartnerReview(form: TaxForm, entityType: EntityType): boolean {
  return entityType === "ENTERPRISE" || entityType === "INDIVIDUAL" || NO_PARTNER_REVIEW.includes(form);
}

export function nextTaxStage(current: TaxStage, skipPartner: boolean, closing = false, formC = false): TaxStage | null {
  if (current === "FILED") return closing ? "PRINTING" : "DONE";
  if (current === "DESPATCH" || current === "BILL" || current === "DONE") return null;
  if (current === "PRINTING") return "DESPATCH";
  const stages = stagesFor(skipPartner, closing, formC);
  const index = stages.indexOf(current);
  // A stage that is no longer a step of this job carries on from the step after it.
  if (index < 0) return current === "PARTNER_REVIEW" ? (formC ? "FINALISATION" : "CLIENT_OK") : stages[0];
  return stages[index + 1] ?? null;
}

// The stages shown for one job (Partner Review left out when it is skipped).
export const stagesFor = (skipPartner: boolean, closing = false, formC = false): TaxStage[] =>
  TAX_STAGES.filter(
    (stage) =>
      !(skipPartner && stage === "PARTNER_REVIEW") &&
      !(formC ? stage === "DOCS_IN" : stage === "FINALISATION") &&
      !(closing ? stage === "DONE" : CLOSING_TAX_STAGES.includes(stage)),
  );

const STAFF_LABEL = "Junior, Senior or Audit Administrative";

const MOVES_FROM: Record<TaxStage, { roles: readonly Role[]; label: string }> = {
  DOCS_IN: { roles: OPERATIONAL_ROLES, label: STAFF_LABEL },
  PREPARING: { roles: OPERATIONAL_ROLES, label: STAFF_LABEL },
  MANAGER_REVIEW: { roles: MANAGER_ROLES, label: "the client's Manager" },
  PARTNER_REVIEW: { roles: ["PARTNER"], label: "the client's Partner or a signing partner" },
  FINALISATION: { roles: MANAGER_ROLES, label: "the client's Manager" },
  CLIENT_OK: { roles: OPERATIONAL_ROLES, label: STAFF_LABEL },
  FILED: { roles: OPERATIONAL_ROLES, label: STAFF_LABEL },
  PRINTING: { roles: [...PRINTING_ROLES, ...BILLING_ROLES], label: "Audit Admin and Admin" },
  BILL: { roles: [], label: "nobody (an old stage)" },
  DESPATCH: { roles: [], label: "nobody (the person in charge records the despatch)" },
  DONE: { roles: [], label: "nobody (last stage)" },
};

type Viewer = { id: string; role: Role };
type People = {
  managerId: string | null;
  jointManagerIds?: string[];
  jointManagers?: { staffId: string }[];
  partnerId: string | null;
  seniorId: string | null;
  signingPartnerIds: string[];
  assignedStaffIds: string[];
};

export type TaxMoveCheck = { ok: true; to: TaxStage } | { ok: false; reason: string };

// Only the people who do the job move it: the client's own Junior/Senior staff at the
// working stages, the client's Manager at Manager Review, and the client's Partner or a
// signing partner at Partner Review.
export function checkTaxMove(
  viewer: Viewer,
  current: TaxStage,
  people: People,
  skipPartner: boolean,
  closing = false,
  formC = false,
  // True for the forms finished by recording MITRS rather than by moving on.
  mitrs = formC,
): TaxMoveCheck {
  const to = nextTaxStage(current, skipPartner, closing, formC);
  if (!to) return { ok: false, reason: "This tax job is done." };
  // Form C and Form PT are finished by recording the MITRS submission, not by moving them on.
  if (mitrs && current === "FILED") {
    return { ok: false, reason: "Record the MITRS submission date to finish this job." };
  }
  // Printing and billing are finished one by one (Audit Admin, Admin); the job moves on by itself.
  if (current === "PRINTING") {
    return { ok: false, reason: "Audit Admin finishes the printing and Admin the billing. The job moves on when both are done." };
  }

  const rule = MOVES_FROM[current];
  // Master Admin can move a job along its working stages when the staff cannot. Review and sign-off stages stay with the reviewer.
  if (viewer.role === "MASTER_ADMIN" && rule.roles === OPERATIONAL_ROLES) return { ok: true, to };
  const reason = `Only ${rule.label} can move this job on from ${(formC ? FORM_C_LABELS[current] : undefined) ?? TAX_STAGE_LABELS[current]}.`;
  if (!rule.roles.includes(viewer.role)) return { ok: false, reason };
  if ((current === "MANAGER_REVIEW" || current === "FINALISATION") && !isManagerOf(viewer.id, people)) return { ok: false, reason };
  if (current === "PARTNER_REVIEW" && people.partnerId !== viewer.id && !people.signingPartnerIds.includes(viewer.id)) {
    return { ok: false, reason };
  }
  if (rule.roles === OPERATIONAL_ROLES) {
    const onTeam = people.seniorId === viewer.id || people.assignedStaffIds.includes(viewer.id);
    if (!onTeam) return { ok: false, reason };
  }
  return { ok: true, to };
}

// A Master Admin moving a tax job on for the staff who normally would is a rescue, and needs a reason.
export const isTaxStageRescue = (role: Role, current: TaxStage): boolean =>
  role === "MASTER_ADMIN" && MOVES_FROM[current].roles === OPERATIONAL_ROLES;

export const needsTaxReviewNote = (current: TaxStage) => current === "MANAGER_REVIEW" || current === "PARTNER_REVIEW";

// ---- Due dates (dates are YYYY-MM-DD strings, Malaysia time) ----

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate(); // month is 1 to 12

// The last day of the month `months` after the month of `date`.
function endOfMonthAfter(date: string, months: number): string {
  const year = Number(date.slice(0, 4));
  const total = year * 12 + (Number(date.slice(5, 7)) - 1) + months;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return `${y}-${pad(m)}-${pad(lastDay(y, m))}`;
}

// What the system works out from the public ruling. Null when the firm has to set it
// (instalments, withholding tax, employee notifications, late appeals, other services).
//  - Form C and Form PT: 7 months after the accounting year end, to the end of that month.
//  - Form B and Form P: 30 June after the year end.
//  - Form BE, M, TA, TC, TF and TP: 30 April after the year end (30 June if there is business income: edit it).
//  - Form E: 30 April after the calendar year (the firm's rule); Form EA: end of February; CP58: 31 March.
//  - Form Q (appeal): 30 days after the date of the assessment notice.
//  - CP204 (estimate of tax payable): 31 days before the first day of the basis period (30 days before the last day of the period before).
//  - CP204B (notification of a change in accounting period): one month before the closing date it relates to.
export function calculateDueDate(form: TaxForm, periodEnd: string, noticeDate?: string | null): string | null {
  const year = Number(periodEnd.slice(0, 4));
  if (form === "FORM_C" || form === "FORM_PT") return endOfMonthAfter(periodEnd, 7);
  if (form === "FORM_B" || form === "FORM_P") return `${year + 1}-06-30`;
  if (["FORM_BE", "FORM_M", "FORM_TA", "FORM_TC", "FORM_TF", "FORM_TP", "FORM_E"].includes(form)) return `${year + 1}-04-30`;
  if (form === "FORM_EA") return `${year + 1}-02-${pad(lastDay(year + 1, 2))}`;
  if (form === "CP58") return `${year + 1}-03-31`;
  if (form === "FORM_Q") return noticeDate ? addDays(noticeDate, 30) : null;
  // CP204: 30 days before the day the basis period begins is counted from the last day of the period before it. LHDN's published
  // examples: a basis period starting 01/01/2023 is due 01/12/2022, 01/03/2023 is 29/01/2023, 01/07/2023 is 31/05/2023.
  if (form === "CP204") return cp204DeadlineFromStart(addDays(sameDayLastYear(periodEnd), 1));
  // CP204B: one month before the closing date it relates to (LHDN PR 6/2021 examples 6 and 7: 30/09/2021 gives 30/08/2021, and 31/03/2021 gives 28/02/2021).
  if (form === "CP204B") return oneMonthBefore(periodEnd);
  return null;
}

// The deadline for a CP204 whose basis period begins on `start`: 31 days before it (30 days before the last day of the period before).
export const cp204DeadlineFromStart = (start: string): string => addDays(start, -31);

// The same date one year earlier, kept inside the month (29 February becomes 28 February).
function sameDayLastYear(date: string): string {
  const year = Number(date.slice(0, 4)) - 1;
  const month = Number(date.slice(5, 7));
  return `${year}-${pad(month)}-${pad(Math.min(Number(date.slice(8, 10)), lastDay(year, month)))}`;
}

// The same day of the month before, or the last day of that month when it is shorter.
export function oneMonthBefore(date: string): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const [y, m] = month === 1 ? [year - 1, 12] : [year, month - 1];
  return `${y}-${pad(m)}-${pad(Math.min(Number(date.slice(8, 10)), lastDay(y, m)))}`;
}

export function addDays(date: string, days: number): string {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

// Individuals, employer forms and CP58 run on the calendar year; the rest on the client's year end.
const CALENDAR_YEAR_FORMS: readonly TaxForm[] = ["FORM_BE", "FORM_M", "FORM_E", "FORM_EA", "CP58"];

export function periodEndFor(form: TaxForm, year: number, client: { fyeDay: number; fyeMonth: number }): string {
  if (CALENDAR_YEAR_FORMS.includes(form)) return `${year}-12-31`;
  const day = Math.min(client.fyeDay, lastDay(year, client.fyeMonth));
  return `${year}-${pad(client.fyeMonth)}-${pad(day)}`;
}

// CP204: revising the estimate is allowed in the 6th, 9th and 11th month of the basis period (the
// 12 months ending on the job's year end). Instalments fall due on the 15th, and a revision received after
// the 15th only applies from the next instalment, so the firm's target date to hear from the client is the
// 15th of that month. The reminder opens at the start of the month before it, to leave time to ask.
export const REVISION_MONTHS = [6, 9, 11] as const;

export function revisionWindows(periodEnd: string): { month: number; opensOn: string; dueOn: string }[] {
  return REVISION_MONTHS.map((month) => ({
    month,
    dueOn: `${endOfMonthAfter(periodEnd, month - 12).slice(0, 8)}15`,
    opensOn: addDays(endOfMonthAfter(periodEnd, month - 14), 1),
  }));
}

// The last day of the month a date falls in: a revision can still be filed until then.
export const endOfMonthOf = (date: string) => endOfMonthAfter(date, 0);

export const ordinalMonth = (month: number) => `${month}th month`;

// How far a due date is from today: negative once overdue.
export function daysUntil(dueDate: string, today: string): number {
  return Math.round((Date.parse(`${dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

export function dueTone(days: number | null): "muted" | "cobalt" | "gold" | "alert" {
  if (days === null) return "muted";
  if (days < 0) return "alert";
  if (days <= 30) return "gold";
  return "cobalt";
}
