// Pure rules for a company's annual sales and agreed fees. No database here, so every rule can be tested alone.
// Amounts are kept in cents (whole numbers) so totals never drift.

export type SalesStatus = "PRELIMINARY" | "MANAGER_CONFIRMED" | "FINALISED";
export type SalesSource = "AUDITED_FS" | "UNAUDITED_FS" | "MANAGEMENT_ACCOUNTS" | "TRIAL_BALANCE" | "CLIENT_PROVIDED" | "IMPORTED" | "OTHER";
export type FeeStatus = "PRELIMINARY" | "CONFIRMED";
export type FeeSource = "ENGAGEMENT_LETTER" | "FEE_AGREEMENT" | "PARTNER_INSTRUCTION" | "IMPORTED" | "OTHER";
export type FeeService = "AUDIT" | "TAX";

export const SALES_STATUS_LABELS: Record<SalesStatus, string> = { PRELIMINARY: "Preliminary", MANAGER_CONFIRMED: "Manager Confirmed", FINALISED: "Finalised" };
export const SALES_SOURCE_LABELS: Record<SalesSource, string> = {
  AUDITED_FS: "Audited financial statements",
  UNAUDITED_FS: "Unaudited financial statements",
  MANAGEMENT_ACCOUNTS: "Management accounts",
  TRIAL_BALANCE: "Trial balance",
  CLIENT_PROVIDED: "Client-provided information",
  IMPORTED: "Imported historical record",
  OTHER: "Other (say which)",
};
export const FEE_STATUS_LABELS: Record<FeeStatus, string> = { PRELIMINARY: "Preliminary", CONFIRMED: "Confirmed" };
export const FEE_SOURCE_LABELS: Record<FeeSource, string> = {
  ENGAGEMENT_LETTER: "Signed engagement letter",
  FEE_AGREEMENT: "Confirmed fee agreement",
  PARTNER_INSTRUCTION: "Approved Partner instruction",
  IMPORTED: "Imported historical record",
  OTHER: "Other (say which)",
};
export const FEE_SERVICE_LABELS: Record<FeeService, string> = { AUDIT: "Audit fee", TAX: "Tax fee" };

export const SALES_STATUSES = Object.keys(SALES_STATUS_LABELS) as SalesStatus[];
export const SALES_SOURCES = Object.keys(SALES_SOURCE_LABELS) as SalesSource[];
export const FEE_STATUSES = Object.keys(FEE_STATUS_LABELS) as FeeStatus[];
export const FEE_SOURCES = Object.keys(FEE_SOURCE_LABELS) as FeeSource[];

// A Finalised figure is checked against financial statements. Nothing else counts.
export const FINALISING_SOURCES: readonly SalesSource[] = ["AUDITED_FS", "UNAUDITED_FS"];
export const salesRank = (status: SalesStatus) => SALES_STATUSES.indexOf(status);
export const isSettledSales = (status: SalesStatus) => status !== "PRELIMINARY";

// ---- Money ----

