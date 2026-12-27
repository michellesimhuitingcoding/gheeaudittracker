import { z } from "zod";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { JOINT_NOW } from "@/lib/clients/manager-of";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";
import { todayInMyt } from "@/lib/format";
import { canRecordSecretarialFor } from "@/lib/jobs/secretarial";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

const text = (message: string) => z.string({ error: message }).trim().min(3, { error: message }).max(300);
const schema = z.object({
  periodId: z.string().min(1, { error: "Choose the financial period." }),
  lodgedOn: z
    .string({ error: "Choose the date." })
    .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Choose the date." })
    .refine((value) => value <= todayInMyt(), { error: "The date cannot be in the future." }),
  ssmReference: text("Enter the SSM acknowledgement reference."),
  evidence: text("Say where the supporting evidence is kept."),
});

const iso = (date: Date) => date.toISOString().slice(0, 10);

// The same people who record the MBRS date: no new role and no approval step.
export async function canRecordLodgement(actor: Actor, clientId: string): Promise<boolean> {
  const client = await db.client.findUnique({
    where: { id: clientId },
    select: { entityType: true, services: true, managerId: true, seniorId: true, jointManagers: JOINT_NOW, assignedStaff: { select: { staffId: true } } },
  });
  if (!client || client.entityType !== "SDN_BHD") return false;
  return canRecordSecretarialFor(actor, { ...client, assignedStaffIds: client.assignedStaff.map((row) => row.staffId) });
}

// Records, corrects or withdraws one period's historical lodgement. Nothing else about the job is touched.
export async function saveLodgement(actor: Actor, clientId: string, input: Record<string, unknown>): Promise<Result> {
  if (!(await canRecordLodgement(actor, clientId))) return { ok: false, error: "You do not record lodgements for this company." };
  const correcting = input.mode === "correct" || input.mode === "withdraw";
  const reason = String(input.reason ?? "").trim();
  if (correcting && reason.length < 3) return { ok: false, fieldErrors: { reason: ["Give the reason for the change."] } };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { periodId, lodgedOn, ssmReference, evidence } = parsed.data;

  const period = await db.financialPeriod.findUnique({ where: { id: periodId }, select: { clientId: true, endsOn: true, auditJobs: { select: { mbrsSubmittedAt: true } } } });
  if (!period || period.clientId !== clientId) return { ok: false, error: "That financial period is not this company's." };
  if (lodgedOn < iso(period.endsOn)) return { ok: false, fieldErrors: { lodgedOn: ["The accounts cannot be lodged before the period ends."] } };
  if (period.auditJobs.some((job) => job.mbrsSubmittedAt)) return { ok: false, error: "The MBRS date for this period is already recorded on the audit job." };

  return db.$transaction(async (tx) => {
    const old = await tx.historicalLodgement.findUnique({ where: { periodId } });
    const live = old && !old.withdrawnAt ? old : null;
    if (correcting && !live) return { ok: false, error: "There is no record to change for this period." };
    if (!correcting && live) return { ok: false, error: "This period already has a lodgement record. Correct it instead." };

    const values = { lodgedOn: new Date(`${lodgedOn}T00:00:00Z`), ssmReference, evidence };
    const saved =
      input.mode === "withdraw"
        ? await tx.historicalLodgement.update({ where: { periodId }, data: { withdrawnAt: new Date() } })
        : await tx.historicalLodgement.upsert({
            where: { periodId },
            create: { clientId, periodId, ...values, recordedById: actor.id },
            // A correction keeps who first recorded it; recording again after a withdrawal starts afresh.
            update: correcting ? values : { ...values, recordedById: actor.id, recordedAt: new Date(), withdrawnAt: null },
          });
    const snapshot = (row: { lodgedOn: Date; ssmReference: string; evidence: string }) => `${iso(row.lodgedOn)} · ${row.ssmReference} · ${row.evidence}`;
    await recordAudit(tx, {
      action: input.mode === "withdraw" ? "LODGEMENT_WITHDRAWN" : correcting ? "LODGEMENT_CORRECTED" : "LODGEMENT_RECORDED",
      actorId: actor.id,
      entityType: "HistoricalLodgement",
      entityId: saved.id,
      changes: { periodEnd: iso(period.endsOn), before: old ? snapshot(old) : null, after: input.mode === "withdraw" ? null : snapshot(saved), reason: reason || null },
    });
    return { ok: true, message: input.mode === "withdraw" ? "Record withdrawn." : `Lodgement on ${formatDate(values.lodgedOn)} ${correcting ? "corrected" : "recorded"}.` };
  });
}

// What the company page shows: the records with their history, and the ended periods still without one.
export async function lodgementsFor(clientId: string) {
  const periods = await db.financialPeriod.findMany({
    where: { clientId, endsOn: { lt: new Date(`${todayInMyt()}T00:00:00Z`) } },
    orderBy: { endsOn: "desc" },
    select: { id: true, endsOn: true, auditJobs: { select: { mbrsSubmittedAt: true } }, historicalLodgement: { include: { recordedBy: { select: { name: true } } } } },
  });
  const ids = periods.flatMap((period) => (period.historicalLodgement ? [period.historicalLodgement.id] : []));
  const history = await db.auditLog.findMany({ where: { entityType: "HistoricalLodgement", entityId: { in: ids } }, orderBy: { at: "asc" }, select: { entityId: true, at: true, action: true, changes: true, actor: { select: { name: true } } } });
  return periods.map((period) => {
    const row = period.historicalLodgement;
    return {
      periodId: period.id,
      end: iso(period.endsOn),
      mbrs: period.auditJobs.map((job) => job.mbrsSubmittedAt).find(Boolean) ?? null,
      record: row && !row.withdrawnAt ? { lodgedOn: iso(row.lodgedOn), ssmReference: row.ssmReference, evidence: row.evidence, by: row.recordedBy.name, at: row.recordedAt } : null,
      history: history.filter((entry) => entry.entityId === row?.id).map((entry) => ({ at: entry.at, by: entry.actor?.name ?? "", action: entry.action, changes: entry.changes as { before?: string | null; after?: string | null; reason?: string | null } })),
    };
  });
}
