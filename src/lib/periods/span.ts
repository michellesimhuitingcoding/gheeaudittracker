import { monthsBetween } from "@/lib/periods/dates";

// What we know about the length of each financial period of one company. Nothing here guesses: a start date is
// only given when it was recorded, is the day after the period before it, or (for the first period) is the
// incorporation date, and a gap that is too big to be one period is left as "not known".
export type SpanInput = { id: string; endsOn: string; startsOn: string | null };
export type Span = {
  id: string;
  endsOn: string;
  startsOn: string | null;
  // "recorded": someone entered it; "previous": the day after the period before it; "incorporated": the company's first period.
  startFrom: "recorded" | "previous" | "incorporated" | "unknown";
  months: number | null;
  kind: "normal" | "short" | "long" | "unknown";
};

// A period longer than this cannot be a single accounting period (the Companies Act allows up to 18 months).
export const LONGEST_PERIOD_MONTHS = 18;

const dayAfter = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
export const lengthInMonths = (start: string, end: string): number => {
  // Inclusive of both days: 1 Jan to 31 Dec is 12 months.
  const next = dayAfter(end);
  const [sy, sm, sd] = start.split("-").map(Number);
  const [ny, nm, nd] = next.split("-").map(Number);
  const whole = (ny - sy) * 12 + (nm - sm);
  return nd < sd ? whole - 1 : whole;
};

export function spansOf(periods: SpanInput[], incorporated: string | null): Span[] {
  const sorted = [...periods].sort((a, b) => a.endsOn.localeCompare(b.endsOn));
  return sorted.map((period, index) => {
    let startsOn: string | null = period.startsOn;
    let startFrom: Span["startFrom"] = period.startsOn ? "recorded" : "unknown";
    if (!startsOn) {
      const previous = sorted[index - 1];
      if (previous) {
        const gap = monthsBetween(previous.endsOn, period.endsOn);
        if (gap !== null && gap >= 1 && gap <= LONGEST_PERIOD_MONTHS) {
          startsOn = dayAfter(previous.endsOn);
          startFrom = "previous";
        }
      } else if (incorporated && incorporated < period.endsOn) {
        const length = lengthInMonths(incorporated, period.endsOn);
        if (length >= 1 && length <= LONGEST_PERIOD_MONTHS) {
          startsOn = incorporated;
          startFrom = "incorporated";
        }
      }
    }
    const months = startsOn ? lengthInMonths(startsOn, period.endsOn) : null;
    const kind: Span["kind"] = months === null ? "unknown" : months < 12 ? "short" : months > 12 ? "long" : "normal";
    return { id: period.id, endsOn: period.endsOn, startsOn, startFrom, months, kind };
  });
}
