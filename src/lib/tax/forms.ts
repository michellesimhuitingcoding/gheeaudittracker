import type { EntityType, Role, TaxForm, TaxStage } from "@/generated/prisma/enums";
import { MANAGER_ROLES, OPERATIONAL_ROLES } from "@/lib/roles";

export const TAX_FORM_LABELS: Record<TaxForm, string> = {
  FORM_C: "Form C",
  FORM_B: "Form B",
  FORM_P: "Form P",
  FORM_TP: "Form TP",
  FORM_BE: "Form BE",
  FORM_E: "Form E",
  CP204: "CP204",
  CP500: "CP500",
  OTHER: "Other tax service",
};

export const TAX_FORMS = Object.keys(TAX_FORM_LABELS) as TaxForm[];

// The return a client of each type normally files for its year end.
const MAIN_FORM: Record<EntityType, TaxForm> = {
  SDN_BHD: "FORM_C",
  PLT: "FORM_C",
  ENTERPRISE: "FORM_B",
  PARTNERSHIP: "FORM_P",
  ASSOCIATION: "FORM_TP",
  INDIVIDUAL: "FORM_BE",
};

export const mainFormFor = (entityType: EntityType): TaxForm => MAIN_FORM[entityType];

// Filter tabs on the Tax jobs page.
export const TAX_FILTERS = ["all", "sdn", "enterprise", "other"] as const;
export type TaxFilter = (typeof TAX_FILTERS)[number];
export const TAX_FILTER_LABELS: Record<TaxFilter, string> = {
  all: "All",
  sdn: "Sdn Bhd (Form C)",
  enterprise: "Enterprise (Form B)",
  other: "Other",
};

export function parseTaxFilter(value: string | undefined): TaxFilter {
  return TAX_FILTERS.find((filter) => filter === value) ?? "all";
}

export function inTaxFilter(filter: TaxFilter, job: { form: TaxForm; client: { entityType: EntityType } }): boolean {
  if (filter === "all") return true;
  if (filter === "sdn") return job.form === "FORM_C";
  if (filter === "enterprise") return job.form === "FORM_B";
  return job.form !== "FORM_C" && job.form !== "FORM_B";
}

export const TAX_STAGE_LABELS: Record<TaxStage, string> = {
  DOCS_IN: "Docs In",
  PREPARING: "Preparing",
  MANAGER_REVIEW: "Manager Review",
  PARTNER_REVIEW: "Partner Review",
  CLIENT_OK: "Client OK",
  FILED: "Filed",
  DONE: "Done",
};

export const TAX_STAGES = Object.keys(TAX_STAGE_LABELS) as TaxStage[];

// Enterprise and individual clients skip Partner Review, and so do the small special
// services (CP204, CP500 and other tax services): Manager Review goes straight to Client OK.
export function skipsPartnerReview(form: TaxForm, entityType: EntityType): boolean {
  return entityType === "ENTERPRISE" || entityType === "INDIVIDUAL" || form === "CP204" || form === "CP500" || form === "OTHER";
}

export function nextTaxStage(current: TaxStage, skipPartner: boolean): TaxStage | null {
  const index = TAX_STAGES.indexOf(current);
  const next = TAX_STAGES[index + 1];
  if (!next) return null;
  return next === "PARTNER_REVIEW" && skipPartner ? "CLIENT_OK" : next;
}

// The stages shown for one job (Partner Review left out when it is skipped).
export const stagesFor = (skipPartner: boolean): TaxStage[] =>
  skipPartner ? TAX_STAGES.filter((stage) => stage !== "PARTNER_REVIEW") : TAX_STAGES;

const STAFF_LABEL = "Junior, Senior or Audit Administrative";

const MOVES_FROM: Record<TaxStage, { roles: readonly Role[]; label: string }> = {
  DOCS_IN: { roles: OPERATIONAL_ROLES, label: STAFF_LABEL },
  PREPARING: { roles: OPERATIONAL_ROLES, label: STAFF_LABEL },
  MANAGER_REVIEW: { roles: MANAGER_ROLES, label: "the client's Manager" },
  PARTNER_REVIEW: { roles: ["PARTNER"], label: "the client's Partner or a signing partner" },
  CLIENT_OK: { roles: OPERATIONAL_ROLES, label: STAFF_LABEL },
  FILED: { roles: OPERATIONAL_ROLES, label: STAFF_LABEL },
  DONE: { roles: [], label: "nobody (last stage)" },
};

type Viewer = { id: string; role: Role };
type People = {
  managerId: string | null;
  partnerId: string | null;
  seniorId: string | null;
  signingPartnerIds: string[];
  assignedStaffIds: string[];
};

export type TaxMoveCheck = { ok: true; to: TaxStage } | { ok: false; reason: string };

// Only the people who do the job move it: the client's own Junior/Senior staff at the
// working stages, the client's Manager at Manager Review, and the client's Partner or a
// signing partner at Partner Review.
export function checkTaxMove(viewer: Viewer, current: TaxStage, people: People, skipPartner: boolean): TaxMoveCheck {
  const to = nextTaxStage(current, skipPartner);
  if (!to) return { ok: false, reason: "This tax job is done." };

  const rule = MOVES_FROM[current];
  const reason = `Only ${rule.label} can move this job on from ${TAX_STAGE_LABELS[current]}.`;
  if (!rule.roles.includes(viewer.role)) return { ok: false, reason };
  if (current === "MANAGER_REVIEW" && people.managerId !== viewer.id) return { ok: false, reason };
  if (current === "PARTNER_REVIEW" && people.partnerId !== viewer.id && !people.signingPartnerIds.includes(viewer.id)) {
    return { ok: false, reason };
  }
  if (rule.roles === OPERATIONAL_ROLES) {
    const onTeam = people.seniorId === viewer.id || people.assignedStaffIds.includes(viewer.id);
    if (!onTeam) return { ok: false, reason };
  }
  return { ok: true, to };
}

export const needsTaxReviewNote = (current: TaxStage) => current === "MANAGER_REVIEW" || current === "PARTNER_REVIEW";

// ---- Due dates (dates are YYYY-MM-DD strings, Malaysia time) ----

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate(); // month is 1 to 12

// The last day of the month `months` after the month of `date`.
function endOfMonthAfter(date: string, months: number): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7)) - 1 + months;
  const y = year + Math.floor(month / 12);
  const m = (month % 12) + 1;
  return `${y}-${pad(m)}-${pad(lastDay(y, m))}`;
}

// What the system works out from the public ruling. Null when the firm has to set it:
// Form TP, CP204, CP500 and special tax services.
//  - Form C: 7 months after the accounting year end.
//  - Form B and Form P: 30 June after the year end.
//  - Form BE and Form E: 30 April after the calendar year.
export function calculateDueDate(form: TaxForm, periodEnd: string): string | null {
  const year = Number(periodEnd.slice(0, 4));
  if (form === "FORM_C") return endOfMonthAfter(periodEnd, 7);
  if (form === "FORM_B" || form === "FORM_P") return `${year + 1}-06-30`;
  if (form === "FORM_BE" || form === "FORM_E") return `${year + 1}-04-30`;
  return null;
}

// Individuals and Form E run on the calendar year; everything else on the client's year end.
export function periodEndFor(form: TaxForm, year: number, client: { fyeDay: number; fyeMonth: number }): string {
  if (form === "FORM_BE" || form === "FORM_E") return `${year}-12-31`;
  const day = Math.min(client.fyeDay, lastDay(year, client.fyeMonth));
  return `${year}-${pad(client.fyeMonth)}-${pad(day)}`;
}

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
