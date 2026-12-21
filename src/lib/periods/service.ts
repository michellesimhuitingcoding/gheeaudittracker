import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { PeriodBasis, PeriodSource, Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { JOINT_NOW, isManagerOf, withJoint } from "@/lib/clients/manager-of";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { isManagerRole } from "@/lib/roles";
import { PERIOD_SOURCES } from "@/lib/periods/dates";
import { spansOf, type Span } from "@/lib/periods/span";
import { periodEndFor } from "@/lib/tax/forms";

type Tx = Prisma.TransactionClient;
type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;

const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
// Returns that follow the calendar year, not the company's financial year, are not tied to a period.
export const CALENDAR_YEAR_FORMS = ["FORM_BE", "FORM_M", "FORM_E", "FORM_EA", "CP58"] as const;

// Finds the period for a date, or makes it. Safe to call twice at once: the unique key decides, and an
// existing period keeps the basis it already has (a trusted basis is never replaced by a weaker one).
export async function ensurePeriod(tx: Tx, clientId: string, endsOn: string, basis: PeriodBasis): Promise<string> {
  const id = `fp_${randomUUID()}`;
  // One statement: whoever arrives second does nothing, so two requests at once cannot clash.
  await tx.$executeRaw`INSERT INTO "FinancialPeriod" ("id", "clientId", "endsOn", "basis") VALUES (${id}, ${clientId}, ${endsOn}::date, ${basis}::"PeriodBasis") ON CONFLICT ("clientId", "endsOn") DO NOTHING`;
  const row = await tx.financialPeriod.findUniqueOrThrow({ where: { clientId_endsOn: { clientId, endsOn: asDate(endsOn) } }, select: { id: true } });
  return row.id;
}

// Before a company's year end changes: every job not yet linked is pinned to the date the OLD year end gives, so
// the change only affects periods from now on. Jobs already linked are left alone.
export async function pinPeriods(tx: Tx, clientId: string, actorId: string): Promise<number> {
  const client = await tx.client.findUnique({ where: { id: clientId }, select: { fyeDay: true, fyeMonth: true } });
  if (!client) return 0;
  let pinned = 0;
  const audits = await tx.auditJob.findMany({ where: { clientId, periodId: null }, select: { id: true, year: true } });
  for (const job of audits) {
    const periodId = await ensurePeriod(tx, clientId, periodEndFor("FORM_C", job.year, client), "DERIVED");
    await tx.auditJob.update({ where: { id: job.id }, data: { periodId } });
    pinned += 1;
  }
  const taxes = await tx.taxJob.findMany({ where: { clientId, periodId: null, form: { notIn: [...CALENDAR_YEAR_FORMS] } }, select: { id: true, periodEnd: true } });
  for (const job of taxes) {
    const periodId = await ensurePeriod(tx, clientId, job.periodEnd.toISOString().slice(0, 10), "RECORDED");
    await tx.taxJob.update({ where: { id: job.id }, data: { periodId } });
    pinned += 1;
  }
  if (pinned > 0) {
    await recordAudit(tx, { action: "PERIODS_PINNED", actorId, entityType: "Client", entityId: clientId, changes: { jobsPinned: pinned }, detail: "Year end changing: existing jobs keep their old period dates" });
  }
  return pinned;
}

export type PeriodChangeRow = { field: string; from: string | null; to: string | null; source: PeriodSource; sourceNote: string | null; reason: string; by: string; at: string };
export type PeriodRow = {
  id: string;
  endsOn: string;
  startsOn: string | null;
  // The start as stored (null when none was ever recorded), which the correction form checks against.
  recordedStart: string | null;
  startFrom: Span["startFrom"];
  months: number | null;
  kind: Span["kind"];
  basis: PeriodBasis;
  audit: { id: string; stage: string | null } | null;
  tax: { id: string; form: string }[];
  confirmedBy: string | null;
  changes: PeriodChangeRow[];
};

const isoDay = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

// The company's periods, newest first, with their dates (and how each start is known), the jobs that belong to each
// and the history of corrections.
export async function periodsOf(clientId: string): Promise<PeriodRow[]> {
  const [client, rows] = await Promise.all([
    db.client.findUnique({ where: { id: clientId }, select: { incorporationDate: true } }),
    db.financialPeriod.findMany({
      where: { clientId },
      orderBy: { endsOn: "desc" },
      select: {
        id: true,
        endsOn: true,
        startsOn: true,
        basis: true,
        confirmedBy: { select: { name: true } },
        auditJobs: { select: { id: true, stage: true } },
        taxJobs: { select: { id: true, form: true } },
        changes: { orderBy: { changedAt: "desc" }, select: { field: true, fromDate: true, toDate: true, source: true, sourceNote: true, reason: true, changedAt: true, changedBy: { select: { name: true } } } },
      },
    }),
  ]);
  const spans = new Map(spansOf(rows.map((row) => ({ id: row.id, endsOn: isoDay(row.endsOn)!, startsOn: isoDay(row.startsOn) })), isoDay(client?.incorporationDate ?? null)).map((span) => [span.id, span]));
  return rows.map((row) => {
    const span = spans.get(row.id)!;
    return {
      id: row.id,
      endsOn: span.endsOn,
      startsOn: span.startsOn,
      recordedStart: isoDay(row.startsOn),
      startFrom: span.startFrom,
      months: span.months,
      kind: span.kind,
      basis: row.basis,
      audit: row.auditJobs[0] ?? null,
      tax: row.taxJobs,
      confirmedBy: row.confirmedBy?.name ?? null,
      changes: row.changes.map((change) => ({ field: change.field, from: isoDay(change.fromDate), to: isoDay(change.toDate), source: change.source, sourceNote: change.sourceNote, reason: change.reason, by: change.changedBy.name, at: change.changedAt.toISOString() })),
    };
  });
}

// Who may confirm or correct a company's financial periods: the Master Admin, the company's own Manager (or joint Manager), and the
// company's own Partner or a signing partner. A Partner who only watches the firm in Monitor has no right to change another Partner's company.
export async function canConfirmPeriod(actor: Actor, clientId: string): Promise<boolean> {
  if (actor.role === "MASTER_ADMIN") return true;
  const client = await db.client.findUnique({ where: { id: clientId }, select: { managerId: true, partnerId: true, jointManagers: JOINT_NOW, signingPartners: { select: { partnerId: true } } } });
  if (!client) return false;
  if (actor.role === "PARTNER") return client.partnerId === actor.id || client.signingPartners.some((row) => row.partnerId === actor.id);
  return isManagerRole(actor.role) && isManagerOf(actor.id, withJoint(client));
}

// A Manager (or Partner, or Master Admin) confirms a period date that was only worked out. This changes no date;
// it records that a person checked it.
export async function confirmPeriod(actor: Actor, periodId: string): Promise<Result> {
  return db.$transaction(async (tx) => {
    const period = await tx.financialPeriod.findUnique({ where: { id: periodId }, select: { clientId: true, basis: true, endsOn: true } });
    if (!period) return { ok: false, error: "Period not found." };
    if (!(await canConfirmPeriod(actor, period.clientId))) return { ok: false, error: "Only the company's Manager, its own Partner or a signing partner, or the Master Admin can confirm a period." };
    if (period.basis !== "DERIVED") return { ok: true, message: "Already confirmed." };
    const changed = await tx.financialPeriod.updateMany({ where: { id: periodId, basis: "DERIVED" }, data: { basis: "CONFIRMED", confirmedById: actor.id, confirmedAt: new Date() } });
    if (changed.count === 1) {
      await recordAudit(tx, { action: "PERIOD_CONFIRMED", actorId: actor.id, entityType: "FinancialPeriod", entityId: periodId, changes: { endsOn: period.endsOn.toISOString().slice(0, 10) } });
    }
    return { ok: true, message: "Period date confirmed." };
  });
}

const validDay = (value: unknown): string | null | undefined => {
  if (value === undefined || value === null || value === "") return null;
  const text = String(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`)) && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text ? text : undefined;
};

// An authorised person corrects a period's dates. The source and reason are compulsory, the old and new dates are
// kept in the history, and the date becomes Confirmed because a person checked it against that source.
// `expected*` are the dates the person was looking at: if someone corrected them in the meantime, nothing is saved.
export async function correctPeriod(actor: Actor, periodId: string, input: Record<string, unknown>): Promise<Result> {
  const endsOn = validDay(input.endsOn);
  const startsOn = validDay(input.startsOn);
  const expectedEnd = validDay(input.expectedEndsOn);
  const expectedStart = validDay(input.expectedStartsOn);
  // The start the person was shown. Saving it back unchanged records nothing: only a start someone typed over is stored.
  const shownStart = validDay(input.shownStartsOn);
  if (endsOn === undefined) return { ok: false, fieldErrors: { endsOn: ["Choose a valid year end."] } };
  if (startsOn === undefined) return { ok: false, fieldErrors: { startsOn: ["Choose a valid start date."] } };
  const source = String(input.source ?? "") as PeriodSource;
  if (!PERIOD_SOURCES.includes(source)) return { ok: false, fieldErrors: { source: ["Choose where the date comes from."] } };
  const sourceNote = String(input.sourceNote ?? "").trim().slice(0, 200) || null;
  if (source === "OTHER" && !sourceNote) return { ok: false, fieldErrors: { sourceNote: ["Say what the source is."] } };
  const reason = String(input.reason ?? "").trim();
  if (reason.length < 3 || reason.length > 200) return { ok: false, fieldErrors: { reason: ["Give a reason of 3 to 200 characters."] } };

  try {
    return await db.$transaction(
      async (tx) => {
        const period = await tx.financialPeriod.findUnique({ where: { id: periodId }, include: { taxJobs: { select: { id: true } }, auditJobs: { select: { id: true } } } });
        if (!period) return { ok: false, error: "Period not found." };
        if (!(await canConfirmPeriod(actor, period.clientId))) return { ok: false, error: "Only the company's Manager, its own Partner or a signing partner, or the Master Admin can correct a period." };
        const nowEnd = isoDay(period.endsOn)!;
        const nowStart = isoDay(period.startsOn);
        if (expectedEnd !== null && (expectedEnd !== nowEnd || expectedStart !== nowStart)) {
          return { ok: false, error: "Someone changed this period while you were looking at it. Reload the page and check the dates again." };
        }
        const newEnd = endsOn ?? nowEnd;
        // A start that was only read from the period before is stored when it is the only thing being saved, or when someone typed a different one; it is not stored as a side effect of correcting the year end.
        const newStart = startsOn === shownStart && nowStart === null && newEnd !== nowEnd ? null : startsOn;
        const endChanged = newEnd !== nowEnd;
        const startChanged = newStart !== nowStart;
        if (!endChanged && !startChanged) return { ok: false, error: "Nothing was changed." };
        if (newStart && newStart >= newEnd) return { ok: false, fieldErrors: { startsOn: ["The start must be before the year end."] } };
        if (endChanged) {
          if (period.taxJobs.length > 0) {
            return { ok: false, fieldErrors: { endsOn: ["A tax job is already opened for this period, and its due dates follow the year end it was opened with. Only the start date can be corrected here."] } };
          }
          const taken = await tx.financialPeriod.findUnique({ where: { clientId_endsOn: { clientId: period.clientId, endsOn: new Date(`${newEnd}T00:00:00Z`) } }, select: { id: true } });
          if (taken) return { ok: false, fieldErrors: { endsOn: ["This company already has a period ending on that date."] } };
          const [sales, fees] = await Promise.all([
            tx.clientSalesRevision.count({ where: { clientId: period.clientId, periodEnd: period.endsOn } }),
            tx.clientFeeRevision.count({ where: { clientId: period.clientId, periodEnd: period.endsOn } }),
          ]);
          if (sales + fees > 0) {
            return { ok: false, fieldErrors: { endsOn: ["Annual sales or fees are already recorded against this year end, and recorded figures are never moved. Only the start date can be corrected here."] } };
          }
        }
        const at = new Date();
        await tx.financialPeriod.update({
          where: { id: periodId },
          data: { endsOn: new Date(`${newEnd}T00:00:00Z`), startsOn: newStart ? new Date(`${newStart}T00:00:00Z`) : null, basis: "CONFIRMED", confirmedById: actor.id, confirmedAt: at },
        });
        if (endChanged) await tx.auditJob.updateMany({ where: { periodId }, data: { year: Number(newEnd.slice(0, 4)) } });
        const base = { periodId, source, sourceNote, reason, changedById: actor.id, changedAt: at };
        if (endChanged) await tx.financialPeriodChange.create({ data: { ...base, field: "endsOn", fromDate: period.endsOn, toDate: new Date(`${newEnd}T00:00:00Z`) } });
        if (startChanged) await tx.financialPeriodChange.create({ data: { ...base, field: "startsOn", fromDate: period.startsOn, toDate: newStart ? new Date(`${newStart}T00:00:00Z`) : null } });
        await recordAudit(tx, {
          action: "PERIOD_CORRECTED",
          actorId: actor.id,
          entityType: "FinancialPeriod",
          entityId: periodId,
          changes: { ...(endChanged ? { endsOn: { from: nowEnd, to: newEnd } } : {}), ...(startChanged ? { startsOn: { from: nowStart, to: newStart } } : {}), source },
          detail: reason,
        });
        return { ok: true, message: "Period dates corrected and recorded." };
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    if ((error as { code?: string }).code === "P2034") return { ok: false, error: "Someone else saved at the same moment. Reload and try again." };
    throw error;
  }
}

// The dates to pre-fill for one period of a company: its year end, and its start when that is known (otherwise null).
export async function periodDatesOf(clientId: string, endsOn: string): Promise<{ start: string | null; end: string }> {
  const rows = await periodsOf(clientId);
  const row = rows.find((period) => period.endsOn === endsOn);
  return { start: row?.startsOn ?? null, end: endsOn };
}
