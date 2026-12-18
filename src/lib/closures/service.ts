import { z } from "zod";
import { confirmOutstandingError, notifyOutstandingBill, outstandingBill } from "@/lib/clients/outstanding";
import { Prisma } from "@/generated/prisma/client";
import type { ClosureStage, ClosureType, Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { canManageClosures, canMoveClosureTo, canWithdrawClosure, isSecretarial } from "@/lib/closures/permissions";
import { closureDetailsSchema, closureMoveSchema, createClosureSchema } from "@/lib/closures/schema";
import { CLOSURE_TYPE_LABELS, closureStageLabel, nextClosureStage } from "@/lib/closures/stages";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

const serializable = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };
const asDate = (value: string) => new Date(`${value}T00:00:00Z`);
const isoDate = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

function invalid(error: z.ZodError): Result {
  return { ok: false, fieldErrors: z.flattenError(error).fieldErrors };
}

const NOT_ALLOWED = "Only Secretarial, Managers, Audit Administrative and Admin can change strike off and winding up cases.";

// Opens a case for a client. One case per client.
export async function createClosureCase(actor: Actor, input: unknown, options: { confirmOutstanding?: boolean } = {}): Promise<Result> {
  const parsed = createClosureSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  if (!canManageClosures(actor.role)) return { ok: false, error: NOT_ALLOWED };
  const { clientId, type, applicationDate, cessationDate, notes } = parsed.data;

  try {
    return await db.$transaction(async (tx) => {
      const client = await tx.client.findUnique({ where: { id: clientId }, select: { name: true, managerId: true, paymentStatus: true, closureCase: { select: { id: true, withdrawnAt: true } } } });
      if (!client) return { ok: false, error: "Client not found." };
      const old = client.closureCase;
      if (old && !old.withdrawnAt) return { ok: false, error: "This client already has a strike off or winding up case." };
      const owed = await outstandingBill(tx, clientId, client.paymentStatus);
      if (owed && !options.confirmOutstanding) return { ok: false, fieldErrors: confirmOutstandingError(owed) };

      // A withdrawn case is opened afresh on the same record, so its history stays with it.
      const data = {
        type,
        stage: "RESOLUTION_CESSATION" as const,
        applicationDate: asDate(applicationDate),
        cessationDate: cessationDate ? asDate(cessationDate) : null,
        notes,
        initiatedById: actor.id,
        updatedById: actor.id,
        updates: {
          create: { byId: actor.id, toStage: "RESOLUTION_CESSATION" as const, summary: `${CLOSURE_TYPE_LABELS[type]} case opened.` },
        },
      };
      const made = old
        ? await tx.closureCase.update({
            where: { id: old.id },
            data: { ...data, withdrawnAt: null, ssmReference: null, lhdnClearanceRef: null, gazetteDate: null, liquidatorName: null },
          })
        : await tx.closureCase.create({ data: { ...data, clientId } });
      await recordAudit(tx, {
        action: "CLOSURE_OPENED",
        actorId: actor.id,
        entityType: "ClosureCase",
        entityId: made.id,
        changes: { client: client.name, type, applicationDate, cessationDate },
      });
      if (owed) await notifyOutstandingBill(tx, actor.id, { id: clientId, ...client }, CLOSURE_TYPE_LABELS[type], owed);
      return { ok: true, message: `${CLOSURE_TYPE_LABELS[type]} case opened for ${client.name}.` };
    }, serializable);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { ok: false, error: "This client already has a strike off or winding up case." };
    }
    throw error;
  }
}

// Changes the case's details (dates, references, liquidator, notes). The stage moves separately.
export async function updateClosureDetails(actor: Actor, caseId: string, input: unknown): Promise<Result> {
  const parsed = closureDetailsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  if (!canManageClosures(actor.role)) return { ok: false, error: NOT_ALLOWED };
  const next = parsed.data;

  return db.$transaction(async (tx) => {
    const current = await tx.closureCase.findUnique({ where: { id: caseId } });
    if (!current || current.withdrawnAt) return { ok: false, error: "Case not found." };

    // The liquidator belongs to winding up only.
    const liquidatorName = current.type === "WINDING_UP" ? next.liquidatorName : null;
    const values = {
      applicationDate: next.applicationDate,
      cessationDate: next.cessationDate,
      ssmReference: next.ssmReference,
      // The LHDN clearance is not Secretarial's part, so theirs leaves it as it is.
      lhdnClearanceRef: isSecretarial(actor.role) ? current.lhdnClearanceRef : next.lhdnClearanceRef,
      gazetteDate: next.gazetteDate,
      liquidatorName,
      notes: next.notes,
    };
    const before: Record<keyof typeof values, string | null> = {
      applicationDate: isoDate(current.applicationDate),
      cessationDate: isoDate(current.cessationDate),
      ssmReference: current.ssmReference,
      lhdnClearanceRef: current.lhdnClearanceRef,
      gazetteDate: isoDate(current.gazetteDate),
      liquidatorName: current.liquidatorName,
      notes: current.notes,
    };
    const changed = (Object.keys(values) as (keyof typeof values)[]).filter((key) => values[key] !== before[key]);
    if (changed.length === 0) return { ok: true, message: "Nothing changed." };

    await tx.closureCase.update({
      where: { id: caseId },
      data: {
        applicationDate: asDate(values.applicationDate),
        cessationDate: values.cessationDate ? asDate(values.cessationDate) : null,
        ssmReference: values.ssmReference,
        lhdnClearanceRef: values.lhdnClearanceRef,
        gazetteDate: values.gazetteDate ? asDate(values.gazetteDate) : null,
        liquidatorName: values.liquidatorName,
        notes: values.notes,
        updatedById: actor.id,
      },
    });
    await tx.closureUpdate.create({
      data: { caseId, byId: actor.id, toStage: current.stage, summary: `Changed: ${changed.map((key) => FIELD_LABELS[key]).join(", ")}.` },
    });
    await recordAudit(tx, {
      action: "CLOSURE_UPDATED",
      actorId: actor.id,
      entityType: "ClosureCase",
      entityId: caseId,
      changes: Object.fromEntries(changed.map((key) => [key, { from: before[key], to: values[key] }])),
    });
    return { ok: true, message: "Saved." };
  }, serializable);
}

