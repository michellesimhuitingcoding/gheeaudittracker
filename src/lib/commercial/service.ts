import { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { JOINT_NOW, withJoint } from "@/lib/clients/manager-of";
import { db } from "@/lib/db";
import { formatDateTime, todayInMyt } from "@/lib/format";
import type { FormState } from "@/lib/form-state";
import { ROLE_LABELS } from "@/lib/roles";
import { canConfirmSales, canEnterSales, canReviseFees, type CommercialTeam } from "@/lib/commercial/permissions";
import {
  FEE_SOURCES,
  FEE_STATUSES,
  FINALISING_SOURCES,
  SALES_SOURCES,
  SALES_STATUSES,
  fromCents,
  periodProblem,
  salesRank,
  toCents,
  type FeeService,
  type FeeSource,
  type FeeStatus,
  type SalesSource,
  type SalesStatus,
} from "@/lib/commercial/rules";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

const iso = (date: Date) => date.toISOString().slice(0, 10);
const day = (value: string) => new Date(`${value}T00:00:00Z`);
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(day(value).getTime());
const reasonOk = (value: string) => value.length >= 3 && value.length <= 200;
const refuse = (field: string, message: string): Result => ({ ok: false, fieldErrors: { [field]: [message] } });
const sameMoment = (who: string, at: Date): Result => ({
  ok: false,
  error: `${who} saved a newer version at ${formatDateTime(at)}. Refresh the page, check it, and apply your change again if it is still needed.`,
});
const clash = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code);
const clashResult: Result = { ok: false, error: "Someone saved a change to this at the same moment. Refresh the page, check it, and apply your change again if it is still needed." };

async function teamOf(tx: Prisma.TransactionClient, clientId: string): Promise<(CommercialTeam & { name: string; removedAt: Date | null }) | null> {
  const client = await tx.client.findUnique({
    where: { id: clientId },
    select: { name: true, removedAt: true, managerId: true, seniorId: true, jointManagers: JOINT_NOW, assignedStaff: { select: { staffId: true } } },
  });
  if (!client) return null;
  return { ...withJoint(client), name: client.name, removedAt: client.removedAt, assignedStaffIds: client.assignedStaff.map((row) => row.staffId) };
}

// ---- Annual sales ----

export type SalesInput = {
  periodStart: unknown;
  periodEnd: unknown;
  amount: unknown;
  status: unknown;
  source: unknown;
  sourceNote?: unknown;
  reason?: unknown;
  // The revision number the person was looking at (0 when the period has no figure yet).
  expectedRevisionNo: unknown;
};

const amountCents = (value: unknown, max: number): number | null => {
  const raw = text(value).replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const cents = toCents(raw);
  return cents >= 0 && cents <= max * 100 ? cents : null;
};

