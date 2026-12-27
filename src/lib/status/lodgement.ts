import { db } from "@/lib/db";
import { ssmDue, type SsmRules } from "@/lib/ssm/dates";

const iso = (date: Date) => date.toISOString().slice(0, 10);

// The date the audited accounts of each period must be lodged with SSM, after any recorded extension.
export async function lodgementDates(rules: SsmRules) {
  const rows = await db.ssmExtension.findMany({ where: { kind: "FINANCIAL_STATEMENTS" }, select: { clientId: true, forDate: true, newDue: true } });
  const extended = new Map(rows.map((row) => [`${row.clientId}|${iso(row.forDate)}`, iso(row.newDue)]));
  return (clientId: string, periodEnd: string) => extended.get(`${clientId}|${periodEnd}`) ?? ssmDue("FINANCIAL_STATEMENTS", periodEnd, rules);
}
