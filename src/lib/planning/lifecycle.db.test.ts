import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { createClient } from "@/lib/clients/service";
import { createAuditJob } from "@/lib/jobs/service";
import { createTaxJob } from "@/lib/tax/service";
import { assessActivation, markPlanReady, rolloverPreview, savePlan, withdrawPlan } from "@/lib/planning/plans";
import { activateUnit, recoverStaleRuns, runRollover, setRolloverSuppressed } from "@/lib/planning/run";
import { undoOpenedJob } from "@/lib/jobs/group-open";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, otherManager: Person, partner: Person, intake: Person, senior: Person, senior2: Person, junior: Person, master: Person;
async function staff(role: Role, name: string, extra: Record<string, unknown> = {}): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `LC-${id}`, name: `${name} ${id}`, email: `lc-${id}@example.com`, role, passwordHash: "x", ...extra } });
  return { id: row.id, role };
}
async function company(over: Record<string, unknown> = {}) {
  const made = await createClient(intake, {
    name: `LC Co ${tag()}`, entityType: "SDN_BHD", regNo: `LC${tag()}`, tin: "", fyeDay: "31", fyeMonth: "12", ownerId: manager.id, managerId: manager.id,
    partnerId: partner.id, seniorId: senior.id, assignedStaffIds: [junior.id], services: ["AUDIT", "TAX"], dormant: false, status: "ACTIVE", prepareFormEA: false, auditFirmId: "audit_firm_internal", signingPartnerIds: [partner.id], ...over,
  });
  expect(made).toMatchObject({ ok: true });
  return made.clientId!;
}
// 05/01/2027: FY2026 has just ended (current, unopened); FY2027 is ahead. 21/12/2026: FY2026 is ahead.
const NOW = new Date("2027-01-05T04:00:00Z");
const EARLY = new Date("2026-12-21T04:00:00Z");
const rowsOf = async (viewer: Person, clientId: string, when = NOW) => (await rolloverPreview(viewer, when)).rows.filter((r) => r.company.id === clientId);
const rowFor = async (viewer: Person, clientId: string, end: string, when = NOW) => (await rowsOf(viewer, clientId, when)).find((r) => r.periodEnd === end);
const save = (who: Person, clientId: string, end: string, seniorId: string, expectedPlanId = "", extra: Record<string, unknown> = {}) =>
  savePlan(who, clientId, { periodEnd: end, seniorId, assignedStaffIds: [], expectedPlanId, ...extra }, NOW);
const run = (ids: string[], when = NOW) => runRollover({ now: when, clientIds: ids });
const audits = (clientId: string) => db.auditJob.findMany({ where: { clientId }, select: { id: true, year: true, period: { select: { endsOn: true } } } });
const item = (clientId: string, end: string, service = "AUDIT") => db.rolloverItem.findUnique({ where: { clientId_periodEnd_service: { clientId, periodEnd: new Date(`${end}T00:00:00Z`), service } } });

let before: { id: string; values: Record<string, string | number | boolean>; updatedById: string } | null = null;
const setSettings = async (patch: Record<string, unknown>) => {
  const row = await db.firmSettings.findUnique({ where: { id: "firm" } });
  const values = { ...((row?.values as Record<string, string | number | boolean> | undefined) ?? {}), ...patch } as Record<string, string | number | boolean>;
  await db.firmSettings.upsert({ where: { id: "firm" }, create: { id: "firm", values, updatedById: master.id }, update: { values } });
};

beforeAll(async () => {
  manager = await staff("MANAGER", "LC Manager");
  otherManager = await staff("MANAGER", "LC Other Manager");
  partner = await staff("PARTNER", "LC Partner");
  master = await staff("MASTER_ADMIN", "LC Master");
  intake = await staff("AUDIT_ADMIN_ASSISTANT", "LC Intake");
  senior = await staff("SENIOR_1", "LC Senior");
  senior2 = await staff("SENIOR_1", "LC Senior Two");
  junior = await staff("JUNIOR_1", "LC Junior");
  const row = await db.firmSettings.findUnique({ where: { id: "firm" } });
  before = row ? { id: row.id, values: row.values as Record<string, string | number | boolean>, updatedById: row.updatedById } : null;
  await setSettings({ rolloverActivationDate: "2026-12-01", rolloverAuditLeadDays: 0, rolloverTaxLeadDays: 0, planningHorizonMonths: 18 });
});
afterAll(async () => {
  if (before) await db.firmSettings.update({ where: { id: "firm" }, data: { values: before.values } });
  else await db.firmSettings.deleteMany({ where: { id: "firm" } });
});

