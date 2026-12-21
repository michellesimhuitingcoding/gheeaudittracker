import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { createClient } from "@/lib/clients/service";
import { createAuditJob } from "@/lib/jobs/service";
import { canViewPlans, firmPlannedLoad, revalidateForActivation, rolloverPreview, savePlan, withdrawPlan } from "@/lib/planning/plans";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, otherManager: Person, partner: Person, master: Person, intake: Person, senior: Person, senior2: Person, senior3: Person, junior: Person, leaver: Person;
async function staff(role: Role, name: string, extra: Record<string, unknown> = {}): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `JP-${id}`, name: `${name} ${id}`, email: `jp-${id}@example.com`, role, passwordHash: "x", ...extra } });
  return { id: row.id, role };
}
async function company(over: Record<string, unknown> = {}) {
  const made = await createClient(intake, {
    name: `JP Co ${tag()}`, entityType: "SDN_BHD", regNo: `JP${tag()}`, tin: "", fyeDay: "31", fyeMonth: "12", ownerId: manager.id, managerId: manager.id,
    partnerId: partner.id, seniorId: senior.id, assignedStaffIds: [junior.id], services: ["AUDIT", "TAX"], dormant: false, status: "ACTIVE", prepareFormEA: false, auditFirmId: "audit_firm_internal", signingPartnerIds: [partner.id], ...over,
  });
  expect(made).toMatchObject({ ok: true });
  return made.clientId!;
}
const NOW = new Date("2026-12-21T04:00:00Z");
const at = (iso: string) => new Date(`${iso}T04:00:00Z`);
const snapshot = async (clientId: string) => ({
  client: await db.client.findUniqueOrThrow({ where: { id: clientId }, select: { seniorId: true, managerId: true, updatedAt: true } }),
  assigned: await db.clientAssignedStaff.findMany({ where: { clientId }, select: { staffId: true, retainedForPeriodId: true }, orderBy: { staffId: "asc" } }),
  jobs: await db.auditJob.count({ where: { clientId } }),
  tax: await db.taxJob.count({ where: { clientId } }),
  periods: await db.financialPeriod.count({ where: { clientId } }),
  teams: await db.periodTeam.count({ where: { period: { clientId } } }),
});
const rows = async (viewer: Person, clientId: string, when = NOW) => (await rolloverPreview(viewer, when)).rows.filter((r) => r.company.id === clientId);
const rowFor = async (viewer: Person, clientId: string, periodEnd: string, when = NOW) => (await rows(viewer, clientId, when)).find((r) => r.periodEnd === periodEnd);
const save = (who: Person, clientId: string, periodEnd: string, seniorId: string, expectedPlanId = "", extra: Record<string, unknown> = {}) =>
  savePlan(who, clientId, { periodEnd, seniorId, assignedStaffIds: [], expectedPlanId, ...extra }, NOW);

beforeAll(async () => {
  manager = await staff("MANAGER", "JP Manager");
  otherManager = await staff("MANAGER", "JP Other Manager");
  partner = await staff("PARTNER", "JP Partner");
  master = await staff("MASTER_ADMIN", "JP Master");
  intake = await staff("AUDIT_ADMIN_ASSISTANT", "JP Intake");
  senior = await staff("SENIOR_1", "JP Senior");
  senior2 = await staff("SENIOR_2", "JP Senior Two");
  senior3 = await staff("SENIOR_1", "JP Senior Three");
  junior = await staff("JUNIOR_1", "JP Junior");
  leaver = await staff("SENIOR_1", "JP Leaver", { lastDay: new Date("2027-01-31T00:00:00Z") });
});

