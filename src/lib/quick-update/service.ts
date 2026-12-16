import { z } from "zod";
import type { Role } from "@/generated/prisma/enums";
import { canCheckIn } from "@/lib/checkin/activity";
import { recordWork } from "@/lib/checkin/auto";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { todayInMyt } from "@/lib/format";
import { addInternalNote } from "@/lib/notes/service";
import { MAX_NOTE_LENGTH } from "@/lib/notes/schema";
import { TAX_FORM_LABELS } from "@/lib/tax/forms";
import { addTimesheetEntry } from "@/lib/timesheet/service";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
export type QuickTarget = { kind: "audit" | "tax"; id: string };

const quickSchema = z.object({
  note: z
    .string()
    .trim()
    .max(MAX_NOTE_LENGTH, { error: `Notes can be at most ${MAX_NOTE_LENGTH} characters.` })
    .optional()
    .transform((value) => (value ? value : null)),
  hours: z
    .union([z.string(), z.number()])
    .optional()
    .transform((value) => (value === undefined || value === "" ? null : value)),
});

// One step for the person in charge: a progress note on the job, today's hours on their
// timesheet, and (audit jobs) today's check-in. Hours go first because they are the part
// that can be refused (locked job, daily limit, not assigned); if they fail, nothing is saved.
export async function quickUpdate(actor: Actor, target: QuickTarget, input: unknown): Promise<Result> {
  const parsed = quickSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { note, hours } = parsed.data;
  if (!note && hours === null) {
    return { ok: false, fieldErrors: { note: ["Write a note or enter the hours you spent."] } };
  }

  const job =
    target.kind === "audit"
      ? await db.auditJob.findUnique({ where: { id: target.id }, select: { clientId: true, year: true } })
      : await db.taxJob.findUnique({
          where: { id: target.id },
          select: { clientId: true, form: true, title: true, periodEnd: true },
        });
  if (!job) return { ok: false, error: "Job not found." };

  const label =
    "form" in job
      ? `${job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form]} ${job.periodEnd.getUTCFullYear()}`
      : `Audit FY ${job.year}`;
  const body = note ? (target.kind === "tax" ? `[${label}] ${note}` : note) : null;
  if (body && body.length > MAX_NOTE_LENGTH) {
    return { ok: false, fieldErrors: { note: [`Notes can be at most ${MAX_NOTE_LENGTH} characters.`] } };
  }

  const today = new Date(todayInMyt());
  const alreadyIn =
    target.kind === "audit"
      ? (await db.jobCheckIn.count({ where: { jobId: target.id, staffId: actor.id, date: today } })) > 0
      : (await db.taxJobCheckIn.count({ where: { taxJobId: target.id, staffId: actor.id, date: today } })) > 0;
  const done: string[] = [];
  if (hours !== null) {
    const logged = await addTimesheetEntry(actor, {
      date: todayInMyt(),
      category: "WORK",
      jobId: target.kind === "audit" ? target.id : undefined,
      taxJobId: target.kind === "tax" ? target.id : undefined,
      hours,
      note: note ?? undefined,
    });
    if (!logged.ok) {
      // The hours box is the only timesheet field on this form, so show any timesheet error there.
      const message = logged.fieldErrors ? Object.values(logged.fieldErrors).flat().find(Boolean) : undefined;
      return message ? { ok: false, fieldErrors: { hours: [message] } } : logged;
    }
    done.push("hours logged");
  }
  if (body) {
    const added = await addInternalNote(
      actor,
      { clientId: job.clientId, jobId: target.kind === "audit" ? target.id : null },
      { body },
    );
    if (!added.ok) return added;
    done.push("note added");
  }
  // Doing the update is the check-in, for audit and tax jobs alike.
  if (canCheckIn(actor.role)) {
    await db.$transaction((tx) =>
      recordWork(tx, actor, target.kind === "audit" ? { auditJobId: target.id } : { taxJobId: target.id }),
    );
    if (!alreadyIn) done.push("checked in");
  }
  const text = done.join(", ");
  return { ok: true, message: `Saved: ${text}.` };
}
