import { db } from "@/lib/db";
import { fyeDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { canViewFees, canViewSales, type CommercialTeam } from "@/lib/commercial/permissions";
import { NOT_RECORDED, baselineFigure, currentFee, currentSales, toCents, type BaselineRow, type Figure } from "@/lib/commercial/rules";
import type { Role } from "@/generated/prisma/enums";

const iso = (date: Date) => date.toISOString().slice(0, 10);

// `periodEnd` names the exact period when it is not the one the company's current year end gives for `year`.
export type PlanningClient = { id: string; fyeDay: number; fyeMonth: number; team: CommercialTeam; periodEnd?: string };

// The commercial baseline of each company for the financial period ending in `year`: one row per company, however many
// people it appears under. Figures the viewer may not see come back as null (never as "Not recorded" or zero).
// Sales, the Audit fee and the Tax fee each get their own state: Confirmed, Preliminary, Carried forward or Not recorded.
export async function baselineRows(viewer: { id: string; role: Role }, clients: PlanningClient[], year: number, asOf = todayInMyt()): Promise<BaselineRow[]> {
  const seeSales = new Set(clients.filter((client) => canViewSales(viewer, client.team)).map((client) => client.id));
  const seeFees = new Set(clients.filter((client) => canViewFees(viewer, client.team)).map((client) => client.id));
  const [sales, fees] = await Promise.all([
    seeSales.size === 0 ? [] : db.clientSalesRevision.findMany({ where: { clientId: { in: [...seeSales] } }, orderBy: { revisionNo: "desc" } }),
    seeFees.size === 0 ? [] : db.clientFeeRevision.findMany({ where: { clientId: { in: [...seeFees] } }, orderBy: { revisionNo: "desc" } }),
  ]);

  const salesBy = new Map<string, Map<string, (typeof sales)[number][]>>();
  for (const row of sales) {
    const periods = salesBy.get(row.clientId) ?? new Map();
    const key = iso(row.periodEnd);
    periods.set(key, [...(periods.get(key) ?? []), row]);
    salesBy.set(row.clientId, periods);
  }
  const feesBy = new Map<string, Map<string, (typeof fees)[number][]>>();
  for (const row of fees) {
    const key = `${row.service}|${iso(row.periodEnd)}`;
    const periods = feesBy.get(row.clientId) ?? new Map();
    periods.set(key, [...(periods.get(key) ?? []), row]);
    feesBy.set(row.clientId, periods);
  }

  const seen = new Set<string>();
  const rows: BaselineRow[] = [];
  for (const client of clients) {
    if (seen.has(client.id)) continue;
    seen.add(client.id);
    const target = client.periodEnd ?? iso(fyeDate(client.fyeDay, client.fyeMonth, year));

    let salesFigure: Figure | null = null;
    if (seeSales.has(client.id)) {
      const current = [...(salesBy.get(client.id)?.values() ?? [])].map((revisions) => currentSales(revisions)!);
      salesFigure = baselineFigure(
        current.map((row) => ({ periodEnd: iso(row.periodEnd), cents: toCents(row.amount.toFixed(2)), notApplicable: false, settled: row.status !== "PRELIMINARY" })),
        target,
      );
    }
    const feeFigure = (service: "AUDIT" | "TAX"): Figure | null => {
      if (!seeFees.has(client.id)) return null;
      const periods = [...(feesBy.get(client.id)?.entries() ?? [])].filter(([key]) => key.startsWith(`${service}|`));
      const current = periods
        .map(([, revisions]) => currentFee(revisions.map((row) => ({ ...row, effectiveFrom: iso(row.effectiveFrom) })), asOf))
        .filter((row): row is NonNullable<typeof row> => row !== null);
      if (current.length === 0) return NOT_RECORDED;
      return baselineFigure(
        current.map((row) => ({ periodEnd: iso(row.periodEnd), cents: row.amount === null ? null : toCents(row.amount.toFixed(2)), notApplicable: row.notApplicable, settled: row.status === "CONFIRMED" })),
        target,
      );
    };
    rows.push({ clientId: client.id, sales: salesFigure, audit: feeFigure("AUDIT"), tax: feeFigure("TAX") });
  }
  return rows;
}
