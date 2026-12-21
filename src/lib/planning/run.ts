import { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { canPlanFor, assessActivation, lockClient, rolloverCandidates } from "@/lib/planning/plans";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import type { FormState } from "@/lib/form-state";
import { openAuditJobIn } from "@/lib/jobs/service";
import type { Service } from "@/lib/planning/rollover";
import { addMonthsIso } from "@/lib/planning/rollover";
import { isManagerRole } from "@/lib/roles";
import { getSettings } from "@/lib/settings/service";
import { openTaxJobIn } from "@/lib/tax/service";
import { addDays, mainFormFor } from "@/lib/tax/forms";
import { JOINT_NOW } from "@/lib/clients/manager-of";

// Automatic rollover, SANDBOX build. It is OFF unless Settings has an activation date, and nothing in the app schedules it.
//
// What a run does, per company, year end and service ("unit"):
//  1. Locks the company, then re-checks everything from the database INSIDE the same transaction that opens the job: the company is
//     still eligible, the service still applies, the period is still the expected one and still unopened (the real job records, matched
//     on the financial period), the people are active and not leaving, the Manager is active, the plan is ready and its author is still
//     the company's Manager. Any failure HOLDS the unit with a reason; it is never opened.
//  2. Opens the job through the same code manual opening uses, as the plan's author (or the company's active Manager), with the plan's
//     team or, with no plan, the standing team carried forward. Nothing is ever given to a replacement the system chose.
//  3. Records the outcome in the durable ledger (one row per company, year end and service), in the same transaction.
// Only year ends on or after the activation date are considered, and only periods that ended in the last 12 months or fall inside the
// planning horizon: older unopened periods stay in the review lists, never opened.
// A run holds a lease. If the server stops mid-run, the lease runs out; the next run marks it ABANDONED and carries on. Each unit is
// decided from the real jobs, so nothing is done twice. A unit the ledger shows as opened, already open, or suppressed is never opened
// again (so a job a Manager later undoes is not silently reopened).

const LEASE_MINUTES = 5;
type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (value: string) => new Date(`${value}T00:00:00Z`);

export type RunSummary = { id: string; opened: number; held: number; skipped: number; failed: number; recoveredRunId: string | null; stopped: boolean };
export type RunResult = { ok: true; run: RunSummary } | { ok: false; error: string };

class Held extends Error {}

type Unit = { clientId: string; periodEnd: string; service: Service };

async function note(q: Prisma.TransactionClient | typeof db, unit: Unit, outcome: "OPENED" | "HELD" | "ALREADY_OPEN" | "SUPPRESSED" | "FAILED", runId: string | null, extra: { reason?: string | null; planId?: string | null; jobId?: string | null } = {}) {
  const key = { clientId_periodEnd_service: { clientId: unit.clientId, periodEnd: asDate(unit.periodEnd), service: unit.service } };
  await q.rolloverItem.upsert({
    where: key,
    create: { clientId: unit.clientId, periodEnd: asDate(unit.periodEnd), service: unit.service, outcome, runId, reason: extra.reason ?? null, planId: extra.planId ?? null, jobId: extra.jobId ?? null },
    update: { outcome, runId, reason: extra.reason ?? null, planId: extra.planId ?? null, jobId: extra.jobId ?? null, attempts: { increment: 1 }, decidedAt: new Date() },
  });
}

// Marks runs whose lease has run out (the server stopped) as ABANDONED. Returns the newest one's id.
export async function recoverStaleRuns(q: Prisma.TransactionClient, now: Date): Promise<string | null> {
  const stale = await q.rolloverRun.findMany({ where: { status: "RUNNING", leaseUntil: { lt: now } }, orderBy: { startedAt: "desc" }, select: { id: true } });
  if (stale.length) await q.rolloverRun.updateMany({ where: { id: { in: stale.map((r) => r.id) } }, data: { status: "ABANDONED", finishedAt: now } });
  return stale[0]?.id ?? null;
}

// Whether a unit is due: the year end is on or after the activation date, the service's lead time has come, and it is not too old.
export function isDue(periodEnd: string, service: Service, today: string, rules: { activationDate: string; auditLeadDays: number; taxLeadDays: number }): boolean {
  if (!rules.activationDate || periodEnd < rules.activationDate) return false;
  if (periodEnd < addMonthsIso(today, -12)) return false;
  return addDays(periodEnd, -(service === "AUDIT" ? rules.auditLeadDays : rules.taxLeadDays)) <= today;
}

// `clientIds` limits a run to those companies: for a staged pilot, and for tests.
// `afterUnit` is a hook for tests: it runs after each unit, so a switch-off can be tried in the middle of a run.
export async function runRollover(options: { startedById?: string | null; now?: Date; clientIds?: string[]; afterUnit?: (done: number) => Promise<void> } = {}): Promise<RunResult> {
  const now = options.now ?? new Date();
  const today = todayInMyt(now);
  const settings = await getSettings();
  if (!settings.rolloverActivationDate) return { ok: false, error: "Automatic rollover is switched off. Nothing was opened." };
  const rulesOf = (values: typeof settings) => ({ activationDate: values.rolloverActivationDate, auditLeadDays: values.rolloverAuditLeadDays, taxLeadDays: values.rolloverTaxLeadDays });
  let rules = rulesOf(settings);

  // One run at a time: the advisory lock makes "is a run active?" and "start one" a single step.
  const started = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('rollover-run'))`;
    const recoveredRunId = await recoverStaleRuns(tx, now);
    const active = await tx.rolloverRun.findFirst({ where: { status: "RUNNING" }, select: { id: true } });
    if (active) return null;
    const run = await tx.rolloverRun.create({ data: { leaseUntil: new Date(now.getTime() + LEASE_MINUTES * 60_000), forDay: asDate(today), startedById: options.startedById ?? null, recoveredRunId } });
    return run;
  });
  if (!started) return { ok: false, error: "A rollover run is already in progress. Nothing was started." };
  const runId = started.id;

  const counts = { opened: 0, held: 0, skipped: 0, failed: 0 };
  let stopped = false;
  let done = 0;
  const candidates = (await rolloverCandidates(now)).flatMap((c) => c.missing.map((service) => ({ clientId: c.clientId, periodEnd: c.periodEnd, service }))).filter((u) => (!options.clientIds || options.clientIds.includes(u.clientId)) && isDue(u.periodEnd, u.service, today, rules));
  const ledger = await db.rolloverItem.findMany({ where: { clientId: { in: [...new Set(candidates.map((c) => c.clientId))] } }, select: { clientId: true, periodEnd: true, service: true, outcome: true } });
  const settled = new Set(ledger.filter((i) => ["OPENED", "ALREADY_OPEN", "SUPPRESSED"].includes(i.outcome)).map((i) => `${i.clientId}|${iso(i.periodEnd)}|${i.service}`));

  for (const unit of candidates) {
    // Switching rollover off takes effect at once, even in the middle of a run: the settings are read again before every unit, and again
    // inside the unit's own transaction. A change of start date or lead time also applies from the next unit.
    const fresh = await getSettings();
    if (!fresh.rolloverActivationDate) {
      stopped = true;
      break;
    }
    rules = rulesOf(fresh);
    if (!isDue(unit.periodEnd, unit.service, today, rules)) {
      counts.skipped += 1;
      continue;
    }
    if (settled.has(`${unit.clientId}|${unit.periodEnd}|${unit.service}`)) {
      counts.skipped += 1;
      continue;
    }
    // Keep the lease alive; stop at once if another run has taken over.
    const lease = await db.rolloverRun.updateMany({ where: { id: runId, status: "RUNNING" }, data: { leaseUntil: new Date(Date.now() + LEASE_MINUTES * 60_000) } });
    if (lease.count === 0) break;
    try {
      const outcome = await db.$transaction(async (tx) => activateUnit(tx, unit, runId, now));
      if (outcome === "STOPPED") {
        stopped = true;
        break;
      }
      counts[outcome === "OPENED" ? "opened" : outcome === "HELD" ? "held" : "skipped"] += 1;
    } catch (error) {
      if (error instanceof Held) {
        // Opening refused by the normal rules (nothing was written: the transaction rolled back). Held with the reason.
        await note(db, unit, "HELD", runId, { reason: error.message });
        counts.held += 1;
      } else if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        // Someone (a person, or another run) opened it between our check and our insert: exactly one job exists.
        await note(db, unit, "ALREADY_OPEN", runId, { reason: "Opened by someone else at the same moment." });
        counts.skipped += 1;
      } else {
        process.emitWarning(`Rollover unit failed. ${error}`);
        await note(db, unit, "FAILED", runId, { reason: "The system could not open this period. It will be tried again at the next run." });
        counts.failed += 1;
      }
    }
    done += 1;
    await options.afterUnit?.(done);
  }

  await db.$transaction(async (tx) => {
    await tx.rolloverRun.updateMany({ where: { id: runId, status: "RUNNING" }, data: { status: "COMPLETED", finishedAt: new Date(), ...counts } });
    await recordAudit(tx, { action: "ROLLOVER_RUN", actorId: options.startedById ?? null, entityType: "RolloverRun", entityId: runId, changes: { ...counts, recoveredRunId: started.recoveredRunId, ...(stopped ? { stopped: "rollover was switched off during the run" } : {}) } });
  });
  return { ok: true, run: { id: runId, ...counts, recoveredRunId: started.recoveredRunId, stopped } };
}

// One unit, in the caller's transaction. Exported so tests can prove the checks read the database inside the transaction.
export async function activateUnit(tx: Prisma.TransactionClient, unit: Unit, runId: string, now: Date): Promise<"OPENED" | "HELD" | "ALREADY_OPEN" | "STOPPED"> {
  await lockClient(tx, unit.clientId);
  // The switch is read inside this transaction under a share lock: a switch-off being saved waits for this unit to finish, and a unit
  // that starts after the switch-off commits sees it and does nothing.
  const [switchRow] = await tx.$queryRaw<{ on: boolean }[]>`SELECT COALESCE(NULLIF(values->>'rolloverActivationDate', ''), '') <> '' AS "on" FROM "FirmSettings" WHERE id = 'firm' FOR SHARE`;
  if (!switchRow?.on) return "STOPPED";
  const existing = await tx.rolloverItem.findUnique({ where: { clientId_periodEnd_service: { clientId: unit.clientId, periodEnd: asDate(unit.periodEnd), service: unit.service } }, select: { outcome: true } });
  if (existing && ["OPENED", "ALREADY_OPEN", "SUPPRESSED"].includes(existing.outcome)) return "ALREADY_OPEN";

  const check = await assessActivation(tx, unit.clientId, unit.periodEnd, now);
  if (check.alreadyOpen) {
    await note(tx, unit, "ALREADY_OPEN", runId, { reason: "The job was already open." });
    return "ALREADY_OPEN";
  }
  if (!check.ok || !check.openAs || !check.missing.includes(unit.service)) {
    await note(tx, unit, "HELD", runId, { reason: (check.problems.length ? check.problems : ["The period is no longer pending."]).join(" "), planId: check.plan?.id ?? null });
    return "HELD";
  }
  const client = await tx.client.findUnique({ where: { id: unit.clientId }, select: { entityType: true } });
  const team = check.plan ? { team: { seniorId: check.team.seniorId ?? "", assignedStaffIds: check.team.assignedStaffIds } } : {};
  const year = Number(unit.periodEnd.slice(0, 4));
  const result =
    unit.service === "AUDIT"
      ? await openAuditJobIn(tx, check.openAs, unit.clientId, { year, periodEnd: unit.periodEnd, ...team })
      : await openTaxJobIn(tx, check.openAs, unit.clientId, { form: mainFormFor(client!.entityType), year, periodEnd: unit.periodEnd, ...team });
  if (!result.ok) throw new Held("error" in result && result.error ? result.error : "The job could not be opened.");

  const job =
    unit.service === "AUDIT"
      ? await tx.auditJob.findFirst({ where: { clientId: unit.clientId, period: { endsOn: asDate(unit.periodEnd) } }, select: { id: true } })
      : await tx.taxJob.findFirst({ where: { clientId: unit.clientId, form: mainFormFor(client!.entityType), periodEnd: asDate(unit.periodEnd) }, select: { id: true } });
  if (check.plan) {
    await tx.jobPlan.update({ where: { id: check.plan.id }, data: { status: "ACTIVATED", activatedAt: new Date(), activatedRunId: runId } });
    await recordAudit(tx, { action: "JOB_PLAN_ACTIVATED", actorId: check.openAs.id, entityType: "Client", entityId: unit.clientId, changes: { planId: check.plan.id, periodEnd: unit.periodEnd, runId } });
  }
  await recordAudit(tx, { action: "ROLLOVER_OPENED", actorId: check.openAs.id, entityType: "Client", entityId: unit.clientId, changes: { periodEnd: unit.periodEnd, service: unit.service, source: check.plan ? "saved plan" : "standing team carried forward", runId, jobId: job?.id ?? null } });
  await note(tx, unit, "OPENED", runId, { planId: check.plan?.id ?? null, jobId: job?.id ?? null });
  return "OPENED";
}

// A Manager stops automatic opening for one year end (or restores it). Recorded in the ledger and the audit log.
export async function setRolloverSuppressed(actor: Actor, clientId: string, periodEnd: string, service: Service, suppressed: boolean): Promise<Result> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(periodEnd)) return { ok: false, error: "Choose a year end." };
  return db.$transaction(async (tx) => {
    await lockClient(tx, clientId);
    const me = await tx.staff.findUnique({ where: { id: actor.id }, select: { id: true, role: true, active: true } });
    if (!me?.active || !isManagerRole(me.role)) return { ok: false, error: "Only an active Manager can do this." };
    const client = await tx.client.findUnique({ where: { id: clientId }, select: { managerId: true, jointManagers: JOINT_NOW } });
    if (!client || !canPlanFor({ id: me.id, role: me.role }, client)) return { ok: false, error: "Only the company's Manager can do this." };
    const unit = { clientId, periodEnd, service };
    const existing = await tx.rolloverItem.findUnique({ where: { clientId_periodEnd_service: { clientId, periodEnd: asDate(periodEnd), service } }, select: { outcome: true } });
    if (existing?.outcome === "OPENED") return { ok: false, error: "This period was already opened by rollover." };
    if (suppressed) await note(tx, unit, "SUPPRESSED", null, { reason: `Switched off by the Manager.` });
    else if (existing?.outcome === "SUPPRESSED") await tx.rolloverItem.delete({ where: { clientId_periodEnd_service: { clientId, periodEnd: asDate(periodEnd), service } } });
    await recordAudit(tx, { action: "ROLLOVER_SUPPRESSED", actorId: me.id, entityType: "Client", entityId: clientId, changes: { periodEnd, service, suppressed } });
    return { ok: true, message: suppressed ? "Automatic opening is switched off for this year end. Open the job by hand when you are ready." : "Automatic opening is switched on again for this year end." };
  });
}

// For the screen: the latest runs, and what is held or failed with the reason.
export async function rolloverStatus() {
  const settings = await getSettings();
  const [runs, items] = await Promise.all([
    db.rolloverRun.findMany({ orderBy: { startedAt: "desc" }, take: 5 }),
    db.rolloverItem.findMany({ where: { outcome: { in: ["HELD", "FAILED", "SUPPRESSED"] } }, include: { client: { select: { name: true } } }, orderBy: [{ periodEnd: "asc" }], take: 200 }),
  ]);
  return {
    activationDate: settings.rolloverActivationDate || null,
    runs: runs.map((r) => ({ id: r.id, startedAt: r.startedAt.toISOString(), status: r.status, opened: r.opened, held: r.held, skipped: r.skipped, failed: r.failed, recovered: !!r.recoveredRunId })),
    items: items.map((i) => ({ id: i.id, clientId: i.clientId, clientName: i.client.name, periodEnd: iso(i.periodEnd), service: i.service, outcome: i.outcome, reason: i.reason, attempts: i.attempts })),
  };
}
