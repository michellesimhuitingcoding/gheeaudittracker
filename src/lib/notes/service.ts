import { z } from "zod";
import { namedForPeriod, rowsOnJob } from "@/lib/periods/on-job";
import { JOINT_NOW, withJoint } from "@/lib/clients/manager-of";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { canViewClient } from "@/lib/clients/permissions";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";
import { notifyNote } from "@/lib/notifications/service";
import { noteSchema } from "@/lib/notes/schema";
import { notifyTaxNote } from "@/lib/notifications/tax";
import { TAX_FORM_LABELS } from "@/lib/tax/forms";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

// Anyone who can see the client can read and add its internal notes.
// `jobId` or `taxJobId` ties the note to one of the client's jobs, and tells the people on it.
export async function addInternalNote(
  actor: Actor,
  target: { clientId: string; jobId?: string | null; taxJobId?: string | null },
  input: unknown,
): Promise<Result> {
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { body } = parsed.data;
  const jobId = target.jobId ?? null;
  const taxJobId = target.taxJobId ?? null;

  return db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({
      where: { id: target.clientId },
      include: {
        signingPartners: { select: { partnerId: true } },
        jointManagers: JOINT_NOW,
        assignedStaff: { select: { staffId: true, retainedForPeriodId: true, staff: { select: { role: true } } } },
      },
    });
    if (!client) return { ok: false, error: "Client not found." };
    // A note on a job: people kept on only for an older period may write on that period's job, not on newer ones.
    const onJob = jobId
      ? await tx.auditJob.findUnique({ where: { id: jobId }, select: { periodId: true } })
      : taxJobId
        ? await tx.taxJob.findUnique({ where: { id: taxJobId }, select: { periodId: true } })
        : null;
    if (jobId || taxJobId) client.assignedStaff = rowsOnJob(client.assignedStaff, await namedForPeriod(tx, onJob?.periodId));
    const assignedStaffIds = client.assignedStaff.map((row) => row.staffId);
    if (!canViewClient(actor, { ...withJoint(client), assignedStaffIds })) {
      return { ok: false, error: "You do not have permission to add notes to this client." };
    }
    if (jobId) {
      const job = await tx.auditJob.findUnique({ where: { id: jobId }, select: { clientId: true, year: true } });
      if (!job || job.clientId !== client.id) return { ok: false, error: "Audit job not found." };
      const author = await tx.staff.findUniqueOrThrow({ where: { id: actor.id }, select: { name: true } });
      await notifyNote(
        tx,
        actor.id,
        { id: jobId, year: job.year, clientId: client.id, clientName: client.name },
        {
          managerId: client.managerId,
          jointManagerIds: withJoint(client).jointManagerIds,
          partnerId: client.partnerId,
          seniorId: client.seniorId,
          signingPartnerIds: client.signingPartners.map((row) => row.partnerId),
          assignedStaff: client.assignedStaff.map((row) => ({ staffId: row.staffId, role: row.staff.role })),
        },
        author.name,
        body,
      );
    }

    if (taxJobId) {
      const job = await tx.taxJob.findUnique({ where: { id: taxJobId }, select: { clientId: true, form: true, title: true, periodEnd: true } });
      if (!job || job.clientId !== client.id) return { ok: false, error: "Tax job not found." };
      const author = await tx.staff.findUniqueOrThrow({ where: { id: actor.id }, select: { name: true } });
      const form = job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form];
      await notifyTaxNote(
        tx,
        actor.id,
        { id: taxJobId, clientId: client.id, name: `${form} (year end ${formatDate(job.periodEnd)})` },
        { ...withJoint(client), assignedStaffIds, signingPartnerIds: client.signingPartners.map((row) => row.partnerId) },
        author.name,
        body,
      );
    }

    const note = await tx.internalNote.create({ data: { clientId: client.id, jobId, taxJobId, authorId: actor.id, body } });
    await recordAudit(tx, {
      action: "INTERNAL_NOTE_ADDED",
      actorId: actor.id,
      entityType: jobId ? "AuditJob" : taxJobId ? "TaxJob" : "Client",
      entityId: jobId ?? taxJobId ?? client.id,
      changes: { note: body },
      detail: note.id,
    });
    return { ok: true, message: "Note added." };
  });
}
