import { randomUUID } from "node:crypto";
import { describe, expect, it, beforeAll } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { createClient } from "@/lib/clients/service";
import { createAuditJob } from "@/lib/jobs/service";
import { leaverWork, leaversOverview, reassignLeaver } from "@/lib/staff/handover";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, other: Person, partner: Person, intake: Person, leaver: Person, repl: Person, repl2: Person, junior: Person, leavingToo: Person;
async function staff(role: Role, name: string, extra: Record<string, unknown> = {}): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `HO-${id}`, name: `${name} ${id}`, email: `ho-${id}@example.com`, role, passwordHash: "x", ...extra } });
  return { id: row.id, role };
}
async function company(over: Record<string, unknown> = {}) {
  const made = await createClient(intake, {
    name: `HO Co ${tag()}`, entityType: "SDN_BHD", regNo: `HO${tag()}`, tin: "", fyeDay: "31", fyeMonth: "12", ownerId: manager.id, managerId: manager.id, partnerId: partner.id,
    seniorId: leaver.id, assignedStaffIds: [junior.id], services: ["AUDIT", "TAX"], dormant: false, status: "ACTIVE", prepareFormEA: false, auditFirmId: "audit_firm_internal", signingPartnerIds: [partner.id], ...over,
  });
  expect(made).toMatchObject({ ok: true });
  return made.clientId!;
}
const team = async (id: string) => {
  const c = await db.client.findUniqueOrThrow({ where: { id }, select: { seniorId: true, assignedStaff: { where: { retainedForPeriodId: null }, select: { staffId: true } } } });
  return { seniorId: c.seniorId, assisting: c.assignedStaff.map((a) => a.staffId).sort() };
};

beforeAll(async () => {
  manager = await staff("MANAGER", "HO Manager");
  other = await staff("MANAGER", "HO Other Manager");
  partner = await staff("PARTNER", "HO Partner");
  intake = await staff("AUDIT_ADMIN_ASSISTANT", "HO Intake");
  leaver = await staff("SENIOR_1", "HO Leaver", { lastDay: new Date("2027-01-31T00:00:00Z") });
  repl = await staff("SENIOR_2", "HO Replacement");
  repl2 = await staff("SENIOR_1", "HO Replacement Two");
  junior = await staff("JUNIOR_1", "HO Junior");
  leavingToo = await staff("SENIOR_1", "HO Also Leaving", { lastDay: new Date("2027-02-28T00:00:00Z") });
});

