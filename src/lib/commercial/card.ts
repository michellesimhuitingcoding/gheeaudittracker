import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { canConfirmSales, canEnterSales, canReviseFees, canViewFees, canViewSales, type CommercialTeam } from "@/lib/commercial/permissions";
import { compareSales, currentFee, currentSales, toCents, type FeeService, type FeeSource, type FeeStatus, type SalesComparison, type SalesSource, type SalesStatus } from "@/lib/commercial/rules";

const iso = (date: Date) => date.toISOString().slice(0, 10);

export type SalesVersion = {
  revisionNo: number;
  periodStart: string;
  periodEnd: string;
  amountCents: number;
  status: SalesStatus;
  source: SalesSource;
  sourceNote: string | null;
  reason: string | null;
  by: string;
  at: string;
};
export type SalesPeriod = { periodEnd: string; current: SalesVersion; history: SalesVersion[] };

export type FeeVersion = {
  revisionNo: number;
  service: FeeService;
  periodEnd: string;
  amountCents: number | null;
  previousCents: number | null;
  notApplicable: boolean;
  status: FeeStatus;
  source: FeeSource;
  sourceNote: string | null;
  effectiveFrom: string;
  reason: string;
  by: string;
  role: string;
  at: string;
  mp: string | null;
};
// `inForce` is what counts today. `scheduled` is a later revision that has not started yet.
export type FeePeriod = { service: FeeService; periodEnd: string; latestRevisionNo: number; inForce: FeeVersion | null; scheduled: FeeVersion | null; history: FeeVersion[] };

export type CommercialCard = {
  canViewSales: boolean;
  canEnterSales: boolean;
  canConfirmSales: boolean;
  canViewFees: boolean;
  canReviseFees: boolean;
  sales: SalesPeriod[];
  comparison: SalesComparison | null;
  fees: FeePeriod[];
  lastBilled: { cents: number; on: string } | null;
};

type Client = { id: string } & CommercialTeam;

// What the Client Details card, and the Pre-Audit card on a job, show. Fees are only loaded for people who may see them,
// so a Senior or Junior never receives an agreed fee.
export async function loadCommercial(viewer: { id: string; role: Role }, client: Client): Promise<CommercialCard> {
  const seeSales = canViewSales(viewer, client);
  const seeFees = canViewFees(viewer, client);
  const today = todayInMyt();

  const salesRows = seeSales ? await db.clientSalesRevision.findMany({ where: { clientId: client.id }, orderBy: [{ periodEnd: "desc" }, { revisionNo: "desc" }], include: { recordedBy: { select: { name: true } } } }) : [];
  const versions: SalesVersion[] = salesRows.map((row) => ({
    revisionNo: row.revisionNo,
    periodStart: iso(row.periodStart),
    periodEnd: iso(row.periodEnd),
    amountCents: toCents(row.amount.toFixed(2)),
    status: row.status,
    source: row.source,
    sourceNote: row.sourceNote,
    reason: row.reason,
    by: row.recordedBy.name,
    at: row.recordedAt.toISOString(),
  }));
  const periods = [...new Set(versions.map((row) => row.periodEnd))].sort().reverse();
  const sales: SalesPeriod[] = periods.map((periodEnd) => {
    const history = versions.filter((row) => row.periodEnd === periodEnd);
    return { periodEnd, current: currentSales(history)!, history };
  });
  const comparison = sales.length > 0 ? compareSales(sales[0].current, sales[1]?.current ?? null) : null;

  const feeRows = seeFees ? await db.clientFeeRevision.findMany({ where: { clientId: client.id }, orderBy: [{ periodEnd: "desc" }, { revisionNo: "desc" }], include: { revisedBy: { select: { name: true } } } }) : [];
  const feeVersions: FeeVersion[] = feeRows.map((row) => ({
    revisionNo: row.revisionNo,
    service: row.service,
    periodEnd: iso(row.periodEnd),
    amountCents: row.amount === null ? null : toCents(row.amount.toFixed(2)),
    previousCents: row.previousAmount === null ? null : toCents(row.previousAmount.toFixed(2)),
    notApplicable: row.notApplicable,
    status: row.status,
    source: row.source,
    sourceNote: row.sourceNote,
    effectiveFrom: iso(row.effectiveFrom),
    reason: row.reason,
    by: row.revisedBy.name,
    role: row.revisedByRole,
    at: row.revisedAt.toISOString(),
    mp: row.mpApprovedBy ? `${row.mpApprovedBy}${row.mpApprovedOn ? `, ${iso(row.mpApprovedOn)}` : ""}` : null,
  }));
  const keys = [...new Set(feeVersions.map((row) => `${row.service}|${row.periodEnd}`))];
  const fees: FeePeriod[] = keys
    .map((key) => {
      const history = feeVersions.filter((row) => `${row.service}|${row.periodEnd}` === key);
      const latest = currentSales(history)!;
      return {
        service: latest.service,
        periodEnd: latest.periodEnd,
        latestRevisionNo: latest.revisionNo,
        inForce: currentFee(history, today),
        scheduled: latest.effectiveFrom > today ? latest : null,
        history,
      };
    })
    .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd) || a.service.localeCompare(b.service));

  // The last amount actually billed. A billing record only: it never changes the agreed fee.
  const billed = seeFees
    ? await db.timeBilling.findFirst({
        where: { billedAt: { not: null }, OR: [{ clientId: client.id }, { job: { clientId: client.id } }, { taxJob: { clientId: client.id } }] },
        orderBy: { billedAt: "desc" },
        select: { amount: true, billedAt: true },
      })
    : null;

  return {
    canViewSales: seeSales,
    canEnterSales: canEnterSales(viewer, client),
    canConfirmSales: canConfirmSales(viewer, client),
    canViewFees: seeFees,
    canReviseFees: canReviseFees(viewer, client),
    sales,
    comparison,
    fees,
    lastBilled: billed?.billedAt ? { cents: toCents(billed.amount.toFixed(2)), on: iso(billed.billedAt) } : null,
  };
}
