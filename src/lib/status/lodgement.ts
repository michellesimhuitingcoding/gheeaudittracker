import { db } from "@/lib/db";
import { ssmDue, type SsmRules } from "@/lib/ssm/dates";

const iso = (date: Date) => date.toISOString().slice(0, 10);

// The date the audited accounts of each period must be lodged with SSM, after any recorded extension.
export async function lodgementDates(rules: SsmRules) {
  const rows = await db.ssmExtension.findMany({ where: { kind: "FINANCIAL_STATEMENTS" }, select: { clientId: true, forDate: true, newDue: true } });
  const extended = new Map(rows.map((row) => [`${row.clientId}|${iso(row.forDate)}`, iso(row.newDue)]));
  return (clientId: string, periodEnd: string) => extended.get(`${clientId}|${periodEnd}`) ?? ssmDue("FINANCIAL_STATEMENTS", periodEnd, rules);
}

// The audit is signed or later: the accounts may well have gone to SSM without the date being recorded here.
const SIGNED = ["FINALISATION", "PRINTING", "BILL", "DESPATCH"];

// "overdue": past the date and the accounts are not yet finished. "verify": past the date with no lodgement recorded for
// accounts that may have been lodged (signed, or an older year). Neither is ever hidden.
export function lodgementStatus(job: { due: string | null; stage: string | null; backlog: boolean; recorded: boolean }, today: string): "overdue" | "verify" | null {
  if (job.recorded || !job.due || job.due >= today) return null;
  return job.backlog || (job.stage !== null && SIGNED.includes(job.stage)) ? "verify" : "overdue";
}

// "clientId|period end" for every period with a historical lodgement on record.
export async function historicallyLodged(): Promise<Set<string>> {
  const rows = await db.historicalLodgement.findMany({ where: { withdrawnAt: null }, select: { clientId: true, period: { select: { endsOn: true } } } });
  return new Set(rows.map((row) => `${row.clientId}|${iso(row.period.endsOn)}`));
}
