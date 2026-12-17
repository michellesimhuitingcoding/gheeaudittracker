import { z } from "zod";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { isoDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";
import { MANAGE_PUBLIC_HOLIDAYS } from "@/lib/timecost/permissions";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

// The same people who set holidays: the Admin roles and Managers.
export const canSetFirmDeadlines = (role: Role): boolean => MANAGE_PUBLIC_HOLIDAYS.includes(role);
const REFUSED = "Only Admin roles and Managers set firm deadlines.";

const schema = z.object({
  date: z.string({ error: "Choose the date." }).regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Choose the date." }),
  title: z.string({ error: "Name the deadline." }).trim().min(1, "Name the deadline.").max(100, "Keep it under 100 characters."),
});

export async function addFirmDeadline(actor: Actor, input: unknown): Promise<Result> {
  if (!canSetFirmDeadlines(actor.role)) return { ok: false, error: REFUSED };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { date, title } = parsed.data;
  return db.$transaction(async (tx) => {
    const row = await tx.firmDeadline.create({ data: { date: new Date(`${date}T00:00:00Z`), title, createdById: actor.id } });
    await recordAudit(tx, { action: "FIRM_DEADLINE_ADDED", actorId: actor.id, entityType: "FirmDeadline", entityId: row.id, changes: { date, title } });
    return { ok: true, message: `${title} added.` };
  });
}

export async function removeFirmDeadline(actor: Actor, id: string): Promise<Result> {
  if (!canSetFirmDeadlines(actor.role)) return { ok: false, error: REFUSED };
  return db.$transaction(async (tx) => {
    const row = await tx.firmDeadline.findUnique({ where: { id } });
    if (!row) return { ok: false, error: "This deadline is no longer there." };
    await tx.firmDeadline.delete({ where: { id } });
    await recordAudit(tx, {
      action: "FIRM_DEADLINE_REMOVED",
      actorId: actor.id,
      entityType: "FirmDeadline",
      entityId: id,
      changes: { date: isoDate(row.date), title: row.title },
    });
    return { ok: true, message: `${row.title} removed.` };
  });
}