describe("saved plans change nothing live (database)", { timeout: 60000 }, () => {
  it("PL-02: saves a plan for a future year end; no live team, job, access, period or period team changes", async () => {
    const id = await company();
    expect(await createAuditJob(manager, id, { year: 2025, team: { seniorId: senior.id, assignedStaffIds: [junior.id] } })).toMatchObject({ ok: true });
    const before = await snapshot(id);
    expect((await rows(manager, id)).map((r) => [r.periodEnd, r.bucket])).toEqual([["2026-12-31", "FUTURE"], ["2027-12-31", "FUTURE"]]);
    expect(await save(manager, id, "2026-12-31", senior2.id)).toMatchObject({ ok: true });
    expect(await snapshot(id)).toEqual(before);
    expect(await rowFor(manager, id, "2026-12-31")).toMatchObject({ source: "PLAN", proposed: { seniorId: senior2.id } });
    expect(await rowFor(manager, id, "2027-12-31")).toMatchObject({ source: "CARRY_FORWARD", proposed: { seniorId: senior.id } });
    expect(await db.auditLog.count({ where: { entityId: id, action: "JOB_PLAN_SAVED", actorId: manager.id } })).toBe(1);
  });

  it("RO-01: viewing the preview creates no job, period, team record or plan", async () => {
    const id = await company();
    const before = await snapshot(id);
    await rolloverPreview(manager, NOW);
    expect(await snapshot(id)).toEqual(before);
    expect(await db.jobPlan.count({ where: { clientId: id } })).toBe(0);
  });

  it("FP-02: a recorded historical team is never overwritten by a plan for a later period", async () => {
    const id = await company();
    expect(await createAuditJob(manager, id, { year: 2025, team: { seniorId: senior.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    const recorded = await db.periodTeam.findMany({ where: { period: { clientId: id } } });
    await save(manager, id, "2026-12-31", senior2.id);
    expect(await db.periodTeam.findMany({ where: { period: { clientId: id } } })).toEqual(recorded);
    expect((await rowFor(manager, id, "2026-12-31"))!.olderUnfinished).toEqual(["2025-12-31"]);
  });
});

describe("stale versions and concurrency (database)", { timeout: 60000 }, () => {
  it("two simultaneous first saves create exactly one plan; the other is told someone else saved", async () => {
    const id = await company();
    const results = await Promise.all([save(manager, id, "2026-12-31", senior2.id), save(manager, id, "2026-12-31", senior3.id)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ error: expect.stringContaining("Someone else saved a plan") });
    expect(await db.jobPlan.count({ where: { clientId: id } })).toBe(1);
  });

  it("a save made on an out-of-date screen is refused; a save on the current plan supersedes it and keeps the old version", async () => {
    const id = await company();
    await save(manager, id, "2026-12-31", senior2.id);
    const first = (await rowFor(manager, id, "2026-12-31"))!.plan!;
    expect(await save(manager, id, "2026-12-31", senior3.id, "")).toMatchObject({ ok: false });
    expect(await save(manager, id, "2026-12-31", senior3.id, "not-the-plan")).toMatchObject({ ok: false });
    expect(await save(manager, id, "2026-12-31", senior3.id, first.id)).toMatchObject({ ok: true });
    expect(await save(manager, id, "2026-12-31", senior.id, first.id)).toMatchObject({ ok: false, error: expect.stringContaining("Someone else saved") });
    expect(await db.jobPlan.count({ where: { clientId: id } })).toBe(2);
    expect((await rowFor(manager, id, "2026-12-31"))!.plan!.seniorId).toBe(senior3.id);
  });

  it("a plan withdrawn by someone else while the screen was open cannot be silently re-saved over", async () => {
    const id = await company();
    await save(manager, id, "2026-12-31", senior2.id);
    const plan = (await rowFor(manager, id, "2026-12-31"))!.plan!;
    expect(await withdrawPlan(manager, plan.id)).toMatchObject({ ok: true });
    expect(await save(manager, id, "2026-12-31", senior3.id, plan.id)).toMatchObject({ ok: false, error: expect.stringContaining("withdrawn") });
  });

  it("withdrawal says an earlier plan becomes effective, or that the standing team will be carried forward", async () => {
    const id = await company();
    await save(manager, id, "2026-12-31", senior2.id);
    const first = (await rowFor(manager, id, "2026-12-31"))!.plan!;
    await new Promise((resolve) => setTimeout(resolve, 15));
    await save(manager, id, "2026-12-31", senior3.id, first.id);
    const second = (await rowFor(manager, id, "2026-12-31"))!.plan!;
    expect((await rowFor(manager, id, "2026-12-31"))!.fallback?.id).toBe(first.id);
    // An older version cannot be withdrawn by id: only the current plan can.
    expect(await withdrawPlan(manager, first.id)).toMatchObject({ ok: false, error: expect.stringContaining("newer plan") });
    const withdrawn = await withdrawPlan(manager, second.id);
    expect(withdrawn).toMatchObject({ ok: true, message: expect.stringContaining("earlier plan saved by") });
    expect(await rowFor(manager, id, "2026-12-31")).toMatchObject({ source: "PLAN", proposed: { seniorId: senior2.id } });
    const last = await withdrawPlan(manager, first.id);
    expect(last).toMatchObject({ ok: true, message: expect.stringContaining("The company's standing team is now effective") });
    expect(await rowFor(manager, id, "2026-12-31")).toMatchObject({ source: "CARRY_FORWARD", proposed: { seniorId: senior.id } });
    // Already withdrawn: refused, not repeated.
    expect(await withdrawPlan(manager, first.id)).toMatchObject({ ok: false, error: expect.stringContaining("already withdrawn") });
    expect(await db.jobPlan.count({ where: { clientId: id } })).toBe(2);
  });

  it("two simultaneous withdrawals of the same plan: one succeeds, one is refused", async () => {
    const id = await company();
    await save(manager, id, "2026-12-31", senior2.id);
    const plan = (await rowFor(manager, id, "2026-12-31"))!.plan!;
    const results = await Promise.all([withdrawPlan(manager, plan.id), withdrawPlan(manager, plan.id)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await db.auditLog.count({ where: { entityId: id, action: "JOB_PLAN_WITHDRAWN" } })).toBe(1);
  });
});

describe("the server checks again on every save (database)", { timeout: 60000 }, () => {
  it("only the company's own current Manager saves or withdraws; Partner and Master Admin read only", async () => {
    const id = await company();
    for (const who of [otherManager, partner, master, senior, intake]) expect(await save(who, id, "2026-12-31", senior2.id)).toMatchObject({ ok: false });
    expect(await db.jobPlan.count({ where: { clientId: id } })).toBe(0);
    await save(manager, id, "2026-12-31", senior2.id);
    const plan = (await rowFor(partner, id, "2026-12-31"))!.plan!;
    for (const who of [otherManager, partner, master]) expect(await withdrawPlan(who, plan.id)).toMatchObject({ ok: false });
    expect((await rowFor(master, id, "2026-12-31"))?.source).toBe("PLAN");
    expect(await rowFor(otherManager, id, "2026-12-31")).toBeUndefined();
    expect([canViewPlans("PARTNER"), canViewPlans("MASTER_ADMIN"), canViewPlans("SENIOR_1"), canViewPlans("ADMIN")]).toEqual([true, true, false, false]);
  });

  it("uses the Manager's role and status as they are now, not as the session remembers them", async () => {
    const id = await company();
    const temp = await staff("MANAGER", "JP Temp Manager");
    await db.client.update({ where: { id }, data: { managerId: temp.id } });
    expect(await save(temp, id, "2026-12-31", senior2.id)).toMatchObject({ ok: true });
    const plan = (await rowFor(temp, id, "2026-12-31"))!.plan!;
    // Demoted in the database while the session still says Manager.
    await db.staff.update({ where: { id: temp.id }, data: { role: "SENIOR_1" } });
    expect(await save(temp, id, "2026-12-31", senior3.id, plan.id)).toMatchObject({ ok: false, error: expect.stringContaining("active Manager") });
    expect(await withdrawPlan(temp, plan.id)).toMatchObject({ ok: false });
    await db.staff.update({ where: { id: temp.id }, data: { role: "MANAGER", active: false } });
    expect(await save(temp, id, "2026-12-31", senior3.id, plan.id)).toMatchObject({ ok: false });
    // The company moved to another Manager.
    await db.staff.update({ where: { id: temp.id }, data: { active: true } });
    await db.client.update({ where: { id }, data: { managerId: otherManager.id } });
    expect(await save(temp, id, "2026-12-31", senior3.id, plan.id)).toMatchObject({ ok: false, error: expect.stringContaining("company's Manager") });
    expect(await db.jobPlan.count({ where: { clientId: id } })).toBe(1);
  });

  it("refuses an inactive or leaving person, a wrong role, and a wrong, historical or out-of-horizon year end", async () => {
    const id = await company();
    expect(await save(manager, id, "2026-12-31", leaver.id)).toMatchObject({ ok: false, error: expect.stringContaining("leaving on") });
    const gone = await staff("JUNIOR_1", "JP Gone", { active: false });
    expect(await save(manager, id, "2026-12-31", senior.id, "", { assignedStaffIds: [gone.id] })).toMatchObject({ ok: false, error: expect.stringContaining("no longer active") });
    expect(await save(manager, id, "2026-12-31", manager.id)).toMatchObject({ ok: false, error: expect.stringContaining("Junior or Senior") });
    expect(await save(manager, id, "2031-12-31", senior.id)).toMatchObject({ ok: false, error: expect.stringContaining("not one the company is expected") });
    expect(await save(manager, id, "2026-06-30", senior.id)).toMatchObject({ ok: false });
    // 18 months from 21/12/2026 is 21/06/2028: the 2027 year end is inside, the 2028 one is outside.
    expect(await save(manager, id, "2027-12-31", senior.id)).toMatchObject({ ok: true });
    expect(await save(manager, id, "2028-12-31", senior.id)).toMatchObject({ ok: false });
    expect(await db.jobPlan.count({ where: { clientId: id } })).toBe(1);
  });

  it("refuses a company that is inactive, or that has no applicable service, and keeps its earlier plan visible", async () => {
    const id = await company();
    await save(manager, id, "2026-12-31", senior2.id);
    await db.client.update({ where: { id }, data: { services: ["BOOKKEEPING"] } });
    expect(await save(manager, id, "2027-12-31", senior.id)).toMatchObject({ ok: false, error: expect.stringContaining("no Audit or Tax service") });
    const off = (await rolloverPreview(manager, NOW)).rows.filter((r) => r.company.id === id);
    expect(off.map((r) => [r.periodEnd, r.flags[0]?.kind])).toEqual([["2026-12-31", "NOT_APPLICABLE"]]);
    await db.client.update({ where: { id }, data: { status: "INACTIVE" } });
    expect(await save(manager, id, "2026-12-31", senior.id)).toMatchObject({ ok: false, error: expect.stringContaining("can no longer be planned") });
    const view = await rolloverPreview(partner, NOW);
    expect(view.unusable.map((u) => u.clientId)).toContain(id);
    expect(view.rows.some((r) => r.company.id === id)).toBe(false);
    expect(await db.jobPlan.count({ where: { clientId: id, withdrawnAt: null } })).toBe(1);
  });
});

describe("old plans and old periods do not disappear (database)", { timeout: 60000 }, () => {
  it("PL-04: a saved plan and an unopened year stay listed when the calendar year changes", async () => {
    const id = await company();
    await db.client.update({ where: { id }, data: { incorporationDate: new Date("2020-01-01T00:00:00Z") } });
    await save(manager, id, "2026-12-31", senior2.id);
    // 1 Jan 2027: the planned year has just ended, so it is now a current unopened period, with its plan.
    expect(await rowFor(manager, id, "2026-12-31", at("2027-01-05"))).toMatchObject({ bucket: "CURRENT", source: "PLAN" });
    expect(await rowFor(manager, id, "2025-12-31", at("2027-01-05"))).toMatchObject({ bucket: "HISTORICAL", source: "REVIEW_ONLY", proposed: null });
    // Two years later: both still there, now as older unopened.
    expect(await rowFor(manager, id, "2026-12-31", at("2028-12-21"))).toMatchObject({ bucket: "HISTORICAL", source: "REVIEW_ONLY" });
    expect((await rowFor(manager, id, "2026-12-31", at("2028-12-21")))!.plan).not.toBeNull();
    // Once its team is recorded (the job opened), it leaves the unopened lists and the plan is never applied over it.
    expect(await createAuditJob(manager, id, { year: 2026, team: { seniorId: senior.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    expect(await rowFor(manager, id, "2026-12-31", at("2027-01-05"))).toBeUndefined();
  });

  it("checks incorporation date and a changed year end", async () => {
    const young = await company();
    await db.client.update({ where: { id: young }, data: { incorporationDate: new Date("2026-03-10T00:00:00Z") } });
    expect((await rows(manager, young)).map((r) => r.periodEnd)).toEqual(["2026-12-31", "2027-12-31"]);
    // Year end moved from June to December: the recorded June period stays, and the December period follows it once.
    const moved = await company({ fyeMonth: "6", fyeDay: "30" });
    expect(await createAuditJob(manager, moved, { year: 2026, team: { seniorId: senior.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    await db.client.update({ where: { id: moved }, data: { fyeMonth: 12, fyeDay: 31 } });
    expect((await rows(manager, moved)).map((r) => r.periodEnd)).toEqual(["2026-12-31", "2027-12-31"]);
  });
});

describe("revalidation before any future activation (database)", { timeout: 60000 }, () => {
  it("passes for a good plan and fails again when staff, Manager, company or period change", async () => {
    const id = await company();
    await save(manager, id, "2026-12-31", senior2.id);
    expect(await revalidateForActivation(id, "2026-12-31", NOW)).toEqual({ ok: true, problems: [] });
    await db.staff.update({ where: { id: senior2.id }, data: { lastDay: new Date("2027-01-31T00:00:00Z") } });
    expect(await revalidateForActivation(id, "2026-12-31", NOW)).toMatchObject({ ok: false, problems: [expect.stringContaining("leaving on")] });
    await db.staff.update({ where: { id: senior2.id }, data: { lastDay: null, active: false } });
    expect((await revalidateForActivation(id, "2026-12-31", NOW)).problems.join(" ")).toContain("no longer active");
    await db.staff.update({ where: { id: senior2.id }, data: { active: true } });
    await db.client.update({ where: { id }, data: { managerId: otherManager.id } });
    expect((await revalidateForActivation(id, "2026-12-31", NOW)).problems.join(" ")).toContain("no longer the company's active Manager");
    await db.client.update({ where: { id }, data: { managerId: manager.id } });
    expect(await createAuditJob(manager, id, { year: 2026, team: { seniorId: senior.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    expect((await revalidateForActivation(id, "2026-12-31", NOW)).problems.join(" ")).toContain("already opened");
    await db.client.update({ where: { id }, data: { status: "INACTIVE" } });
    expect(await revalidateForActivation(id, "2027-12-31", NOW)).toMatchObject({ ok: false, problems: [expect.stringContaining("no longer eligible")] });
  });

  it("RO-01: with no plan it checks the standing team that would be carried forward", async () => {
    const id = await company({ seniorId: leaver.id });
    expect((await revalidateForActivation(id, "2027-12-31", NOW)).problems.join(" ")).toContain("leaving on");
    expect((await revalidateForActivation(id, "2031-12-31", NOW)).problems.join(" ")).toContain("not an expected year end");
  });
});

describe("planned capacity (database)", { timeout: 120000 }, () => {
  it("PL-03: counts each company once per person and separates what comes from saved plans", async () => {
    const lead = await staff("SENIOR_1", "JP Planned Lead");
    const a = await company({ seniorId: lead.id });
    const b = await company({ seniorId: senior.id });
    await save(manager, b, "2026-12-31", lead.id);
    const load = (await firmPlannedLoad(NOW)).get(lead.id)!;
    // Company A (standing team, two future year ends, counted once) and company B (planned for one of them).
    expect(load).toEqual({ pic: 2, assistant: 0, fromPlan: 1, undecided: 0 });
    expect(a).not.toBe(b);
  });
});