describe("opened means the real job exists for the financial period (database)", { timeout: 60000 }, () => {
  it("FP-02: a team record without a job does not hide the period; the job does, and only the job of the right service", async () => {
    const id = await company();
    const period = await db.financialPeriod.create({ data: { clientId: id, endsOn: new Date("2026-12-31T00:00:00Z"), basis: "CREATED" } });
    await db.periodTeam.create({ data: { periodId: period.id, origin: "OPENED", managerId: manager.id, seniorId: senior.id, jointManagerIds: [], assignedStaffIds: [] } });
    const stray = await rowFor(manager, id, "2026-12-31");
    expect(stray?.flags.map((f) => f.kind)).toContain("TEAM_WITHOUT_JOB");
    expect(stray?.missing).toEqual(["AUDIT"]);
    // The audit for that exact period opens it. A job for another year end does not.
    expect(await createAuditJob(manager, id, { year: 2025, periodEnd: "2025-12-31", team: { seniorId: senior.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    expect(await rowFor(manager, id, "2026-12-31")).toBeDefined();
    expect(await createAuditJob(manager, id, { year: 2026, periodEnd: "2026-12-31" })).toMatchObject({ ok: true });
    expect(await rowFor(manager, id, "2026-12-31")).toBeUndefined();
  });

  it("a tax-only company is opened by its main tax return, not by an audit-like record", async () => {
    const id = await company({ services: ["TAX"] });
    expect((await rowFor(manager, id, "2026-12-31"))?.missing).toEqual(["TAX"]);
    expect(await createTaxJob(manager, id, { form: "FORM_C", year: 2026, periodEnd: "2026-12-31", team: { seniorId: senior.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    expect(await rowFor(manager, id, "2026-12-31")).toBeUndefined();
  });
});

describe("historical exceptions (database)", { timeout: 60000 }, () => {
  it("PL-04: a known unopened period older than 36 months stays listed for review, cannot be planned, and nothing is invented", async () => {
    const id = await company();
    await db.client.update({ where: { id }, data: { incorporationDate: new Date("2015-02-01T00:00:00Z") } });
    await db.financialPeriod.create({ data: { clientId: id, endsOn: new Date("2019-12-31T00:00:00Z"), basis: "CREATED" } });
    const rows = await rowsOf(manager, id);
    const exceptions = rows.filter((r) => r.bucket === "EXCEPTION");
    expect(exceptions.map((r) => r.periodEnd)).toEqual(["2019-12-31"]);
    expect(exceptions[0]).toMatchObject({ source: "REVIEW_ONLY", proposed: null, needsDecision: true });
    // 2020 and 2021 are older than 36 months and not on record: not listed.
    expect(rows.map((r) => r.periodEnd)).not.toContain("2020-12-31");
    expect(await save(manager, id, "2019-12-31", senior.id)).toMatchObject({ ok: false });
    // It is never opened automatically.
    await run([id]);
    expect(await audits(id)).toHaveLength(1);
    expect((await audits(id))[0].period?.endsOn.toISOString().slice(0, 10)).toBe("2026-12-31");
  });
});

describe("withdrawal shows and revalidates the replacement (database)", { timeout: 60000 }, () => {
  it("refuses when what would take over has changed, and warns when the replacement is not eligible", async () => {
    const id = await company();
    await save(manager, id, "2026-12-31", senior2.id);
    const plan = (await rowFor(manager, id, "2026-12-31"))!.plan!;
    // The screen showed the standing team taking over; someone then made an earlier plan impossible to compare: change the standing team.
    const shown = `standing:${senior.id}:${junior.id}`;
    await db.client.update({ where: { id }, data: { seniorId: senior2.id } });
    expect(await withdrawPlan(manager, plan.id, shown)).toMatchObject({ ok: false, error: expect.stringContaining("has changed since you opened this page") });
    await db.client.update({ where: { id }, data: { seniorId: senior.id } });
    // The standing person in charge leaves before the Manager confirms: withdrawal goes ahead but says so.
    await db.staff.update({ where: { id: senior.id }, data: { lastDay: new Date("2027-03-31T00:00:00Z") } });
    const done = await withdrawPlan(manager, plan.id, shown);
    await db.staff.update({ where: { id: senior.id }, data: { lastDay: null } });
    expect(done).toMatchObject({ ok: true, message: expect.stringContaining("is leaving on 31/03/2027") });
    expect(done.ok && done.message).toContain("The period will need a decision");
  });
});

describe("plan lifecycle (database)", { timeout: 60000 }, () => {
  it("PL-02: a draft is never used; marking it ready is checked again; the newest plan is the only one that can be marked", async () => {
    const id = await company();
    expect(await save(manager, id, "2026-12-31", senior2.id, "", { status: "DRAFT" })).toMatchObject({ ok: true, message: expect.stringContaining("A draft is never used") });
    const row = (await rowFor(manager, id, "2026-12-31"))!;
    expect(row).toMatchObject({ source: "DRAFT_PLAN", needsDecision: true });
    const check = await assessActivation(db, id, "2026-12-31", NOW);
    expect(check.ok).toBe(false);
    expect(check.problems.join(" ")).toContain("still a draft");
    // Others cannot mark it ready.
    expect(await markPlanReady(otherManager, row.plan!.id)).toMatchObject({ ok: false });
    expect(await markPlanReady(partner, row.plan!.id)).toMatchObject({ ok: false });
    // The person it names leaves before it is made ready.
    await db.staff.update({ where: { id: senior2.id }, data: { lastDay: new Date("2027-02-28T00:00:00Z") } });
    expect(await markPlanReady(manager, row.plan!.id)).toMatchObject({ ok: false, error: expect.stringContaining("leaving on") });
    await db.staff.update({ where: { id: senior2.id }, data: { lastDay: null } });
    expect(await markPlanReady(manager, row.plan!.id)).toMatchObject({ ok: true });
    expect(await rowFor(manager, id, "2026-12-31")).toMatchObject({ source: "PLAN", needsDecision: false });
    expect(await db.auditLog.count({ where: { entityId: id, action: "JOB_PLAN_READY" } })).toBe(1);
  });
});

describe("automatic rollover, sandbox (database)", { timeout: 120000 }, () => {
  it("RO-01: is OFF with no date, and does nothing", async () => {
    const id = await company();
    await setSettings({ rolloverActivationDate: "" });
    expect(await run([id])).toMatchObject({ ok: false, error: expect.stringContaining("switched off") });
    await setSettings({ rolloverActivationDate: "2026-12-01" });
    expect(await audits(id)).toHaveLength(0);
    expect(await db.rolloverItem.count({ where: { clientId: id } })).toBe(0);
  });

  it("RO-01: with no plan, carries the standing team forward: one job, the team recorded, the ledger and audit written", async () => {
    const id = await company();
    const result = await run([id]);
    expect(result).toMatchObject({ ok: true, run: { opened: 1, held: 0, failed: 0 } });
    const jobs = await audits(id);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].period?.endsOn.toISOString().slice(0, 10)).toBe("2026-12-31");
    const team = await db.periodTeam.findFirstOrThrow({ where: { period: { clientId: id, endsOn: new Date("2026-12-31T00:00:00Z") } } });
    expect(team).toMatchObject({ origin: "OPENED", seniorId: senior.id, managerId: manager.id });
    expect(await item(id, "2026-12-31")).toMatchObject({ outcome: "OPENED", jobId: jobs[0].id });
    expect(await db.auditLog.count({ where: { entityId: id, action: "ROLLOVER_OPENED" } })).toBe(1);
    // Standing team untouched.
    expect(await db.client.findUniqueOrThrow({ where: { id }, select: { seniorId: true } })).toEqual({ seniorId: senior.id });
  });

  it("RO-02: a second run opens nothing and creates no duplicate; the ledger is the reason", async () => {
    const id = await company();
    await run([id]);
    const again = await run([id]);
    expect(again).toMatchObject({ ok: true });
    expect(await audits(id)).toHaveLength(1);
    expect(await db.periodTeam.count({ where: { period: { clientId: id } } })).toBe(1);
  });

  it("PL-02: a ready plan is used and becomes ACTIVATED; the plan's team is recorded; older plans stay as history", async () => {
    const id = await company();
    await save(manager, id, "2026-12-31", senior2.id);
    await run([id]);
    const plan = await db.jobPlan.findFirstOrThrow({ where: { clientId: id } });
    expect(plan).toMatchObject({ status: "ACTIVATED", activatedRunId: expect.any(String) });
    const team = await db.periodTeam.findFirstOrThrow({ where: { period: { clientId: id } }, orderBy: { recordedAt: "desc" } });
    expect(team.seniorId).toBe(senior2.id);
    expect(await db.auditLog.count({ where: { entityId: id, action: "JOB_PLAN_ACTIVATED" } })).toBe(1);
    expect(await item(id, "2026-12-31")).toMatchObject({ outcome: "OPENED", planId: plan.id });
    // The activated plan is no longer shown as live.
    expect(await db.jobPlan.count({ where: { clientId: id, status: { not: "ACTIVATED" } } })).toBe(0);
  });

  it("holds, never opens, and states why: draft, leaver, no active Manager, ineligible company", async () => {
    const draft = await company();
    await save(manager, draft, "2026-12-31", senior2.id, "", { status: "DRAFT" });
    const leaver = await company();
    const going = await staff("SENIOR_1", "LC Leaver", { lastDay: new Date("2027-03-31T00:00:00Z") });
    await db.client.update({ where: { id: leaver }, data: { seniorId: going.id } });
    const noManager = await company();
    const gone = await staff("MANAGER", "LC Gone Manager");
    await db.client.update({ where: { id: noManager }, data: { managerId: gone.id } });
    await db.staff.update({ where: { id: gone.id }, data: { active: false } });
    const inactive = await company();
    await db.client.update({ where: { id: inactive }, data: { status: "INACTIVE" } });

    const result = await run([draft, leaver, noManager, inactive]);
    expect(result).toMatchObject({ ok: true, run: { opened: 0, held: 3 } });
    for (const id of [draft, leaver, noManager, inactive]) expect(await audits(id)).toHaveLength(0);
    expect((await item(draft, "2026-12-31"))?.reason).toContain("draft");
    expect((await item(leaver, "2026-12-31"))?.reason).toContain("leaving on");
    expect((await item(noManager, "2026-12-31"))?.reason).toContain("no active Manager");
    expect(await item(inactive, "2026-12-31")).toBeNull();
    // Fixed, then the next run opens it and counts the attempt.
    await db.client.update({ where: { id: leaver }, data: { seniorId: senior.id } });
    expect(await run([leaver])).toMatchObject({ ok: true, run: { opened: 1 } });
    expect(await item(leaver, "2026-12-31")).toMatchObject({ outcome: "OPENED", attempts: 2 });
  });

  it("revalidates INSIDE the activation transaction: a plan author demoted after the list was read is not used", async () => {
    const id = await company();
    const temp = await staff("MANAGER", "LC Temp Manager");
    await db.client.update({ where: { id }, data: { managerId: temp.id } });
    await save(temp, id, "2026-12-31", senior2.id);
    const runRow = await db.rolloverRun.create({ data: { leaseUntil: new Date(Date.now() + 60_000), forDay: new Date("2027-01-05T00:00:00Z"), status: "COMPLETED", finishedAt: new Date() } });
    // The list was read while temp was a Manager; now they are demoted, before the unit is activated.
    await db.staff.update({ where: { id: temp.id }, data: { role: "SENIOR_1" } });
    const outcome = await db.$transaction((tx) => activateUnit(tx, { clientId: id, periodEnd: "2026-12-31", service: "AUDIT" }, runRow.id, NOW));
    expect(outcome).toBe("HELD");
    expect(await audits(id)).toHaveLength(0);
    expect((await item(id, "2026-12-31"))?.reason).toContain("active Manager");
    expect(await db.jobPlan.findFirstOrThrow({ where: { clientId: id } })).toMatchObject({ status: "READY" });
  });

  it("per service and date: opens only from the activation date, and the lead time decides when", async () => {
    const early = await company();
    await setSettings({ rolloverActivationDate: "2027-01-01" });
    expect(await run([early], EARLY)).toMatchObject({ ok: true, run: { opened: 0 } });
    // FY2026 ends 31/12/2026, before the 2027 activation date: never opened, however late.
    expect(await run([early])).toMatchObject({ ok: true, run: { opened: 0 } });
    expect(await audits(early)).toHaveLength(0);
    await setSettings({ rolloverActivationDate: "2026-12-01", rolloverAuditLeadDays: 30 });
    // 30 days before the year end, on 21/12/2026 it is due.
    expect(await run([early], EARLY)).toMatchObject({ ok: true, run: { opened: 1 } });
    await setSettings({ rolloverAuditLeadDays: 0 });
  });

  it("old periods are never opened automatically, only the review list shows them", async () => {
    const id = await company();
    await db.financialPeriod.create({ data: { clientId: id, endsOn: new Date("2024-12-31T00:00:00Z"), basis: "CREATED" } });
    await db.client.update({ where: { id }, data: { incorporationDate: new Date("2020-01-01T00:00:00Z") } });
    await run([id]);
    const ends = (await audits(id)).map((a) => a.period?.endsOn.toISOString().slice(0, 10));
    expect(ends).toEqual(["2026-12-31"]);
  });

  it("a Manager can switch automatic opening off for one year end, and on again; others cannot", async () => {
    const id = await company();
    expect(await setRolloverSuppressed(otherManager, id, "2026-12-31", "AUDIT", true)).toMatchObject({ ok: false });
    expect(await setRolloverSuppressed(partner, id, "2026-12-31", "AUDIT", true)).toMatchObject({ ok: false });
    expect(await setRolloverSuppressed(manager, id, "2026-12-31", "AUDIT", true)).toMatchObject({ ok: true });
    await run([id]);
    expect(await audits(id)).toHaveLength(0);
    expect(await item(id, "2026-12-31")).toMatchObject({ outcome: "SUPPRESSED" });
    expect(await setRolloverSuppressed(manager, id, "2026-12-31", "AUDIT", false)).toMatchObject({ ok: true });
    await run([id]);
    expect(await audits(id)).toHaveLength(1);
    // Once opened, the ledger entry cannot be suppressed.
    expect(await setRolloverSuppressed(manager, id, "2026-12-31", "AUDIT", true)).toMatchObject({ ok: false });
  });

  it("RO-02: a job a Manager opened by hand first is left alone; rollover records it as already open", async () => {
    const id = await company();
    expect(await createAuditJob(manager, id, { year: 2026, periodEnd: "2026-12-31", team: { seniorId: senior2.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    expect(await run([id])).toMatchObject({ ok: true, run: { opened: 0 } });
    expect(await audits(id)).toHaveLength(1);
    expect(await db.periodTeam.findFirstOrThrow({ where: { period: { clientId: id } } })).toMatchObject({ seniorId: senior2.id });
  });
});

describe("concurrency, recovery and duplicate prevention (database)", { timeout: 120000 }, () => {
  it("RO-02: two units activated at the very same moment open exactly one job", async () => {
    const id = await company();
    const runRow = await db.rolloverRun.create({ data: { leaseUntil: new Date(Date.now() + 60_000), forDay: new Date("2027-01-05T00:00:00Z"), status: "COMPLETED", finishedAt: new Date() } });
    const unit = { clientId: id, periodEnd: "2026-12-31", service: "AUDIT" as const };
    const results = await Promise.allSettled([db.$transaction((tx) => activateUnit(tx, unit, runRow.id, NOW)), db.$transaction((tx) => activateUnit(tx, unit, runRow.id, NOW))]);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    const outcomes = results.map((r) => (r as PromiseFulfilledResult<string>).value).sort();
    expect(outcomes).toEqual(["ALREADY_OPEN", "OPENED"]);
    expect(await audits(id)).toHaveLength(1);
    expect(await db.periodTeam.count({ where: { period: { clientId: id } } })).toBe(1);
  });

  it("RO-02: two simultaneous runs and a manual opening create exactly one job, one team record and one activated plan", async () => {
    const ids = await Promise.all([company(), company(), company()]);
    for (const id of ids) await save(manager, id, "2026-12-31", senior2.id);
    const outcomes = await Promise.all([run(ids), run(ids), createAuditJob(manager, ids[0], { year: 2026, periodEnd: "2026-12-31" })]);
    expect(outcomes.some((o) => o.ok)).toBe(true);
    for (const id of ids) {
      expect(await audits(id)).toHaveLength(1);
      expect(await db.periodTeam.count({ where: { period: { clientId: id } } })).toBe(1);
      expect(await db.rolloverItem.count({ where: { clientId: id } })).toBeLessThanOrEqual(1);
      expect(await db.jobPlan.count({ where: { clientId: id, status: "ACTIVATED" } })).toBeLessThanOrEqual(1);
    }
    // No run is left holding a lease, and the ledger holds at most one entry per period.
    expect(await db.rolloverRun.count({ where: { status: "RUNNING" } })).toBe(0);
  });

  it("a run refuses to start while another holds its lease", async () => {
    const live = await db.rolloverRun.create({ data: { leaseUntil: new Date(NOW.getTime() + 10 * 60_000), forDay: new Date("2027-01-05T00:00:00Z") } });
    try {
      expect(await run([])).toMatchObject({ ok: false, error: expect.stringContaining("already in progress") });
    } finally {
      await db.rolloverRun.update({ where: { id: live.id }, data: { status: "ABANDONED", finishedAt: new Date() } });
    }
  });

  it("restart recovery: an interrupted run is marked ABANDONED, the next run carries on, and nothing is opened twice", async () => {
    const [a, b] = await Promise.all([company(), company()]);
    // First run handled company A, then the server stopped: its lease has run out, and it never finished.
    expect(await run([a])).toMatchObject({ ok: true, run: { opened: 1 } });
    const stale = await db.rolloverRun.create({ data: { leaseUntil: new Date(NOW.getTime() - 60_000), forDay: new Date("2027-01-05T00:00:00Z") } });
    const next = await runRollover({ now: NOW, clientIds: [a, b] });
    expect(next).toMatchObject({ ok: true, run: { opened: 1, recoveredRunId: stale.id } });
    expect(await db.rolloverRun.findUniqueOrThrow({ where: { id: stale.id } })).toMatchObject({ status: "ABANDONED" });
    expect(await audits(a)).toHaveLength(1);
    expect(await audits(b)).toHaveLength(1);
    expect(await db.rolloverRun.count({ where: { status: "RUNNING" } })).toBe(0);
    expect(await db.$transaction((tx) => recoverStaleRuns(tx, NOW))).toBeNull();
  });

  it("RO-04: a job a Manager undoes the same day is not silently reopened by the next run; the ledger remembers it", async () => {
    const id = await company();
    await run([id]);
    const job = (await audits(id))[0];
    // Rollover opened it as the company's Manager, so that Manager can undo it today (nothing has been done on it).
    // (The job record is stamped with the real clock, so Undo is asked at the real "today".)
    const undone = await undoOpenedJob(manager, "audit", job.id);
    expect(undone).toMatchObject({ ok: true });
    expect(await audits(id)).toHaveLength(0);
    expect(await run([id])).toMatchObject({ ok: true, run: { opened: 0 } });
    expect(await audits(id)).toHaveLength(0);
    expect((await item(id, "2026-12-31"))?.outcome).toBe("OPENED");
  });

  it("FP-03/04: older unfinished periods keep their recorded team when rollover opens the next period with a plan", async () => {
    const id = await company();
    expect(await createAuditJob(manager, id, { year: 2025, periodEnd: "2025-12-31", team: { seniorId: senior.id, assignedStaffIds: [junior.id] } })).toMatchObject({ ok: true });
    await save(manager, id, "2026-12-31", senior2.id);
    await run([id]);
    const teams = await db.periodTeam.findMany({ where: { period: { clientId: id } }, include: { period: { select: { endsOn: true } } }, orderBy: { recordedAt: "asc" } });
    const of = (end: string) => teams.filter((t) => t.period.endsOn.toISOString().slice(0, 10) === end).at(-1);
    expect(of("2025-12-31")?.seniorId).toBe(senior.id);
    expect(of("2026-12-31")?.seniorId).toBe(senior2.id);
  });
});

describe("switching rollover off stops further openings (database)", { timeout: 120000 }, () => {
  it("RO-01: switched off in the middle of a run, no further period is opened and the run says it stopped", async () => {
    const ids = await Promise.all([company(), company(), company(), company()]);
    let switched = false;
    const result = await runRollover({
      now: NOW,
      clientIds: ids,
      afterUnit: async (done) => {
        if (done === 1) {
          await setSettings({ rolloverActivationDate: "" });
          switched = true;
        }
      },
    });
    await setSettings({ rolloverActivationDate: "2026-12-01" });
    expect(switched).toBe(true);
    expect(result).toMatchObject({ ok: true, run: { opened: 1, stopped: true } });
    const total = (await Promise.all(ids.map(async (id) => (await audits(id)).length))).reduce((a, b) => a + b, 0);
    expect(total).toBe(1);
    expect(await db.rolloverRun.count({ where: { status: "RUNNING" } })).toBe(0);
    // Switched back on, the next run carries on with the rest, once each.
    expect(await runRollover({ now: NOW, clientIds: ids })).toMatchObject({ ok: true, run: { opened: 3 } });
  });

  it("RO-01: a unit that starts after the switch-off does nothing, even if the list was read while it was on", async () => {
    const id = await company();
    const runRow = await db.rolloverRun.create({ data: { leaseUntil: new Date(NOW.getTime() + 60_000), forDay: new Date("2027-01-05T00:00:00Z"), status: "COMPLETED", finishedAt: new Date() } });
    await setSettings({ rolloverActivationDate: "" });
    const outcome = await db.$transaction((tx) => activateUnit(tx, { clientId: id, periodEnd: "2026-12-31", service: "AUDIT" }, runRow.id, NOW));
    await setSettings({ rolloverActivationDate: "2026-12-01" });
    expect(outcome).toBe("STOPPED");
    expect(await audits(id)).toHaveLength(0);
    expect(await item(id, "2026-12-31")).toBeNull();
  });

  it("RO-01: a switch-off saved while a unit is in flight waits for that unit, and nothing opens afterwards", async () => {
    const ids = await Promise.all([company(), company()]);
    const inflight = runRollover({ now: NOW, clientIds: ids });
    // Saved at the same moment as the run; whichever order, no unit opens after the switch-off is committed.
    const off = setSettings({ rolloverActivationDate: "" });
    await Promise.all([inflight, off]);
    const countAtOff = (await Promise.all(ids.map(async (id) => (await audits(id)).length))).reduce((a, b) => a + b, 0);
    await runRollover({ now: NOW, clientIds: ids }).catch(() => undefined);
    const countAfter = (await Promise.all(ids.map(async (id) => (await audits(id)).length))).reduce((a, b) => a + b, 0);
    await setSettings({ rolloverActivationDate: "2026-12-01" });
    expect(countAfter).toBe(countAtOff);
    expect(countAfter).toBeLessThanOrEqual(2);
  });
});

describe("manual opening meets a Ready plan (database)", { timeout: 60000 }, () => {
  it("Keep-current opening uses the READY plan's team and marks the plan used; rollover then finds nothing left to do", async () => {
    const { openJobs } = await import("@/lib/jobs/open");
    const id = await company();
    expect(await save(manager, id, "2026-12-31", senior2.id)).toMatchObject({ ok: true });
    const result = await openJobs(manager, id, { year: 2026, periodEnd: "2026-12-31", audit: true, forms: [] });
    expect(result).toMatchObject({ ok: true });
    const team = await db.periodTeam.findFirstOrThrow({ where: { period: { clientId: id } }, orderBy: { recordedAt: "desc" } });
    expect(team.seniorId).toBe(senior2.id);
    const plan = await db.jobPlan.findFirstOrThrow({ where: { clientId: id } });
    expect(plan.status).toBe("ACTIVATED");
    expect(await db.auditLog.count({ where: { action: "JOB_PLAN_ACTIVATED", entityId: id } })).toBe(1);
    await setSettings({ rolloverActivationDate: "2026-01-01" });
    const r = await run([id]);
    expect(r).toMatchObject({ ok: true });
    expect(await audits(id)).toHaveLength(1);
    expect(await db.rolloverItem.count({ where: { clientId: id, outcome: "OPENED" } })).toBe(0);
  });

  it("a Manager's own choice wins over the plan, and the plan is still marked used; a DRAFT plan is never used or marked", async () => {
    const { openJobs } = await import("@/lib/jobs/open");
    const a = await company();
    expect(await save(manager, a, "2026-12-31", senior2.id)).toMatchObject({ ok: true });
    expect(await openJobs(manager, a, { year: 2026, periodEnd: "2026-12-31", audit: true, forms: [], team: { seniorId: junior.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    expect((await db.periodTeam.findFirstOrThrow({ where: { period: { clientId: a } }, orderBy: { recordedAt: "desc" } })).seniorId).toBe(junior.id);
    expect((await db.jobPlan.findFirstOrThrow({ where: { clientId: a } })).status).toBe("ACTIVATED");
    const b = await company();
    expect(await save(manager, b, "2026-12-31", senior2.id, "", { status: "DRAFT" })).toMatchObject({ ok: true });
    expect(await openJobs(manager, b, { year: 2026, periodEnd: "2026-12-31", audit: true, forms: [] })).toMatchObject({ ok: true });
    expect((await db.periodTeam.findFirstOrThrow({ where: { period: { clientId: b } }, orderBy: { recordedAt: "desc" } })).seniorId).toBe(senior.id);
    expect((await db.jobPlan.findFirstOrThrow({ where: { clientId: b } })).status).toBe("DRAFT");
  });

  it("a plan naming someone who has since left is not used: the standing team applies, the job still opens, the plan is marked used", async () => {
    const { openJobs } = await import("@/lib/jobs/open");
    const gone = await staff("SENIOR_1", "LC Later Gone");
    const id = await company();
    expect(await save(manager, id, "2026-12-31", gone.id)).toMatchObject({ ok: true });
    await db.staff.update({ where: { id: gone.id }, data: { active: false } });
    expect(await openJobs(manager, id, { year: 2026, periodEnd: "2026-12-31", audit: true, forms: [] })).toMatchObject({ ok: true });
    expect((await db.periodTeam.findFirstOrThrow({ where: { period: { clientId: id } }, orderBy: { recordedAt: "desc" } })).seniorId).toBe(senior.id);
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "JOB_PLAN_ACTIVATED", entityId: id } })).changes).toMatchObject({ manual: true, planTeamUsed: false });
  });
});

describe("daily scheduler runs rollover (sandbox, database)", { timeout: 120000 }, () => {
  it("OFF: the daily tasks open nothing, start no run and report no rollover", async () => {
    const { runDailyTasks } = await import("@/lib/daily/tasks");
    await setSettings({ dailyBackup: false, rolloverActivationDate: "" });
    const id = await company();
    expect(await save(manager, id, "2026-12-31", senior2.id)).toMatchObject({ ok: true });
    const runsBefore = await db.rolloverRun.count();
    const off = await runDailyTasks();
    expect(off.rollover).toBeNull();
    expect(await audits(id)).toHaveLength(0);
    expect(await db.rolloverRun.count()).toBe(runsBefore);
    await setSettings({ rolloverActivationDate: "" });
  });
});