export const toCents = (value: string | number): number => Math.round(Number(value) * 100);
export const fromCents = (cents: number): string => (cents / 100).toFixed(2);
export const formatRm = (cents: number | null | undefined): string =>
  cents === null || cents === undefined ? "Not recorded" : `RM ${(cents / 100).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ---- Financial periods ----

const dayMs = 86_400_000;
const asUtc = (iso: string) => new Date(`${iso}T00:00:00Z`).getTime();

// Length of a period in months (a 12-month year gives 12, a 6-month first period gives 6).
export const periodMonths = (start: string, end: string): number => Math.round(((asUtc(end) - asUtc(start)) / dayMs + 1) / 30.4375);
// A financial year may be shorter or longer than 12 months but not more than 18 (Companies Act 2016).
export const MAX_PERIOD_MONTHS = 18;

export function periodProblem(start: string, end: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || Number.isNaN(asUtc(start)) || Number.isNaN(asUtc(end))) return "Enter valid period dates.";
  if (end <= start) return "The period end must be after its start.";
  if (periodMonths(start, end) > MAX_PERIOD_MONTHS) return "A financial period cannot be longer than 18 months.";
  return null;
}

// ---- Year-on-year ----

export type PeriodSales = { periodStart: string; periodEnd: string; amountCents: number; status: SalesStatus };

export type SalesComparison =
  | { kind: "UNAVAILABLE"; note: string }
  | { kind: "PREVIOUS_NIL"; note: string; changeCents: number }
  | {
      kind: "COMPARED";
      changeCents: number;
      // Percentage on the actual figures, only when both periods have the same length.
      changePct: number | null;
      differentLength: boolean;
      monthsCurrent: number;
      monthsPrevious: number;
      // A planning estimate only, never a recorded figure: the actual sales are always kept.
      annualisedCurrentCents: number;
      annualisedPreviousCents: number;
      annualisedChangePct: number | null;
      preliminary: boolean;
    };

const annualise = (cents: number, months: number) => Math.round((cents / months) * 12);
const pct = (change: number, base: number) => Math.round((change / base) * 1000) / 10;

export function compareSales(current: PeriodSales | null, previous: PeriodSales | null): SalesComparison {
  if (!current || !previous) return { kind: "UNAVAILABLE", note: "Not available: one of the two years is not recorded." };
  const changeCents = current.amountCents - previous.amountCents;
  if (previous.amountCents === 0) return { kind: "PREVIOUS_NIL", note: "Not comparable: the previous year's sales were nil.", changeCents };
  const monthsCurrent = periodMonths(current.periodStart, current.periodEnd);
  const monthsPrevious = periodMonths(previous.periodStart, previous.periodEnd);
  const differentLength = monthsCurrent !== monthsPrevious;
  const annualisedCurrentCents = annualise(current.amountCents, monthsCurrent);
  const annualisedPreviousCents = annualise(previous.amountCents, monthsPrevious);
  return {
    kind: "COMPARED",
    changeCents,
    changePct: differentLength ? null : pct(changeCents, previous.amountCents),
    differentLength,
    monthsCurrent,
    monthsPrevious,
    annualisedCurrentCents,
    annualisedPreviousCents,
    annualisedChangePct: annualisedPreviousCents === 0 ? null : pct(annualisedCurrentCents - annualisedPreviousCents, annualisedPreviousCents),
    preliminary: current.status === "PRELIMINARY" || previous.status === "PRELIMINARY",
  };
}

// ---- Which figure is "current" ----

export type SalesRevision = PeriodSales & { revisionNo: number };
export type FeeRevisionView = {
  revisionNo: number;
  periodEnd: string;
  amountCents: number | null;
  notApplicable: boolean;
  status: FeeStatus;
  effectiveFrom: string;
};

export const currentSales = <T extends { revisionNo: number }>(revisions: T[]): T | null => revisions.reduce<T | null>((best, row) => (!best || row.revisionNo > best.revisionNo ? row : best), null);

// The revision in force on a date: the highest revision number whose effective date has arrived.
export function currentFee<T extends { revisionNo: number; effectiveFrom: string }>(revisions: T[], asOf: string): T | null {
  return currentSales(revisions.filter((row) => row.effectiveFrom <= asOf));
}

// ---- Planning baseline ----

// Confirmed: a settled figure for the period itself. Preliminary: a figure for the period not yet settled.
// Carried forward: no figure for the period, so the last settled one from an earlier period is shown as a guide.
// Not recorded: nothing to show. Not applicable: the firm does not do the service.
export type FigureState = "CONFIRMED" | "PRELIMINARY" | "CARRIED_FORWARD" | "NOT_RECORDED" | "NOT_APPLICABLE";
export type Figure = { state: FigureState; cents: number | null; periodEnd: string | null };
export const NOT_RECORDED: Figure = { state: "NOT_RECORDED", cents: null, periodEnd: null };

export const FIGURE_LABELS: Record<FigureState, string> = {
  CONFIRMED: "Confirmed",
  PRELIMINARY: "Preliminary",
  CARRIED_FORWARD: "Carried forward",
  NOT_RECORDED: "Not recorded",
  NOT_APPLICABLE: "Not applicable",
};

type Candidate = { periodEnd: string; cents: number | null; notApplicable: boolean; settled: boolean };

// `byPeriod` holds the current figure of each period the company has. `target` is the period being planned.
export function baselineFigure(byPeriod: Candidate[], target: string): Figure {
  const exact = byPeriod.find((row) => row.periodEnd === target);
  if (exact) {
    if (exact.notApplicable) return { state: "NOT_APPLICABLE", cents: null, periodEnd: exact.periodEnd };
    return { state: exact.settled ? "CONFIRMED" : "PRELIMINARY", cents: exact.cents, periodEnd: exact.periodEnd };
  }
  const earlier = byPeriod
    .filter((row) => row.periodEnd < target && row.settled)
    .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))[0];
  if (!earlier) return NOT_RECORDED;
  if (earlier.notApplicable) return { state: "NOT_APPLICABLE", cents: null, periodEnd: earlier.periodEnd };
  return { state: "CARRIED_FORWARD", cents: earlier.cents, periodEnd: earlier.periodEnd };
}

// ---- Totals ----

// A figure is null where the viewer may not see it: it is then left out of that total, not shown as "Not recorded".
export type BaselineRow = { clientId: string; sales: Figure | null; audit: Figure | null; tax: Figure | null };
// Sums in cents with how many companies each sum covers, so "no confirmed figure" is never shown as RM 0.00.
export type Bucket = {
  confirmed: number;
  preliminary: number;
  carriedForward: number;
  confirmedN: number;
  preliminaryN: number;
  carriedForwardN: number;
  notRecorded: number;
  notApplicable: number;
  companies: number;
};
export type Summary = {
  // Each company once, however many people or Managers it appears under.
  companies: number;
  sales: Bucket;
  audit: Bucket;
  tax: Bucket;
  // Audit plus tax where both are known, per state. A company with a missing part is counted in `incompleteCombined`.
  combined: { confirmed: number; preliminary: number; carriedForward: number; confirmedN: number; preliminaryN: number; carriedForwardN: number };
  incompleteCombined: number;
};

const emptyBucket = (): Bucket => ({ confirmed: 0, preliminary: 0, carriedForward: 0, confirmedN: 0, preliminaryN: 0, carriedForwardN: 0, notRecorded: 0, notApplicable: 0, companies: 0 });

function add(bucket: Bucket, figure: Figure | null) {
  if (!figure) return;
  bucket.companies += 1;
  if (figure.state === "NOT_RECORDED") bucket.notRecorded += 1;
  else if (figure.state === "NOT_APPLICABLE") bucket.notApplicable += 1;
  else if (figure.cents !== null) {
    const key = figure.state === "CONFIRMED" ? "confirmed" : figure.state === "PRELIMINARY" ? "preliminary" : "carriedForward";
    bucket[key] += figure.cents;
    bucket[`${key}N`] += 1;
  }
}

// The weakest state of the two parts: a combined fee is only as firm as its less firm part.
const weakest = (a: Figure, b: Figure): FigureState => {
  const order: FigureState[] = ["CARRIED_FORWARD", "PRELIMINARY", "CONFIRMED"];
  const states = [a.state, b.state].filter((state) => state !== "NOT_APPLICABLE");
  return states.sort((x, y) => order.indexOf(x) - order.indexOf(y))[0] ?? "CONFIRMED";
};

// Totals for a selection of companies. Rows are collapsed by company first, so the same company listed under a PIC,
// an assistant, a primary and a joint Manager is counted once. Two people's totals do not add up to the firm's.
export function summarise(rows: BaselineRow[]): Summary {
  const unique = [...new Map(rows.map((row) => [row.clientId, row])).values()];
  const summary: Summary = { companies: unique.length, sales: emptyBucket(), audit: emptyBucket(), tax: emptyBucket(), combined: { confirmed: 0, preliminary: 0, carriedForward: 0, confirmedN: 0, preliminaryN: 0, carriedForwardN: 0 }, incompleteCombined: 0 };
  for (const row of unique) {
    add(summary.sales, row.sales);
    add(summary.audit, row.audit);
    add(summary.tax, row.tax);
    if (!row.audit || !row.tax) continue;
    const missing = row.audit.state === "NOT_RECORDED" || row.tax.state === "NOT_RECORDED";
    const noService = row.audit.state === "NOT_APPLICABLE" && row.tax.state === "NOT_APPLICABLE";
    if (missing) summary.incompleteCombined += 1;
    if (!missing && !noService) {
      const cents = (row.audit.cents ?? 0) + (row.tax.cents ?? 0);
      const state = weakest(row.audit, row.tax);
      const key = state === "CONFIRMED" ? "confirmed" : state === "PRELIMINARY" ? "preliminary" : "carriedForward";
      summary.combined[key] += cents;
      summary.combined[`${key}N`] += 1;
    }
  }
  return summary;
}

// The combined fee of one company, or null when a part is not recorded (never a guess).
export function combinedFee(audit: Figure, tax: Figure): { cents: number; complete: boolean; knownCents: number } {
  const known = (audit.cents ?? 0) + (tax.cents ?? 0);
  const complete = audit.state !== "NOT_RECORDED" && tax.state !== "NOT_RECORDED" && !(audit.state === "NOT_APPLICABLE" && tax.state === "NOT_APPLICABLE");
  return { cents: complete ? known : 0, complete, knownCents: known };
}

// A figure as one line of text, for lists that are built on the client. Null where the viewer may not see it.
export const figureText = (figure: Figure | null): string | null =>
  figure === null ? null : figure.state === "NOT_RECORDED" ? "Not recorded" : figure.state === "NOT_APPLICABLE" ? "Not applicable" : `${formatRm(figure.cents)} · ${FIGURE_LABELS[figure.state]}`;
