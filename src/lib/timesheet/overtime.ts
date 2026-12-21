import { createHash } from "node:crypto";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { canViewTimesheetOf } from "@/lib/timesheet/visibility";
import { isManagerRole } from "@/lib/roles";

// Monthly overtime: hours only, read from the timesheet entries that already exist. Staff keep making their overtime claim by hand;
// a Manager compares the logged hours with the hours claimed and records the result. No pay, rate, multiplier or approval is
// calculated here, and an entry is never changed to make the two agree.

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const isMonth = (value: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const bounds = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)) };
};
const hours = (n: unknown) => Math.round(Number(n) * 100) / 100;

export type OtEntry = { id: string; date: string; hours: number; service: "Audit" | "Tax"; client: string; jobHref: string; period: string; note: string | null };

export async function overtimeSummary(viewer: Actor, subjectId: string, month: string) {
  if (!isMonth(month)) return null;
  const subject = await db.staff.findUnique({ where: { id: subjectId }, select: { id: true, name: true, role: true } });
  if (!subject || !canViewTimesheetOf(viewer, subject)) return null;
  const { from, to } = bounds(month);
  const rows = await db.timesheetEntry.findMany({
    where: { staffId: subjectId, category: "OT", date: { gte: from, lt: to } },
    select: {
      id: true, date: true, hours: true, note: true, updatedAt: true,
      job: { select: { id: true, year: true, client: { select: { name: true } }, period: { select: { endsOn: true } } } },
      taxJob: { select: { id: true, form: true, periodEnd: true, client: { select: { name: true } } } },
    },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });
  const entries: OtEntry[] = rows.map((r) => ({
    id: r.id,
    date: iso(r.date),
    hours: hours(r.hours),
    service: r.job ? "Audit" : "Tax",
    client: (r.job?.client.name ?? r.taxJob?.client.name) || "",
    jobHref: r.job ? `/jobs/${r.job.id}` : `/tax-jobs/${r.taxJob?.id}`,
    period: r.job ? `FY ${r.job.year}${r.job.period ? ` (year end ${iso(r.job.period.endsOn).split("-").reverse().join("/")})` : ""}` : `${String(r.taxJob?.form).replace(/_/g, " ")} (year end ${r.taxJob ? iso(r.taxJob.periodEnd).split("-").reverse().join("/") : ""})`,
    note: r.note,
  }));
  const audit = hours(entries.filter((e) => e.service === "Audit").reduce((t, e) => t + e.hours, 0));
  const tax = hours(entries.filter((e) => e.service === "Tax").reduce((t, e) => t + e.hours, 0));
  const fingerprint = createHash("sha256").update(rows.map((r) => `${r.id}:${hours(r.hours)}:${iso(r.date)}:${r.updatedAt.toISOString()}`).join("|")).digest("hex").slice(0, 40);
  const last = await db.otClaimCheck.findFirst({ where: { staffId: subjectId, month: from }, orderBy: { checkedAt: "desc" }, include: { checkedBy: { select: { name: true } } } });
  return {
    subject,
    month,
    entries,
    audit,
    tax,
    // Overtime on administrative or internal work is not a category in the timesheet today. It is shown as zero and not guessed.
    admin: 0,
    total: hours(audit + tax),
    fingerprint,
    last: last
      ? { status: last.status, claimed: hours(last.claimedHours), logged: hours(last.loggedHours), difference: hours(Number(last.claimedHours) - Number(last.loggedHours)), claimRef: last.claimRef, note: last.note, by: last.checkedBy.name, at: last.checkedAt.toISOString(), outOfDate: last.fingerprint !== fingerprint }
      : null,
    canCheck: isManagerRole(viewer.role) && viewer.id !== subjectId,
  };
}

// Records the Manager's check. `fingerprint` is what the screen showed: if the hours changed since, the check is refused so it is
// never recorded against numbers the Manager did not see.
export async function recordOtClaimCheck(actor: Actor, subjectId: string, month: string, input: { claimedHours?: unknown; claimRef?: unknown; note?: unknown; fingerprint?: unknown }): Promise<Result> {
  if (!isMonth(month)) return { ok: false, error: "Choose a month." };
  const claimed = (typeof input.claimedHours === "string" && input.claimedHours.trim() !== "") || typeof input.claimedHours === "number" ? Number(input.claimedHours) : NaN;
  if (!Number.isFinite(claimed) || claimed < 0 || claimed > 744) return { ok: false, error: "Enter the hours claimed, from 0 to 744." };
  const claimRef = typeof input.claimRef === "string" ? input.claimRef.trim().slice(0, 80) || null : null;
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 500) || null : null;
  const me = await db.staff.findUnique({ where: { id: actor.id }, select: { id: true, role: true, active: true } });
  if (!me?.active || !isManagerRole(me.role)) return { ok: false, error: "Only a Manager can check a staff member's overtime." };
  if (me.id === subjectId) return { ok: false, error: "You cannot check your own overtime." };
  const summary = await overtimeSummary({ id: me.id, role: me.role }, subjectId, month);
  if (!summary) return { ok: false, error: "You cannot see this person's timesheet." };
  if (typeof input.fingerprint === "string" && input.fingerprint !== summary.fingerprint) return { ok: false, error: "The logged hours changed since you opened this page. Refresh and check again." };
  const status = Math.abs(claimed - summary.total) < 0.005 ? "MATCH" : "MISMATCH";
  const { from } = bounds(month);
  await db.$transaction(async (tx) => {
    await tx.otClaimCheck.create({ data: { staffId: subjectId, month: from, claimedHours: claimed, loggedHours: summary.total, auditHours: summary.audit, taxHours: summary.tax, status, claimRef, note, fingerprint: summary.fingerprint, checkedById: me.id } });
    await recordAudit(tx, { action: "OT_CLAIM_CHECKED", actorId: me.id, entityType: "Staff", entityId: subjectId, changes: { month, logged: summary.total, claimed, status, ...(claimRef ? { claimRef } : {}) } });
  });
  const diff = hours(claimed - summary.total);
  return { ok: true, message: status === "MATCH" ? `Checked: ${summary.total} hours logged, ${claimed} claimed. They match.` : `Checked: ${summary.total} hours logged, ${claimed} claimed. Difference ${diff > 0 ? "+" : ""}${diff} hours. No entry was changed.` };
}