const FIELD_LABELS = {
  applicationDate: "application date",
  cessationDate: "cessation date",
  ssmReference: "SSM reference",
  lhdnClearanceRef: "LHDN clearance reference",
  gazetteDate: "gazette date",
  liquidatorName: "liquidator",
  notes: "notes",
} as const;

// Moves the case one stage forward. `fromStage` guards against two people moving it at once.
export async function moveClosureStage(actor: Actor, caseId: string, input: unknown): Promise<Result> {
  const parsed = closureMoveSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  if (!canManageClosures(actor.role)) return { ok: false, error: NOT_ALLOWED };
  const { fromStage, note } = parsed.data;

  return db.$transaction(async (tx) => {
    const current = await tx.closureCase.findUnique({ where: { id: caseId } });
    if (!current || current.withdrawnAt) return { ok: false, error: "Case not found." };
    if (current.stage !== fromStage) {
      return { ok: false, error: "Someone else has moved this case. Refresh to see the latest stage." };
    }
    const to = nextClosureStage(current.stage);
    if (!to) return { ok: false, error: "This case is already finished." };
    if (!canMoveClosureTo(actor.role, to)) return { ok: false, error: "That stage is not Secretarial's part." };

    await tx.closureCase.update({ where: { id: caseId }, data: { stage: to, updatedById: actor.id } });
    await tx.closureUpdate.create({
      data: {
        caseId,
        byId: actor.id,
        fromStage: current.stage,
        toStage: to,
        summary: note ? `Moved to ${closureStageLabel(current.type, to)}. ${note}` : `Moved to ${closureStageLabel(current.type, to)}.`,
      },
    });
    await recordAudit(tx, {
      action: "CLOSURE_STAGE_CHANGED",
      actorId: actor.id,
      entityType: "ClosureCase",
      entityId: caseId,
      changes: { from: current.stage, to, note },
    });
    return { ok: true, message: `Moved to ${closureStageLabel(current.type, to)}.` };
  }, serializable);
}

// Takes a client out of strike off or winding up before the company is gone.
export async function withdrawClosure(actor: Actor, caseId: string, reason: unknown): Promise<Result> {
  if (!canWithdrawClosure(actor.role)) return { ok: false, error: "Only Managers, Audit Administrative and Admin can withdraw a case." };
  const why = typeof reason === "string" ? reason.trim().slice(0, 500) : "";
  if (!why) return { ok: false, fieldErrors: { reason: ["Say why the case is withdrawn."] } };

  return db.$transaction(async (tx) => {
    const current = await tx.closureCase.findUnique({ where: { id: caseId }, include: { client: { select: { name: true } } } });
    if (!current || current.withdrawnAt) return { ok: false, error: "Case not found." };
    if (current.stage === "DISSOLVED_STRUCK_OFF") return { ok: false, error: "The company is already gone, so the case cannot be withdrawn." };

    await tx.closureCase.update({ where: { id: caseId }, data: { withdrawnAt: new Date(), updatedById: actor.id } });
    await tx.closureUpdate.create({ data: { caseId, byId: actor.id, toStage: current.stage, summary: `Withdrawn. ${why}` } });
    await recordAudit(tx, {
      action: "CLOSURE_WITHDRAWN",
      actorId: actor.id,
      entityType: "ClosureCase",
      entityId: caseId,
      changes: { client: current.client.name, note: why },
    });
    return { ok: true, message: `${current.client.name} is active again.` };
  }, serializable);
}

// The case of each client that has one, for the badge beside the client's name.
export type ClosureBadgeData = { type: ClosureType; stage: ClosureStage };

export async function closureBadges(clientIds: readonly string[]): Promise<Map<string, ClosureBadgeData>> {
  if (clientIds.length === 0) return new Map();
  const rows = await db.closureCase.findMany({
    where: { clientId: { in: [...clientIds] }, withdrawnAt: null },
    select: { clientId: true, type: true, stage: true },
  });
  return new Map(rows.map((row) => [row.clientId, { type: row.type, stage: row.stage }]));
}
