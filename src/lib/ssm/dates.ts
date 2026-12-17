import { isoDate } from "@/lib/deadlines";
import { addDays } from "@/lib/tax/forms";

export type SsmRules = { ssmAnnualReturnDays: number; ssmCircularMonths: number; ssmLodgeDays: number };
export const DEFAULT_SSM_RULES: SsmRules = { ssmAnnualReturnDays: 30, ssmCircularMonths: 6, ssmLodgeDays: 30 };
export type SsmKindName = "ANNUAL_RETURN" | "FINANCIAL_STATEMENTS";
export const SSM_KIND_LABELS: Record<SsmKindName, string> = {
  ANNUAL_RETURN: "Annual return",
  FINANCIAL_STATEMENTS: "Financial statements",
};

// The last day of the month that many months after the year end: accounts must be audited and sent to members.
export const circulationDate = (yearEnd: string, months: number) =>
  new Date(Date.UTC(Number(yearEnd.slice(0, 4)), Number(yearEnd.slice(5, 7)) + months, 0)).toISOString().slice(0, 10);

export const anniversaryIn = (incorporated: Date, year: number) =>
  new Date(Date.UTC(year, incorporated.getUTCMonth(), incorporated.getUTCDate())).toISOString().slice(0, 10);

// The date a filing falls due under the rules, before any extension. `forDate` is the year end, or the anniversary.
export const ssmDue = (kind: SsmKindName, forDate: string, rules: SsmRules) =>
  kind === "ANNUAL_RETURN"
    ? addDays(forDate, rules.ssmAnnualReturnDays)
    : addDays(circulationDate(forDate, rules.ssmCircularMonths), rules.ssmLodgeDays);

export type SsmFiling = { kind: SsmKindName; forDate: string; due: string };

// The filings a company can have an extension entered for: the last two and the next of each.
export function ssmFilings(
  client: { fyeDay: number; fyeMonth: number; incorporationDate: Date | null },
  today: string,
  rules: SsmRules,
): SsmFiling[] {
  const thisYear = Number(today.slice(0, 4));
  const pick = (kind: SsmKindName, dates: string[]) => {
    const passed = dates.filter((date) => date <= today).slice(-2);
    const next = dates.find((date) => date > today);
    return [...passed, ...(next ? [next] : [])].map((forDate) => ({ kind, forDate, due: ssmDue(kind, forDate, rules) }));
  };
  const years = [thisYear - 2, thisYear - 1, thisYear, thisYear + 1];
  // The last day of February stands in for 29 February in other years.
  const yearEnds = years.map((year) => {
    const last = new Date(Date.UTC(year, client.fyeMonth, 0)).getUTCDate();
    return isoDate(new Date(Date.UTC(year, client.fyeMonth - 1, Math.min(client.fyeDay, last))));
  });
  const born = client.incorporationDate;
  const anniversaries = born ? years.filter((year) => year > born.getUTCFullYear()).map((year) => anniversaryIn(born, year)) : [];
  return [...pick("FINANCIAL_STATEMENTS", yearEnds), ...pick("ANNUAL_RETURN", anniversaries)];
}
