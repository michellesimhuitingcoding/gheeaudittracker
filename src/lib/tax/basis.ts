import { calculateDueDate, cp204DeadlineFromStart, endOfMonthOf, revisionWindows } from "@/lib/tax/forms";

// The basis period and year of assessment (YA) of a company tax job.
//  - The YA is the calendar year in which the basis period (the company's accounting period) ends.
//  - A normal period (12 months) follows the existing rules exactly, so the usual annual workflow is unchanged.
//  - A short or long period, or one whose start is not known, is an exceptional case: dates are worked out from
//    the real start of the period where it is known, and the job is flagged for an authorised person to confirm.
// Nothing here decides a statutory outcome by itself. It only stops the system assuming "12 months ending on the year end".

export type BasisPeriod = {
  start: string | null;
  end: string;
  months: number | null;
  kind: "normal" | "short" | "long" | "unknown";
  ya: number;
  // True for a short or long period: the dates depend on a rule an authorised person should confirm. An unknown start is only noted, not flagged, so ordinary clients are not.
  exceptional: boolean;
  reasons: string[];
};

export function basisOf(end: string, start: string | null, months: number | null, kind: BasisPeriod["kind"]): BasisPeriod {
  const reasons: string[] = [];
  if (kind === "short") reasons.push(`The basis period is short (${months} months: ${start} to ${end}).`);
  if (kind === "long") reasons.push(`The basis period is long (${months} months: ${start} to ${end}).`);
  if (kind === "unknown") reasons.push("The start of the basis period is not recorded, so a 12-month period is assumed.");
  return { start, end, months, kind, ya: Number(end.slice(0, 4)), exceptional: kind === "short" || kind === "long", reasons };
}

// CP204 is due 31 days before the first day of the basis period (LHDN's published examples). A normal period uses the same single calculation as calculateDueDate.
export function cp204DueFor(basis: BasisPeriod): string | null {
  if (basis.kind === "short" || basis.kind === "long") return basis.start ? cp204DeadlineFromStart(basis.start) : null;
  return calculateDueDate("CP204", basis.end);
}

// The revision months (6th, 9th, 11th) are counted from the real start of the basis period. A month the period does not reach is left out.
export function revisionWindowsFor(basis: BasisPeriod) {
  if ((basis.kind === "short" || basis.kind === "long") && basis.start) {
    const [y, m] = basis.start.split("-").map(Number);
    const virtualStartEnd = endOfMonthOf(`${y + Math.floor((m - 1 + 11) / 12)}-${String(((m - 1 + 11) % 12) + 1).padStart(2, "0")}-01`);
    return revisionWindows(virtualStartEnd).filter((window) => basis.months === null || window.month <= basis.months);
  }
  return revisionWindows(basis.end);
}

export const YA_LABEL = (basis: Pick<BasisPeriod, "ya">) => `YA ${basis.ya}`;
