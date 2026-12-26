import { z } from "zod";
import { JOINT_NOW, isManagerOf } from "@/lib/clients/manager-of";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";
import { todayInMyt } from "@/lib/format";
import { ADMIN_ROLES, isManagerRole, isOperationalRole } from "@/lib/roles";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

type Team = { managerId: string | null; jointManagers?: { staffId: string }[]; seniorId: string | null; assignedStaff: { staffId: string }[] };

// The Admin roles, the client's Manager, and the people doing the job: the client's person in charge
// and the Juniors and Seniors assigned to it.
export const canRecordDocuments = (actor: Actor, client: Team): boolean =>
  ADMIN_ROLES.includes(actor.role) ||
  (isManagerRole(actor.role) && isManagerOf(actor.id, client)) ||
  client.seniorId === actor.id ||
  (isOperationalRole(actor.role) && client.assignedStaff.some((row) => row.staffId === actor.id));

const clientSelect = { select: { managerId: true, jointManagers: JOINT_NOW, seniorId: true, assignedStaff: { select: { staffId: true } } } } as const;
const REFUSED = "Only the client's Manager, person in charge, assigned staff and Admin roles record documents received.";

const schema = z.object({
  name: z.string({ error: "Name the document." }).trim().min(1, "Name the document.").max(200, "Keep the name under 200 characters."),
  receivedOn: z
    .string({ error: "Choose the date." })
    .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Choose the date." })
    .refine((value) => value <= todayInMyt(), { error: "The date cannot be in the future." }),
  isAccounts: z.boolean(),
});

// Records what came in for an audit. The person recording is the receiver.
export async function addAuditDocument(actor: Actor, jobId: string, input: unknown): Promise<Result> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { name, receivedOn, isAccounts } = parsed.data;
  return addAuditDocuments(actor, jobId, { names: [name], receivedOn, isAccounts });
}

const manySchema = z.object({
  names: z.array(z.string().trim().max(200, "Keep the name under 200 characters.")),
  receivedOn: schema.shape.receivedOn,
  isAccounts: z.boolean(),
  // One acknowledgement or ABOT reference for everything received together. Optional.
  reference: z.string().trim().max(60, "Keep the reference under 60 characters.").default(""),
});

// Several documents handed in together: ticked once, saved together or not at all.
export async function addAuditDocuments(actor: Actor, jobId: string, input: unknown): Promise<Result> {
  const parsed = manySchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { receivedOn, isAccounts, reference } = parsed.data;
  const names = [...new Set(parsed.data.names.filter(Boolean))];
  if (names.length === 0) return { ok: false, fieldErrors: { name: ["Tick or name at least one document."] } };
  if (isAccounts && names.length > 1) return { ok: false, error: "Tick \"These are the accounts\" only when recording the accounts on their own." };
  const entries = names.map((name) => (reference ? `${name} (Ref ${reference})` : name));

  return db.$transaction(async (tx) => {
    const job = await tx.auditJob.findUnique({ where: { id: jobId }, select: { client: clientSelect } });
    if (!job) return { ok: false, error: "Audit job not found." };
    if (!canRecordDocuments(actor, job.client)) return { ok: false, error: REFUSED };
    for (const name of entries) {
      await tx.auditDocument.create({ data: { jobId, name, isAccounts, receivedOn: new Date(`${receivedOn}T00:00:00Z`), receivedById: actor.id } });
      await recordAudit(tx, { action: "AUDIT_DOCUMENT_ADDED", actorId: actor.id, entityType: "AuditJob", entityId: jobId, changes: { document: name, receivedOn } });
    }
    return { ok: true, message: entries.length === 1 ? `${entries[0]} recorded.` : `${entries.length} documents recorded.` };
  });
}

// A wrong entry is taken off the list but kept, with who removed it.
export async function removeAuditDocument(actor: Actor, documentId: string): Promise<Result> {
  return db.$transaction(async (tx) => {
    const row = await tx.auditDocument.findUnique({ where: { id: documentId }, include: { job: { select: { client: clientSelect } } } });
    if (!row || row.removedAt) return { ok: false, error: "This entry is no longer on the list." };
    if (!canRecordDocuments(actor, row.job.client)) return { ok: false, error: REFUSED };
    await tx.auditDocument.update({ where: { id: documentId }, data: { removedAt: new Date(), removedById: actor.id } });
    await recordAudit(tx, {
      action: "AUDIT_DOCUMENT_REMOVED",
      actorId: actor.id,
      entityType: "AuditJob",
      entityId: row.jobId,
      changes: { document: row.name, receivedOn: formatDate(row.receivedOn) },
    });
    return { ok: true, message: `${row.name} removed.` };
  });
}
