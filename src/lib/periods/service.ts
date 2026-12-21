import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { PeriodBasis, Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { JOINT_NOW, isManagerOf, withJoint } from "@/lib/clients/manager-of";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { isManagerRole } from "@/lib/roles";
import { periodEndFor } from "@/lib/tax/forms";

type Tx = Prisma.TransactionClient;
type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
// Returns that follow the calendar year, not the company's financial year, are not tied to a period.
export const CALENDAR_YEAR_FORMS = ["FORM_BE", "FORM_M", "FORM_E", "FORM_EA", "CP58"] as const;

// Finds the period for a date, or makes it. Safe to call twice at once: the unique key decides, and an
// existing period keeps the basis it already has (a trusted basis is never replaced by a weaker one).
export async function ensurePeriod(tx: Tx, clientId: string, endsOn: string, basis: PeriodBasis): Promise<string> {
  const id = `fp_${randomUUID()}`;
  // One statement: whoever arrives second does nothing, so two requests at once cannot clash.
  await tx.$executeRaw`INSERT INTO "FinancialPeriod" ("id", "clientId", "endsOn", "basis") VALUES (${id}, ${clientId}, ${endsOn}::date, ${basis}::"PeriodBasis") ON CONFLICT ("clientId", "endsOn") DO NOTHING`;
  const row = await tx.financialPeriod.findUniqueOrThrow({ where: { clientId_endsOn: { clientId, endsOn: asDate(endsOn) } }, select: { id: true } });
  return row.id;
}

// Before a company's year end changes: every job not yet linked is pinned to the date the OLD year end gives, so
// the change only affects periods from now on. Jobs already linked are left alone.
export async function pinPeriods(tx: Tx, clientId: string, actorId: string): Promise<number> {
  const client = await tx.client.findUnique({ where: { id: clientId }, select: { fyeDay: true, fyeMonth: true } });
  if (!client) return 0;
  let pinned = 0;
  const audits = await tx.auditJob.findMany({ where: { clientId, periodId: null }, select: { id: true, year: true } });
  for (const job of audits) {
    const periodId = await ensurePeriod(tx, clientId, periodEndFor("FORM_C", job.year, client), "DERIVED");
    await tx.auditJob.update({ where: { id: job.id }, data: { periodId } });
    pinned += 1;
  }
  const taxes = await tx.taxJob.findMany({ where: { clientId, periodId: null, form: { notIn: [...CALENDAR_YEAR_FORMS] } }, select: { id: true, periodEnd: true } });
  for (const job of taxes) {
    const periodId = await ensurePeriod(tx, clientId, job.periodEnd.toISOString().slice(0, 10), "RECORDED");
    await tx.taxJob.update({ where: { id: job.id }, data: { periodId } });
    pinned += 1;
  }
  if (pinned > 0) {
    await recordAudit(tx, { action: "PERIODS_PINNED", actorId, entityType: "Client", entityId: clientId, changes: { jobsPinned: pinned }, detail: "Year end changing: existing jobs keep their old period dates" });
  }
  return pinned;
}

export type PeriodRow = {
  id: string;
  endsOn: string;
  basis: PeriodBasis;
  audit: { id: string; stage: string | null } | null;
  tax: { id: string; form: string }[];
  confirmedBy: string | null;
};

// The company's periods, newest first, with the jobs that belong to each.
export async function periodsOf(clientId: string): Promise<PeriodRow[]> {
  const rows = await db.financialPeriod.findMany({
    where: { clientId },
    orderBy: { endsOn: "desc" },
    select: {
      id: true,
      endsOn: true,
      basis: true,
      confirmedBy: { select: { name: true } },
      auditJobs: { select: { id: true, stage: true } },
      taxJobs: { select: { id: true, form: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    endsOn: row.endsOn.toISOString().slice(0, 10),
    basis: row.basis,
    audit: row.auditJobs[0] ?? null,
    tax: row.taxJobs,
    confirmedBy: row.confirmedBy?.name ?? null,
  }));
}

export async function canConfirmPeriod(actor: Actor, clientId: string): Promise<boolean> {
  if (actor.role === "MASTER_ADMIN" || actor.role === "PARTNER") return true;
  if (!isManagerRole(actor.role)) return false;
  const client = await db.client.findUnique({ where: { id: clientId }, select: { managerId: true, jointManagers: JOINT_NOW } });
  return !!client && isManagerOf(actor.id, withJoint(client));
}

// A Manager (or Partner, or Master Admin) confirms a period date that was only worked out. This changes no date;
// it records that a person checked it.
export async function confirmPeriod(actor: Actor, periodId: string): Promise<Result> {
  return db.$transaction(async (tx) => {
    const period = await tx.financialPeriod.findUnique({ where: { id: periodId }, select: { clientId: true, basis: true, endsOn: true } });
    if (!period) return { ok: false, error: "Period not found." };
    if (!(await canConfirmPeriod(actor, period.clientId))) return { ok: false, error: "Only the company's Manager, a Partner or Master Admin can confirm a period." };
    if (period.basis !== "DERIVED") return { ok: true, message: "Already confirmed." };
    const changed = await tx.financialPeriod.updateMany({ where: { id: periodId, basis: "DERIVED" }, data: { basis: "CONFIRMED", confirmedById: actor.id, confirmedAt: new Date() } });
    if (changed.count === 1) {
      await recordAudit(tx, { action: "PERIOD_CONFIRMED", actorId: actor.id, entityType: "FinancialPeriod", entityId: periodId, changes: { endsOn: period.endsOn.toISOString().slice(0, 10) } });
    }
    return { ok: true, message: "Period date confirmed." };
  });
}
