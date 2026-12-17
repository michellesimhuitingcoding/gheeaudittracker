import { z } from "zod";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { formatDate, isoDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";
import { ADMIN_ROLES, MANAGER_ROLES } from "@/lib/roles";
import { getSettings } from "@/lib/settings/service";
import { SSM_KIND_LABELS, ssmDue } from "@/lib/ssm/dates";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

// The people who keep the Calendar, and Secretarial who file with SSM.
export const SSM_EXTENSION_ROLES: readonly Role[] = [...ADMIN_ROLES, ...MANAGER_ROLES, "SECRETARIAL", "SECRETARIAL_ASSISTANT"];
export const canRecordSsmExtension = (role: Role) => SSM_EXTENSION_ROLES.includes(role);

const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && isoDate(new Date(value)) === value;
const schema = z.object({
  filing: z
    .string({ error: "Choose the filing." })
    .regex(/^(ANNUAL_RETURN|FINANCIAL_STATEMENTS):\d{4}-\d{2}-\d{2}$/, { error: "Choose the filing." }),
  newDue: z.string({ error: "Choose the new date." }).refine(isDay, { error: "Choose the new date." }),
  reason: z.string({ error: "Enter a reason." }).trim().min(1, { error: "Enter a reason." }).max(300, { error: "Reason is too long." }),
});

export async function saveSsmExtension(actor: Actor, clientId: string, input: unknown): Promise<Result> {
  if (!canRecordSsmExtension(actor.role)) return { ok: false, error: "You cannot record SSM extensions." };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const [kind, forDate] = parsed.data.filing.split(":") as ["ANNUAL_RETURN" | "FINANCIAL_STATEMENTS", string];
  const { newDue, reason } = parsed.data;
  const due = ssmDue(kind, forDate, await getSettings());
  if (newDue <= due) return { ok: false, fieldErrors: { newDue: ["Choose a date after the usual due date."] } };

  return db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({ where: { id: clientId }, select: { entityType: true } });
    if (client?.entityType !== "SDN_BHD") return { ok: false, error: "SSM dates apply to Sdn Bhd clients." };
    const key = { clientId_kind_forDate: { clientId, kind, forDate: new Date(forDate) } };
    const data = { newDue: new Date(newDue), reason, createdById: actor.id };
    await tx.ssmExtension.upsert({ where: key, create: { clientId, kind, forDate: new Date(forDate), ...data }, update: data });
    await recordAudit(tx, {
      action: "SSM_EXTENSION_SET",
      actorId: actor.id,
      entityType: "Client",
      entityId: clientId,
      changes: { filing: SSM_KIND_LABELS[kind], date: { from: due, to: newDue }, note: reason },
    });
    return { ok: true, message: `${SSM_KIND_LABELS[kind]} now due ${formatDate(new Date(newDue))}.` };
  });
}

export async function removeSsmExtension(actor: Actor, id: string): Promise<Result> {
  if (!canRecordSsmExtension(actor.role)) return { ok: false, error: "You cannot remove SSM extensions." };
  return db.$transaction(async (tx) => {
    const row = await tx.ssmExtension.findUnique({ where: { id } });
    if (!row) return { ok: false, error: "Extension not found." };
    await tx.ssmExtension.delete({ where: { id } });
    await recordAudit(tx, {
      action: "SSM_EXTENSION_REMOVED",
      actorId: actor.id,
      entityType: "Client",
      entityId: row.clientId,
      changes: { filing: SSM_KIND_LABELS[row.kind], date: isoDate(row.newDue) },
    });
    return { ok: true, message: "Extension removed." };
  });
}
