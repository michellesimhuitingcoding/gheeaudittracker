import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { isoDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";
import { todayInMyt } from "@/lib/format";
import { type ClaimLine, type ClaimMonth, canClaimOvertime, monthName, openClaimMonths, suggestedManager } from "@/lib/overtime/rules";
import { MANAGER_ROLES } from "@/lib/roles";
import { getSettings } from "@/lib/settings/service";
import { TAX_FORM_LABELS } from "@/lib/tax/forms";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

const serializable = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };

// The overtime on a person's timesheet for one month, oldest first, with the client it was spent on
// and the Manager to offer first.
export async function overtimeFor(staffId: string, { year, month }: ClaimMonth): Promise<{ lines: ClaimLine[]; managerId: string }> {
  const client = { select: { name: true, managerId: true } };
  const rows = await db.timesheetEntry.findMany({
    where: { staffId, category: "OT", date: { gte: new Date(Date.UTC(year, month - 1, 1)), lt: new Date(Date.UTC(year, month, 1)) } },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    select: {
      date: true,
      hours: true,
      note: true,
      job: { select: { year: true, client } },
      taxJob: { select: { form: true, client } },
    },
  });
  return {
    lines: rows.map((row) => ({
      date: isoDate(row.date),
      hours: Number(row.hours),
      client: (row.job ?? row.taxJob)?.client.name ?? "—",
      job: row.job ? `Audit FY ${row.job.year}` : row.taxJob ? TAX_FORM_LABELS[row.taxJob.form] : "—",
      note: row.note ?? "",
    })),
    managerId: suggestedManager(rows.map((row) => ({ hours: Number(row.hours), managerId: (row.job ?? row.taxJob)?.client.managerId ?? null }))),
  };
}

const submitSchema = z.object({
  period: z.string({ error: "Choose the month." }).regex(/^\d{4}-\d{1,2}$/, { error: "Choose the month." }),
  managerId: z.string({ error: "Choose your Manager." }).min(1, "Choose your Manager."),
});

// Sends a month's overtime to a Manager. Sending again replaces it, as long as the Manager has not
// approved it yet or it was returned. A returned claim can be sent again after the closing day.
export async function submitOvertimeClaim(actor: Actor, input: unknown, today = todayInMyt()): Promise<Result> {
  if (!canClaimOvertime(actor.role)) return { ok: false, error: "Managers and Partners do not claim overtime." };
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const [year, month] = parsed.data.period.split("-").map(Number);
  const period = { year, month };
  const { otSubmissionDay } = await getSettings();
  const { lines } = await overtimeFor(actor.id, period);

  return db.$transaction(async (tx) => {
    const current = await tx.overtimeClaim.findUnique({ where: { staffId_year_month: { staffId: actor.id, year, month } } });
    const open = openClaimMonths(today, otSubmissionDay).some((item) => item.year === year && item.month === month);
    if (!open && current?.status !== "RETURNED") return { ok: false, error: `Claims for ${monthName(period)} are closed.` };
    if (current && current.status !== "SUBMITTED" && current.status !== "RETURNED") {
      return { ok: false, error: `Your claim for ${monthName(period)} is already approved by the Manager.` };
    }
    if (lines.length === 0) return { ok: false, error: `There is no overtime on your timesheet for ${monthName(period)}.` };
    const manager = await tx.staff.findUnique({ where: { id: parsed.data.managerId }, select: { role: true, active: true } });
    if (!manager?.active || !MANAGER_ROLES.includes(manager.role)) return { ok: false, fieldErrors: { managerId: ["Choose an active Manager."] } };

    const hours = lines.reduce((sum, line) => sum + line.hours, 0);
    const data = {
      hours: hours.toFixed(2),
      lines,
      managerId: parsed.data.managerId,
      status: "SUBMITTED" as const,
      submittedAt: new Date(),
      returnedById: null,
      returnedAt: null,
      returnReason: null,
    };
    const claim = await tx.overtimeClaim.upsert({
      where: { staffId_year_month: { staffId: actor.id, year, month } },
      create: { staffId: actor.id, year, month, ...data },
      update: data,
    });
    await recordAudit(tx, {
      action: "OVERTIME_SUBMITTED",
      actorId: actor.id,
      entityType: "OvertimeClaim",
      entityId: claim.id,
      changes: { month: monthName(period), hours },
    });
    return { ok: true, message: `Sent to your Manager: ${hours} hours for ${monthName(period)}.` };
  }, serializable);
}

// The Manager named on the claim approves it; then any Partner approves it. Either may return it with a reason.
export async function decideOvertimeClaim(actor: Actor, claimId: string, decision: "approve" | "return", reason?: string): Promise<Result> {
  return db.$transaction(async (tx) => {
    const claim = await tx.overtimeClaim.findUnique({ where: { id: claimId }, include: { staff: { select: { name: true } } } });
    if (!claim) return { ok: false, error: "Claim not found." };
    const asManager = claim.status === "SUBMITTED" && claim.managerId === actor.id && MANAGER_ROLES.includes(actor.role);
    const asPartner = claim.status === "REVIEWED" && actor.role === "PARTNER";
    if (!asManager && !asPartner) return { ok: false, error: "This claim is not waiting for you." };
    const why = reason?.trim().slice(0, 500);
    if (decision === "return" && !why) return { ok: false, fieldErrors: { reason: ["Say why it is returned."] } };

    const now = new Date();
    await tx.overtimeClaim.update({
      where: { id: claimId },
      data:
        decision === "return"
          ? { status: "RETURNED", returnedById: actor.id, returnedAt: now, returnReason: why, reviewedAt: null }
          : asManager
            ? { status: "REVIEWED", reviewedAt: now }
            : { status: "SIGNED", signedById: actor.id, signedAt: now },
    });
    await recordAudit(tx, {
      action: decision === "return" ? "OVERTIME_RETURNED" : asManager ? "OVERTIME_REVIEWED" : "OVERTIME_SIGNED",
      actorId: actor.id,
      entityType: "OvertimeClaim",
      entityId: claimId,
      changes: { claimant: claim.staff.name, month: monthName(claim), ...(why && decision === "return" ? { reason: why } : {}) },
    });
    const done = decision === "return" ? "Returned to" : asManager ? "Sent to a Partner for" : "Approved for";
    return { ok: true, message: `${done} ${claim.staff.name}.` };
  }, serializable);
}
