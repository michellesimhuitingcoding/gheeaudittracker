import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { createClient } from "@/lib/clients/service";
import { createAuditJob } from "@/lib/jobs/service";
import { openGroup } from "@/lib/jobs/group-open";
import { openJobs } from "@/lib/jobs/open";
import { companiesToOpenFor, canUseOpenJobs, canOpenJobs } from "@/lib/jobs/to-open-service";
import { loadCapacity } from "@/lib/planning/capacity-service";
import { setStaffLastDay } from "@/lib/resignation/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, otherManager: Person, partner: Person, master: Person, intake: Person, seniorA: Person, seniorB: Person;
async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `CP-${id}`, name: `${name} ${id}`, email: `cp-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
async function company(over: Record<string, unknown> = {}) {
  const made = await createClient(intake, {
    name: `CP Co ${tag()}`, entityType: "SDN_BHD", regNo: `CP${tag()}`, tin: "", fyeDay: "31", fyeMonth: "12", ownerId: manager.id, managerId: manager.id,
    partnerId: partner.id, seniorId: seniorA.id, services: ["AUDIT", "TAX"], dormant: false, investmentHolding: "yes", status: "ACTIVE", prepareFormEA: false, auditFirmId: "audit_firm_internal", signingPartnerIds: [partner.id], ...over,
  });
  expect(made).toMatchObject({ ok: true });
  return made.clientId!;
}
// 10/01/2027: the 2026 year end has passed.
const LATER = new Date("2027-01-10T04:00:00Z");

beforeAll(async () => {
  manager = await staff("MANAGER", "CP Manager");
  otherManager = await staff("MANAGER", "CP Other Manager");
  partner = await staff("PARTNER", "CP Partner");
  master = await staff("MASTER_ADMIN", "CP Master");
  intake = await staff("AUDIT_ADMIN_ASSISTANT", "CP Intake");
  seniorA = await staff("SENIOR_1", "CP Senior A");
  seniorB = await staff("SENIOR_2", "CP Senior B");
});

describe("Staff Capacity reads period-specific teams (database)", { timeout: 30000 }, () => {
  it("credits the 2025 job to the PIC recorded for 2025 after the 2026 job opened with another PIC, and counts it as backlog", async () => {
    const id = await company();
    expect(await createAuditJob(manager, id, { year: 2025, team: { seniorId: seniorA.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    expect(await createAuditJob(manager, id, { year: 2026, team: { seniorId: seniorB.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    const { rows } = await loadCapacity(LATER);
    const a = rows.find((r) => r.id === seniorA.id)!;
    const b = rows.find((r) => r.id === seniorB.id)!;
    expect([a.auditJobs, a.backlog]).toEqual([1, 1]);
    expect([b.auditJobs, b.backlog]).toEqual([1, 0]);
    // Today's portfolio is the standing team: Senior B, with the company counted as investment holding.
    expect(b.asPic).toMatchObject({ companies: 1, investmentHolding: 1, dormant: 0 });
    expect(a.asPic.companies).toBe(0);
  });

  it("keeps counting an older open period as backlog when the newer period is finished", async () => {
    const id = await company();
    expect(await createAuditJob(manager, id, { year: 2024, team: { seniorId: seniorA.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    expect(await createAuditJob(manager, id, { year: 2025, team: { seniorId: seniorB.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    const before = (await loadCapacity(LATER)).rows.find((r) => r.id === seniorA.id)!.backlog;
    await db.auditJob.updateMany({ where: { clientId: id, year: 2025 }, data: { stage: "DESPATCH" } });
    const after = (await loadCapacity(LATER)).rows.find((r) => r.id === seniorA.id)!.backlog;
    expect(after).toBe(before);
    expect(after).toBeGreaterThanOrEqual(1);
  });

  it("counts tax work with the audit work, from the same team", async () => {
    const id = await company({ seniorId: seniorB.id });
    expect(await openJobs(manager, id, { year: "2027", audit: false, forms: ["CP204"], team: { seniorId: seniorB.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    const b = (await loadCapacity(LATER)).rows.find((r) => r.id === seniorB.id)!;
    expect(b.taxJobs).toBeGreaterThanOrEqual(1);
  });
});

describe("resignation handover (database)", { timeout: 30000 }, () => {
  it("flags work due after the last day to the Manager and Partner, keeps the leaver on it, and picks no replacement", async () => {
    const leaver = await staff("SENIOR_1", "CP Leaver");
    const id = await company({ seniorId: leaver.id });
    expect(await createAuditJob(manager, id, { year: 2026, team: { seniorId: leaver.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    expect(await setStaffLastDay(master.id, leaver.id, "2027-02-28", LATER)).toMatchObject({ ok: true });
    const { attention, rows } = await loadCapacity(LATER);
    const mine = attention.filter((a) => a.clientId === id);
    expect(mine.map((a) => a.kind).sort()).toEqual(expect.arrayContaining(["HANDOVER_OPEN_JOB", "HANDOVER_STANDING"]));
    expect(mine.every((a) => a.responsibleIds.includes(manager.id) && a.responsibleIds.includes(partner.id))).toBe(true);
    expect(rows.find((r) => r.id === leaver.id)).toMatchObject({ auditJobs: 1, lastDay: "2027-02-28" });
    // Nothing was reassigned.
    const client = await db.client.findUniqueOrThrow({ where: { id } });
    expect(client.seniorId).toBe(leaver.id);
  });

  it("flags an open job whose PIC has already left as having no active PIC", async () => {
    const leaver = await staff("SENIOR_1", "CP Gone");
    const id = await company({ seniorId: leaver.id });
    expect(await createAuditJob(manager, id, { year: 2026, team: { seniorId: leaver.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    await db.staff.update({ where: { id: leaver.id }, data: { active: false } });
    const { attention, rows } = await loadCapacity(LATER);
    expect(attention.some((a) => a.clientId === id && a.kind === "NO_PIC")).toBe(true);
    expect(rows.some((r) => r.id === leaver.id)).toBe(false);
  });
});

describe("Partners monitor Job Planning read-only (database)", { timeout: 30000 }, () => {
  it("lets a Partner read every Manager's list but not open a job", async () => {
    const id = await company({ managerId: otherManager.id, ownerId: otherManager.id });
    expect(canUseOpenJobs("PARTNER")).toBe(true);
    expect(canOpenJobs("PARTNER")).toBe(false);
    expect((await companiesToOpenFor(partner)).some((c) => c.id === id)).toBe(true);
    // The Manager list stays limited to that Manager's own companies.
    expect((await companiesToOpenFor(manager)).some((c) => c.id === id)).toBe(false);
    const result = await openGroup(partner, { items: [{ clientId: id, year: 2026, form: null, seniorId: "" }], assignedStaffIds: [], counts: [] });
    expect(result).toMatchObject({ ok: false });
    expect(await db.auditJob.count({ where: { clientId: id } })).toBe(0);
  });
});
