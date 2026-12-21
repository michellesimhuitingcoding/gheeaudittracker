import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { createClient } from "@/lib/clients/service";
import { createAuditJob } from "@/lib/jobs/service";
import { canPlanFor, canViewPlans, rolloverPreview, savePlan, withdrawPlan } from "@/lib/planning/plans";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, otherManager: Person, partner: Person, master: Person, intake: Person, senior: Person, senior2: Person, junior: Person, leaver: Person, senior3: Person;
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
const snapshot = async (clientId: string) => ({
  client: await db.client.findUniqueOrThrow({ where: { id: clientId }, select: { seniorId: true, managerId: true, updatedAt: true } }),
  assigned: (await db.clientAssignedStaff.findMany({ where: { clientId }, select: { staffId: true, retainedForPeriodId: true }, orderBy: { staffId: "asc" } })),
  jobs: await db.auditJob.count({ where: { clientId } }),
  tax: await db.taxJob.count({ where: { clientId } }),
  teams: await db.periodTeam.count({ where: { period: { clientId } } }),
});
const rowFor = async (viewer: Person, clientId: string) => (await rolloverPreview(viewer, NOW)).rows.find((r) => r.company.id === clientId);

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

describe("saved plans (database)", { timeout: 30000 }, () => {
  it("saves a plan for the next period and changes no live team, job, access or period team", async () => {
    const id = await company();
    expect(await createAuditJob(manager, id, { year: 2025, team: { seniorId: senior.id, assignedStaffIds: [junior.id] } })).toMatchObject({ ok: true });
    const before = await snapshot(id);
    const target = (await rowFor(manager, id))!.periodEnd!;
    expect(target).toBe("2026-12-31");
    expect(await savePlan(manager, id, { periodEnd: target, seniorId: senior2.id, assignedStaffIds: [junior.id], note: "Senior moves up" }, NOW)).toMatchObject({ ok: true });
    expect(await snapshot(id)).toEqual(before);
    const row = (await rowFor(manager, id))!;
    expect(row).toMatchObject({ source: "PLAN", proposed: { seniorId: senior2.id, assignedStaffIds: [junior.id] } });
    expect(row.now.seniorId).toBe(senior.id);
    expect(await db.auditLog.count({ where: { entityId: id, action: "JOB_PLAN_SAVED", actorId: manager.id } })).toBe(1);
  });

  it("keeps every saved version, uses the newest, and withdrawing falls back to the standing team", async () => {
    const id = await company();
    const target = (await rowFor(manager, id))!.periodEnd!;
    await savePlan(manager, id, { periodEnd: target, seniorId: senior2.id, assignedStaffIds: [] }, NOW);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await savePlan(manager, id, { periodEnd: target, seniorId: senior3.id, assignedStaffIds: [] }, NOW);
    expect(await db.jobPlan.count({ where: { clientId: id } })).toBe(2);
    const row = (await rowFor(manager, id))!;
    expect(row.proposed?.seniorId).toBe(senior3.id);
    expect(await withdrawPlan(manager, row.plan!.id)).toMatchObject({ ok: true });
    // The record stays, marked withdrawn; the preview carries the standing team forward again.
    expect(await db.jobPlan.count({ where: { clientId: id, withdrawnAt: { not: null } } })).toBe(1);
    expect(await rowFor(manager, id)).toMatchObject({ source: "PLAN", proposed: { seniorId: senior2.id } });
    const older = (await rowFor(manager, id))!.plan!;
    await withdrawPlan(manager, older.id);
    expect(await rowFor(manager, id)).toMatchObject({ source: "CARRY_FORWARD", proposed: { seniorId: senior.id, assignedStaffIds: [junior.id] } });
    expect(await db.auditLog.count({ where: { entityId: id, action: "JOB_PLAN_WITHDRAWN" } })).toBe(2);
  });

  it("only the company's own Manager saves or withdraws; Partner and Master Admin read only; another Manager is refused", async () => {
    const id = await company();
    const target = (await rowFor(manager, id))!.periodEnd!;
    const input = { periodEnd: target, seniorId: senior2.id, assignedStaffIds: [] };
    for (const who of [otherManager, partner, master, senior, intake]) expect(await savePlan(who, id, input, NOW)).toMatchObject({ ok: false });
    expect(await db.jobPlan.count({ where: { clientId: id } })).toBe(0);
    await savePlan(manager, id, input, NOW);
    const plan = await db.jobPlan.findFirstOrThrow({ where: { clientId: id } });
    for (const who of [otherManager, partner, master]) expect(await withdrawPlan(who, plan.id)).toMatchObject({ ok: false });
    // Partner and Master Admin see the company's plan; another Manager does not see the company at all.
    expect((await rowFor(partner, id))?.source).toBe("PLAN");
    expect((await rowFor(master, id))?.source).toBe("PLAN");
    expect(await rowFor(otherManager, id)).toBeUndefined();
    expect((await rolloverPreview(partner, NOW)).canPlan.get(id)).toBe(false);
    expect(canPlanFor(manager, { managerId: manager.id })).toBe(true);
    expect([canViewPlans("PARTNER"), canViewPlans("MASTER_ADMIN"), canViewPlans("SENIOR_1"), canViewPlans("ADMIN")]).toEqual([true, true, false, false]);
  });

  it("refuses an inactive or leaving person, a wrong period, and a plan after every coming period has its team", async () => {
    const id = await company();
    const target = (await rowFor(manager, id))!.periodEnd!;
    expect(await savePlan(manager, id, { periodEnd: target, seniorId: leaver.id, assignedStaffIds: [] }, NOW)).toMatchObject({ ok: false, error: expect.stringContaining("leaving on") });
    const gone = await staff("JUNIOR_1", "JP Gone", { active: false });
    expect(await savePlan(manager, id, { periodEnd: target, seniorId: senior.id, assignedStaffIds: [gone.id] }, NOW)).toMatchObject({ ok: false, error: expect.stringContaining("no longer active") });
    expect(await savePlan(manager, id, { periodEnd: "2031-12-31", seniorId: senior.id, assignedStaffIds: [] }, NOW)).toMatchObject({ ok: false });
    expect(await db.jobPlan.count({ where: { clientId: id } })).toBe(0);
  });
});

