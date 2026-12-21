import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { bulkAssignClients } from "@/lib/clients/bulk";
import { clientListFilter } from "@/lib/clients/permissions";
import { createClient, updateClient } from "@/lib/clients/service";
import { createAuditJob } from "@/lib/jobs/service";
import { syncAllRetainedAccess } from "@/lib/periods/access";
import { deactivateLeavers } from "@/lib/resignation/service";
import { addTimesheetEntry } from "@/lib/timesheet/service";
import { todayInMyt } from "@/lib/format";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, partner: Person, master: Person, intake: Person, seniorA: Person, seniorB: Person, seniorC: Person, junior: Person;
async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `PA-${id}`, name, email: `pa-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
const input = (over: Record<string, unknown> = {}) => ({
  name: `PA Co ${tag()}`, entityType: "SDN_BHD", regNo: `PA${tag()}`, tin: "", fyeDay: "31", fyeMonth: "12", ownerId: manager.id, managerId: manager.id,
  partnerId: partner.id, seniorId: seniorA.id, services: ["AUDIT"], dormant: false, status: "ACTIVE", prepareFormEA: false, auditFirmId: "audit_firm_internal", signingPartnerIds: [partner.id], ...over,
});
async function company(over: Record<string, unknown> = {}) {
  const data = input(over);
  const made = await createClient(intake, data);
  expect(made).toMatchObject({ ok: true });
  return { id: made.clientId!, data };
}
const sees = async (person: Person, clientId: string) => {
  const filter = clientListFilter(person);
  return (await db.client.count({ where: { AND: [{ id: clientId }, filter ?? { id: "none" }] } })) === 1;
};
const retained = (clientId: string) => db.clientAssignedStaff.findMany({ where: { clientId, retainedForPeriodId: { not: null } }, select: { staffId: true } });

beforeAll(async () => {
  manager = await staff("MANAGER", "PA Manager");
  partner = await staff("PARTNER", "PA Partner");
  master = await staff("MASTER_ADMIN", "PA Master");
  intake = await staff("AUDIT_ADMIN_ASSISTANT", "PA Intake");
  seniorA = await staff("SENIOR_1", "PA Senior A");
  seniorB = await staff("SENIOR_2", "PA Senior B");
  seniorC = await staff("SENIOR_1", "PA Senior C");
  junior = await staff("JUNIOR_1", "PA Junior");
});

describe("people on an older unfinished job keep their access (database)", () => {
  async function twoPeriods() {
    const { id, data } = await company();
    expect(await createAuditJob(manager, id, { year: 2025, team: { seniorId: seniorA.id, assignedStaffIds: [junior.id] } })).toMatchObject({ ok: true });
    // The 2026 job opens with a different standing team.
    expect(await createAuditJob(manager, id, { year: 2026, team: { seniorId: seniorB.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    return { id, data };
  }

  it("keeps the old PIC and assistant on the company while the 2025 job is unfinished, and shows only the standing team as the team", async () => {
    const { id } = await twoPeriods();
    expect((await retained(id)).map((row) => row.staffId).sort()).toEqual([junior.id, seniorA.id].sort());
    expect(await sees(seniorA, id)).toBe(true);
    expect(await sees(junior, id)).toBe(true);
    expect(await sees(seniorC, id)).toBe(false);
    const client = await db.client.findUniqueOrThrow({ where: { id } });
    expect(client.seniorId).toBe(seniorB.id);
    expect(await db.clientAssignedStaff.count({ where: { clientId: id, retainedForPeriodId: null } })).toBe(0);
  });

  it("lets the old PIC record time on the older job after the standing team moved on, but not a stranger", async () => {
    const { id } = await twoPeriods();
    const old = await db.auditJob.findFirstOrThrow({ where: { clientId: id, year: 2025 } });
    const entry = { date: "2026-01-05", category: "WORK", jobId: old.id, hours: "2", note: "Fieldwork" };
    expect(await addTimesheetEntry(seniorA, entry)).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(seniorC, entry)).toMatchObject({ ok: false });
  });

  it("does not turn the kept people into the standing team when the company's people are saved again", async () => {
    const { id, data } = await twoPeriods();
    // The form shows only the standing team (Senior B, nobody assisting) and saves it back.
    expect(await updateClient(manager, id, { ...data, seniorId: seniorB.id, assignedStaffIds: [] })).toMatchObject({ ok: true });
    expect(await db.clientAssignedStaff.count({ where: { clientId: id, retainedForPeriodId: null } })).toBe(0);
    expect((await retained(id)).length).toBe(2);
    expect(await sees(seniorA, id)).toBe(true);
  });

  it("keeps them through a bulk reassignment, and ends their access once the older job is finished", async () => {
    const { id } = await twoPeriods();
    expect(await bulkAssignClients(partner, { clientIds: [id], seniorId: seniorC.id })).toMatchObject({ ok: true });
    expect(await sees(seniorA, id)).toBe(true);
    await db.auditJob.updateMany({ where: { clientId: id, year: 2025 }, data: { stage: "DESPATCH" } });
    expect(await syncAllRetainedAccess()).toBeGreaterThan(0);
    // Only the 2026 job is still open, so only its PIC (Senior B) is kept on.
    expect((await retained(id)).map((row) => row.staffId)).toEqual([seniorB.id]);
    expect(await sees(seniorA, id)).toBe(false);
    expect(await sees(seniorB, id)).toBe(true);
    expect(await sees(seniorC, id)).toBe(true);
  }, 30000);

  it("moves the older job to the new people when a handover says so, and records it", async () => {
    const { id } = await twoPeriods();
    expect(await bulkAssignClients(partner, { clientIds: [id], seniorId: seniorC.id, moveOlderJobs: true })).toMatchObject({ ok: true });
    expect(await retained(id)).toEqual([]);
    expect(await sees(seniorA, id)).toBe(false);
    const handover = await db.periodTeam.findFirstOrThrow({ where: { origin: "HANDOVER", period: { clientId: id, endsOn: new Date("2025-12-31T00:00:00Z") } } });
    expect(handover.seniorId).toBe(seniorC.id);
  });

  it("takes the access away with the account: a deactivated person is not kept on", async () => {
    const { id } = await twoPeriods();
    const leaver = await db.staff.update({ where: { id: junior.id }, data: { lastDay: new Date(`${todayInMyt()}T00:00:00Z`) } });
    expect(leaver.active).toBe(true);
    await db.staff.update({ where: { id: junior.id }, data: { lastDay: new Date("2026-01-01T00:00:00Z") } });
    await deactivateLeavers();
    expect((await db.staff.findUniqueOrThrow({ where: { id: junior.id } })).active).toBe(false);
    expect((await retained(id)).map((row) => row.staffId)).toEqual([seniorA.id]);
    // Put the shared test person back so the other tests are not affected.
    await db.staff.update({ where: { id: junior.id }, data: { active: true, lastDay: null } });
  });

  it("leaves Manager review and Partner approval where they were", async () => {
    const { id } = await twoPeriods();
    const client = await db.client.findUniqueOrThrow({ where: { id } });
    expect([client.managerId, client.partnerId]).toEqual([manager.id, partner.id]);
    expect(await sees(manager, id)).toBe(true);
    expect(await sees(partner, id)).toBe(true);
    // Master Admin is unaffected by retention.
    expect(await sees(master, id)).toBe(true);
  });
});
