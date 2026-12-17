import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { type Role, TaxForm } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { formatDate, isoDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";
import { TAX_FORM_LABELS, needsMitrs } from "@/lib/tax/forms";
import { SUBMITTED_STAGES, canChangeDueDate } from "@/lib/tax/permissions";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
type Tx = Prisma.TransactionClient;

const REFUSED = "Only the Master Admin changes a tax due date.";
const serializable = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };

const day = (message: string) =>
  z.string({ error: message }).refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)), { error: message });

const schema = z
  .object({
    form: z.enum(TaxForm, { error: "Choose the form." }),
    originalDue: day("Enter the usual due date."),
    newDue: day("Enter the new due date."),
    reason: z.string({ error: "Name the announcement." }).trim().min(1, "Name the announcement.").max(200, "Keep it under 200 characters."),
  })
  .refine((value) => value.newDue > value.originalDue, { path: ["newDue"], message: "Choose a date after the usual due date." });

// Jobs of this form normally due that day that still have something to submit. A submitted Form C or PT
// still counts while its MITRS is outstanding, because the MITRS date follows the due date.
async function affected(tx: Tx, form: TaxForm, originalDue: Date) {
  const jobs = await tx.taxJob.findMany({
    where: { form, calculatedDueDate: originalDue, stage: { not: "DONE" } },
    select: { id: true, stage: true, dueDate: true },
  });
  return jobs.filter((job) => needsMitrs(form) || !SUBMITTED_STAGES.includes(job.stage));
}

export async function saveTaxExtension(actor: Actor, input: unknown): Promise<Result> {
  if (!canChangeDueDate(actor.role)) return { ok: false, error: REFUSED };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { form, reason } = parsed.data;
  const originalDue = new Date(parsed.data.originalDue);
  const newDue = new Date(parsed.data.newDue);

  return db.$transaction(async (tx) => {
    const key = { form_originalDue: { form, originalDue } };
    const before = await tx.taxExtension.findUnique({ where: key });
    const data = { newDue, reason, createdById: actor.id };
    const saved = await tx.taxExtension.upsert({ where: key, create: { form, originalDue, ...data }, update: data });
    // A job given a later date of its own keeps it.
    const ids = (await affected(tx, form, originalDue))
      .filter((job) => !job.dueDate || job.dueDate < newDue || job.dueDate.getTime() === before?.newDue.getTime())
      .map((job) => job.id);
    await tx.taxJob.updateMany({ where: { id: { in: ids } }, data: { dueDate: newDue, dueDateReason: reason, dueDateEditedById: actor.id, dueDateEditedAt: new Date() } });
    await recordAudit(tx, {
      action: "TAX_EXTENSION_SET",
      actorId: actor.id,
      entityType: "TaxExtension",
      entityId: saved.id,
      changes: { form: TAX_FORM_LABELS[form], dueDate: { from: isoDate(originalDue), to: isoDate(newDue) }, note: reason, jobs: ids.length },
    });
    return { ok: true, message: `${TAX_FORM_LABELS[form]} now due ${formatDate(newDue)}. ${ids.length} open ${ids.length === 1 ? "job" : "jobs"} updated.` };
  }, serializable);
}

export async function removeTaxExtension(actor: Actor, id: string): Promise<Result> {
  if (!canChangeDueDate(actor.role)) return { ok: false, error: REFUSED };
  return db.$transaction(async (tx) => {
    const row = await tx.taxExtension.findUnique({ where: { id } });
    if (!row) return { ok: false, error: "This extension is no longer there." };
    const ids = (await affected(tx, row.form, row.originalDue)).filter((job) => job.dueDate?.getTime() === row.newDue.getTime()).map((job) => job.id);
    await tx.taxJob.updateMany({ where: { id: { in: ids } }, data: { dueDate: row.originalDue, dueDateReason: null, dueDateEditedById: null, dueDateEditedAt: null } });
    await tx.taxExtension.delete({ where: { id } });
    await recordAudit(tx, {
      action: "TAX_EXTENSION_REMOVED",
      actorId: actor.id,
      entityType: "TaxExtension",
      entityId: id,
      changes: { form: TAX_FORM_LABELS[row.form], dueDate: { from: isoDate(row.newDue), to: isoDate(row.originalDue) }, jobs: ids.length },
    });
    return { ok: true, message: "Extension removed." };
  }, serializable);
}