export async function recordSales(actor: Actor, clientId: string, input: SalesInput): Promise<Result> {
  const periodStart = text(input.periodStart);
  const periodEnd = text(input.periodEnd);
  const problem = periodProblem(periodStart, periodEnd);
  if (problem) return refuse("periodEnd", problem);
  const cents = amountCents(input.amount, 99_999_999_999);
  if (cents === null) return refuse("amount", "Enter the annual sales in RM, for example 2400000.00. Use 0 only if the sales really were nil.");
  const status = SALES_STATUSES.find((value) => value === input.status) as SalesStatus | undefined;
  if (!status) return refuse("status", "Choose the status.");
  const source = SALES_SOURCES.find((value) => value === input.source) as SalesSource | undefined;
  if (!source) return refuse("source", "Choose where the figure comes from.");
  const sourceNote = text(input.sourceNote).slice(0, 200);
  if (source === "OTHER" && sourceNote.length < 3) return refuse("sourceNote", "Say what the source is.");
  const reason = text(input.reason);
  const expected = Number(input.expectedRevisionNo);
  if (!Number.isInteger(expected) || expected < 0) return { ok: false, error: "Refresh the page and try again." };

  try {
    return await db.$transaction(
      async (tx) => {
        const team = await teamOf(tx, clientId);
        if (!team) return { ok: false, error: "Client not found." };
        if (!canEnterSales(actor, team)) return { ok: false, error: "You cannot record sales for this company." };
        const latest = await tx.clientSalesRevision.findFirst({ where: { clientId, periodEnd: day(periodEnd) }, orderBy: { revisionNo: "desc" }, include: { recordedBy: { select: { name: true } } } });
        if ((latest?.revisionNo ?? 0) !== expected) return sameMoment(latest?.recordedBy.name ?? "Someone", latest?.recordedAt ?? new Date());

        const settling = status !== "PRELIMINARY";
        if (settling && !canConfirmSales(actor, team)) return refuse("status", "Only the company's Manager, a Partner or Master Admin can confirm or finalise sales.");
        if (status === "FINALISED" && !FINALISING_SOURCES.includes(source)) return refuse("source", "Finalise only against the financial statements: audited or unaudited.");
        if (latest) {
          const wasSettled = latest.status !== "PRELIMINARY";
          if (wasSettled) {
            // A confirmed or finalised figure is not overwritten. An authorised person corrects it, with a reason.
            if (!canConfirmSales(actor, team)) return { ok: false, error: "This figure is already confirmed. Ask the company's Manager to correct it." };
            if (!reasonOk(reason)) return refuse("reason", "Give the reason for correcting a confirmed figure (3 to 200 characters).");
            if (salesRank(status) < salesRank(latest.status)) return refuse("status", "A confirmed figure cannot go back to a lower status. Correct the amount and keep its status.");
          }
          if (latest.amount.toFixed(2) === fromCents(cents) && latest.status === status && latest.source === source && iso(latest.periodStart) === periodStart && (latest.sourceNote ?? "") === sourceNote) {
            return { ok: true, message: "No changes to save." };
          }
        }
        const revisionNo = (latest?.revisionNo ?? 0) + 1;
        await tx.clientSalesRevision.create({
          data: { clientId, periodStart: day(periodStart), periodEnd: day(periodEnd), revisionNo, amount: fromCents(cents), status, source, sourceNote: sourceNote || null, reason: reason || null, recordedById: actor.id },
        });
        // The log holds no amounts, so people who read it but may not see the figures learn nothing from it.
        await recordAudit(tx, {
          action: "SALES_RECORDED",
          actorId: actor.id,
          entityType: "Client",
          entityId: clientId,
          changes: { company: team.name, periodEnd, status, source, revision: revisionNo, ...(latest ? { correction: true } : {}), ...(reason ? { reason } : {}) },
        });
        return { ok: true, message: revisionNo === 1 ? "Annual sales saved." : `Annual sales saved as version ${revisionNo}. The earlier figure is kept in the history.` };
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    if (clash(error)) return clashResult;
    throw error;
  }
}

// ---- Agreed annual fees ----

export type FeeInput = {
  service: unknown;
  periodEnd: unknown;
  // Blank with notApplicable ticked means the firm does not do this service for the period.
  amount?: unknown;
  notApplicable?: unknown;
  status: unknown;
  source: unknown;
  sourceNote?: unknown;
  effectiveFrom?: unknown;
  reason: unknown;
  mpApprovedBy?: unknown;
  mpApprovedOn?: unknown;
  mpApprovalNote?: unknown;
  expectedRevisionNo: unknown;
};

export async function reviseFee(actor: Actor, clientId: string, input: FeeInput): Promise<Result> {
  const service = (["AUDIT", "TAX"] as const).find((value) => value === input.service) as FeeService | undefined;
  if (!service) return refuse("service", "Choose Audit or Tax.");
  const periodEnd = text(input.periodEnd);
  if (!validDate(periodEnd)) return refuse("periodEnd", "Enter the financial year end this fee is for.");
  const notApplicable = input.notApplicable === true || input.notApplicable === "on" || input.notApplicable === "true";
  const cents = notApplicable ? null : amountCents(input.amount, 999_999_999);
  if (!notApplicable && cents === null) return refuse("amount", "Enter the agreed fee in RM, or tick Not applicable.");
  const status = FEE_STATUSES.find((value) => value === input.status) as FeeStatus | undefined;
  if (!status) return refuse("status", "Choose the status.");
  const source = FEE_SOURCES.find((value) => value === input.source) as FeeSource | undefined;
  if (!source) return refuse("source", "Choose where the fee comes from.");
  const sourceNote = text(input.sourceNote).slice(0, 200);
  if (source === "OTHER" && sourceNote.length < 3) return refuse("sourceNote", "Say what the source is.");
  const reason = text(input.reason);
  if (!reasonOk(reason)) return refuse("reason", "Give the reason for this fee or revision (3 to 200 characters).");
  const today = todayInMyt();
  const effectiveFrom = text(input.effectiveFrom) || today;
  const earliest = new Date(day(today).getTime() - 731 * 86_400_000).toISOString().slice(0, 10);
  const latestDay = new Date(day(today).getTime() + 366 * 86_400_000).toISOString().slice(0, 10);
  if (!validDate(effectiveFrom) || effectiveFrom < earliest || effectiveFrom > latestDay) return refuse("effectiveFrom", "Enter a valid effective date (up to two years back or one year ahead).");
  const mpName = text(input.mpApprovedBy).slice(0, 100);
  const mpOn = text(input.mpApprovedOn);
  if (mpName && !validDate(mpOn)) return refuse("mpApprovedOn", "Enter the date the Managing Partner approved it.");
  const expected = Number(input.expectedRevisionNo);
  if (!Number.isInteger(expected) || expected < 0) return { ok: false, error: "Refresh the page and try again." };

  try {
    return await db.$transaction(
      async (tx) => {
        const team = await teamOf(tx, clientId);
        if (!team) return { ok: false, error: "Client not found." };
        if (!canReviseFees(actor, team)) return { ok: false, error: "Only the company's Manager, a Partner or Master Admin can record the agreed fee." };
        const history = await tx.clientFeeRevision.findMany({ where: { clientId, service, periodEnd: day(periodEnd) }, orderBy: { revisionNo: "desc" }, include: { revisedBy: { select: { name: true } } } });
        const latest = history[0];
        if ((latest?.revisionNo ?? 0) !== expected) return sameMoment(latest?.revisedBy.name ?? "Someone", latest?.revisedAt ?? new Date());
        const inForce = history.find((row) => iso(row.effectiveFrom) <= today) ?? null;
        if (latest && latest.amount?.toFixed(2) === (cents === null ? undefined : fromCents(cents)) && latest.notApplicable === notApplicable && latest.status === status && latest.source === source && iso(latest.effectiveFrom) === effectiveFrom) {
          return { ok: true, message: "No changes to save." };
        }
        const revisionNo = (latest?.revisionNo ?? 0) + 1;
        await tx.clientFeeRevision.create({
          data: {
            clientId,
            service,
            periodEnd: day(periodEnd),
            revisionNo,
            amount: cents === null ? null : fromCents(cents),
            notApplicable,
            status,
            source,
            sourceNote: sourceNote || null,
            effectiveFrom: day(effectiveFrom),
            reason,
            previousAmount: inForce?.amount ?? null,
            revisedById: actor.id,
            revisedByRole: ROLE_LABELS[actor.role],
            mpApprovedBy: mpName || null,
            mpApprovedOn: mpName ? day(mpOn) : null,
            mpApprovalNote: mpName ? text(input.mpApprovalNote).slice(0, 200) || null : null,
          },
        });
        await recordAudit(tx, {
          action: "FEE_REVISED",
          actorId: actor.id,
          entityType: "Client",
          entityId: clientId,
          changes: { company: team.name, service, periodEnd, status, source, revision: revisionNo, effectiveFrom, reason },
        });
        return { ok: true, message: revisionNo === 1 ? "Agreed fee saved." : `Agreed fee revised (version ${revisionNo}). The earlier amount is kept in the history.` };
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    if (clash(error)) return clashResult;
    throw error;
  }
}