describe("rollover preview safety (database)", { timeout: 30000 }, () => {
  it("flags a standing team that includes a leaver or inactive person, drops them from the proposal, and picks no replacement", async () => {
    const id = await company({ seniorId: leaver.id, assignedStaffIds: [junior.id] });
    const row = (await rowFor(manager, id))!;
    expect(row.needsDecision).toBe(true);
    expect(row.proposed).toEqual({ seniorId: null, assignedStaffIds: [junior.id] });
    expect(row.flags.map((f) => f.kind)).toContain("PIC_UNSUITABLE");
    // The live team is untouched.
    expect((await db.client.findUniqueOrThrow({ where: { id } })).seniorId).toBe(leaver.id);
  });

  it("does not overwrite a historical team and leaves older unfinished jobs with their recorded team", async () => {
    const id = await company();
    expect(await createAuditJob(manager, id, { year: 2025, team: { seniorId: senior.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    const periodTeam = await db.periodTeam.findFirstOrThrow({ where: { period: { clientId: id } } });
    await savePlan(manager, id, { periodEnd: "2026-12-31", seniorId: senior2.id, assignedStaffIds: [] }, NOW);
    const after = await db.periodTeam.findMany({ where: { period: { clientId: id } } });
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: periodTeam.id, seniorId: senior.id });
    expect((await rowFor(manager, id))!.olderUnfinished).toEqual(["2025-12-31"]);
  });

  it("is read only: viewing the preview creates no job, period or team record", async () => {
    const id = await company();
    const before = await snapshot(id);
    await rolloverPreview(manager, NOW);
    await rolloverPreview(partner, NOW);
    expect(await snapshot(id)).toEqual(before);
    expect(await db.financialPeriod.count({ where: { clientId: id } })).toBe(0);
  });
});
