import { z } from "zod";
import { JOINT_NOW } from "@/lib/clients/manager-of";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";
import { todayInMyt } from "@/lib/format";
import { canRecordDocuments } from "@/lib/jobs/documents";
import { setTaxDocsReceived } from "@/lib/tax/service";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

const clientSelect = { select: { managerId: true, jointManagers: JOINT_NOW, seniorId: true, assignedStaff: { select: { staffId: true } } } } as const;
const REFUSED = "Only the client's Manager, person in charge, assigned staff and Admin roles record documents received.";

const schema = z.object({
  name: z.string({ error: "Name the document." }).trim().min(1, "Name the document.").max(200, "Keep the name under 200 characters."),
  receivedOn: z
    .string({ error: "Choose the date." })
    .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Choose the date." })
    .refine((value) => value <= todayInMyt(), { error: "The date cannot be in the future." }),
});

// Records what came in for a tax job. The first one also marks the job's documents as received and tells the Manager.
export async function addTaxDocument(actor: Actor, taxJobId: string, input: unknown): Promise<Result> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { name, receivedOn } = parsed.data;

  const added = await db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: taxJobId }, select: { docsReceivedAt: true, client: clientSelect } });
    if (!job) return { ok: false as const, error: "Tax job not found." };
    if (!canRecordDocuments(actor, job.client)) return { ok: false as const, error: REFUSED };
    await tx.taxDocument.create({ data: { taxJobId, name, receivedOn: new Date(`${receivedOn}T00:00:00Z`), receivedById: actor.id } });
    await recordAudit(tx, {
      action: "TAX_DOCUMENT_ADDED",
      actorId: actor.id,
      entityType: "TaxJob",
      entityId: taxJobId,
      changes: { document: name, receivedOn },
    });
    return { ok: true as const, message: `${name} recorded.`, first: job.docsReceivedAt === null };
  });
  if (!added.ok) return added;
  if (added.first) await setTaxDocsReceived(actor, taxJobId, true);
  return { ok: true, message: added.message };
}

// A wrong entry is taken off the list but kept. Removing the last one takes the received mark off.
export async function removeTaxDocument(actor: Actor, documentId: string): Promise<Result> {
  const removed = await db.$transaction(async (tx) => {
    const row = await tx.taxDocument.findUnique({ where: { id: documentId }, include: { taxJob: { select: { client: clientSelect } } } });
    if (!row || row.removedAt) return { ok: false as const, error: "This entry is no longer on the list." };
    if (!canRecordDocuments(actor, row.taxJob.client)) return { ok: false as const, error: REFUSED };
    await tx.taxDocument.update({ where: { id: documentId }, data: { removedAt: new Date(), removedById: actor.id } });
    await recordAudit(tx, {
      action: "TAX_DOCUMENT_REMOVED",
      actorId: actor.id,
      entityType: "TaxJob",
      entityId: row.taxJobId,
      changes: { document: row.name, receivedOn: formatDate(row.receivedOn) },
    });
    const left = await tx.taxDocument.count({ where: { taxJobId: row.taxJobId, removedAt: null } });
    return { ok: true as const, message: `${row.name} removed.`, taxJobId: row.taxJobId, left };
  });
  if (!removed.ok) return removed;
  if (removed.left === 0) await setTaxDocsReceived(actor, removed.taxJobId, false);
  return { ok: true, message: removed.message };
}