describe("resignation handover (database)", { timeout: 60000 }, () => {
  it("PL-05: previews the leaver's companies and open jobs, chooses no replacement, and changes nothing", async () => {
    const id = await company();
    expect(await createAuditJob(manager, id, { year: 2025, team: { seniorId: leaver.id, assignedStaffIds: [junior.id] } })).toMatchObject({ ok: true });
    const before = await team(id);
    const work = await leaverWork(manager, leaver.id);
    const row = work!.companies.find((c) => c.clientId === id)!;
    expect(row).toMatchObject({ standingRole: "PIC", mine: true });
    expect(row.jobs.map((j) => j.label)).toContain("Audit");
    expect((await leaversOverview(manager)).find((l) => l.id === leaver.id)?.companies).toBeGreaterThan(0);
    // The other Manager sees none of it; the Partner sees it view-only.
    expect((await leaverWork(other, leaver.id))!.companies.find((c) => c.clientId === id)).toBeUndefined();
    expect((await leaverWork(partner, leaver.id))!.companies.find((c) => c.clientId === id)).toMatchObject({ mine: false });
    expect(await team(id)).toEqual(before);
  });

  it("moves the chosen companies to the chosen person, once, with the old team kept for older unfinished work", async () => {
    const a = await company();
    const b = await company({ seniorId: repl2.id, assignedStaffIds: [leaver.id] });
    const untouched = await company();
    expect(await createAuditJob(manager, a, { year: 2025, team: { seniorId: leaver.id, assignedStaffIds: [junior.id] } })).toMatchObject({ ok: true });
    const result = await reassignLeaver(manager, { leaverId: leaver.id, replacementId: repl.id, clientIds: [a, b] });
    expect(result).toMatchObject({ ok: true, message: expect.stringContaining("2 companies moved") });
    expect(await team(a)).toEqual({ seniorId: repl.id, assisting: [junior.id] });
    expect(await team(b)).toEqual({ seniorId: repl2.id, assisting: [repl.id] });
    expect((await team(untouched)).seniorId).toBe(leaver.id);
    // The 2025 audit's period keeps the recorded team (the leaver) because the older job was not deliberately moved.
    const recorded = await db.periodTeam.findFirstOrThrow({ where: { period: { clientId: a } }, orderBy: { recordedAt: "desc" } });
    expect(recorded.seniorId).toBe(leaver.id);
    expect(await db.auditLog.count({ where: { action: "RESIGNATION_HANDOVER", entityId: { in: [a, b] } } })).toBe(2);
    // A second identical request finds the leaver no longer on the team and refuses.
    expect(await reassignLeaver(manager, { leaverId: leaver.id, replacementId: repl.id, clientIds: [a] })).toMatchObject({ ok: false, error: expect.stringContaining("not on its current team") });
  });

  it("a deliberate handover also moves the older unfinished job to the new team", async () => {
    const id = await company();
    expect(await createAuditJob(manager, id, { year: 2025, team: { seniorId: leaver.id, assignedStaffIds: [junior.id] } })).toMatchObject({ ok: true });
    expect(await reassignLeaver(manager, { leaverId: leaver.id, replacementId: repl.id, clientIds: [id], moveOlderJobs: true })).toMatchObject({ ok: true });
    const recorded = await db.periodTeam.findFirstOrThrow({ where: { period: { clientId: id } }, orderBy: { recordedAt: "desc" } });
    expect(recorded).toMatchObject({ seniorId: repl.id, origin: "HANDOVER" });
  });

  it("refuses, and changes nothing at all, when any one company or the replacement is not allowed", async () => {
    const mine = await company();
    const notMine = await company({ managerId: other.id });
    const before = await team(mine);
    expect(await reassignLeaver(manager, { leaverId: leaver.id, replacementId: repl.id, clientIds: [mine, notMine] })).toMatchObject({ ok: false, error: expect.stringContaining("only the company's Manager") });
    expect(await team(mine)).toEqual(before);
    for (const who of [partner, other, intake]) expect(await reassignLeaver(who, { leaverId: leaver.id, replacementId: repl.id, clientIds: [mine] })).toMatchObject({ ok: false });
    // The replacement is leaving, inactive, themselves, wrong role, or missing.
    expect(await reassignLeaver(manager, { leaverId: leaver.id, replacementId: leavingToo.id, clientIds: [mine] })).toMatchObject({ ok: false, error: expect.stringContaining("is leaving on") });
    const gone = await staff("SENIOR_1", "HO Gone", { active: false });
    expect(await reassignLeaver(manager, { leaverId: leaver.id, replacementId: gone.id, clientIds: [mine] })).toMatchObject({ ok: false, error: expect.stringContaining("no longer active") });
    expect(await reassignLeaver(manager, { leaverId: leaver.id, replacementId: leaver.id, clientIds: [mine] })).toMatchObject({ ok: false });
    expect(await reassignLeaver(manager, { leaverId: leaver.id, replacementId: manager.id, clientIds: [mine] })).toMatchObject({ ok: false, error: expect.stringContaining("cannot be the person in charge") });
    expect(await reassignLeaver(manager, { leaverId: leaver.id, replacementId: "", clientIds: [mine] })).toMatchObject({ ok: false });
    expect(await reassignLeaver(manager, { leaverId: leaver.id, replacementId: repl.id, clientIds: [] })).toMatchObject({ ok: false });
    expect(await team(mine)).toEqual(before);
    // An Away replacement is allowed (a warning on screen, never a block).
    await db.staff.update({ where: { id: repl2.id }, data: { unavailableFrom: new Date("2026-12-01T00:00:00Z"), unavailableTo: new Date("2027-12-30T00:00:00Z") } });
    expect(await reassignLeaver(manager, { leaverId: leaver.id, replacementId: repl2.id, clientIds: [mine] })).toMatchObject({ ok: true });
  });

  it("a Manager demoted since the page was opened cannot move anything", async () => {
    const temp = await staff("MANAGER", "HO Temp");
    const id = await company({ managerId: temp.id });
    await db.staff.update({ where: { id: temp.id }, data: { role: "SENIOR_1" } });
    expect(await reassignLeaver(temp, { leaverId: leaver.id, replacementId: repl.id, clientIds: [id] })).toMatchObject({ ok: false, error: expect.stringContaining("active Manager") });
  });
});
