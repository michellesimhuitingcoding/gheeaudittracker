import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { clientListFilter } from "@/lib/clients/permissions";
import { createClient, updateClient } from "@/lib/clients/service";
import { createAuditJob, moveAuditStage } from "@/lib/jobs/service";
import { syncAllRetainedAccess } from "@/lib/periods/access";
import { createTaxJob, setTaxDocsReceived } from "@/lib/tax/service";
import { addTimesheetEntry } from "@/lib/timesheet/service";

// FY2024 and FY2025 stay with Senior A; FY2026 is allocated to Senior B.
type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, partner: Person, intake: Person, seniorA: Person, seniorB: Person;
async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `MP-${id}`, name, email: `mp-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
const base = (over: Record<string, unknown>) => ({
  name: `MP Co ${tag()}`, entityType: "SDN_BHD", regNo: `MP${tag()}`, tin: "", fyeDay: "31", fyeMonth: "12", ownerId: manager.id, managerId: manager.id,
  partnerId: partner.id, seniorId: seniorA.id, services: ["AUDIT", "TAX"], dormant: false, status: "ACTIVE", prepareFormEA: false, auditFirmId: "audit_firm_internal", signingPartnerIds: [partner.id], ...over,
});
async function company(over: Record<string, unknown> = {}) {
  const input = base(over);
  const made = await createClient(intake, input);
  expect(made).toMatchObject({ ok: true });
  return { id: made.clientId!, input };
}
const sees = async (person: Person, clientId: string) => (await db.client.count({ where: { AND: [{ id: clientId }, clientListFilter(person) ?? { id: "none" }] } })) === 1;
const move = (fromStage: string) => ({ fromStage, progressNote: "Done", hours: "0", nextAction: "Next" });
const time = (jobId: string) => ({ date: "2026-12-01", category: "WORK", jobId, hours: "1", note: "Work" });

async function threeAudits() {
  const { id, input } = await company();
  for (const [year, pic] of [[2024, seniorA], [2025, seniorA], [2026, seniorB]] as const) {
    expect(await createAuditJob(manager, id, { year, team: { seniorId: pic.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
  }
  const job = (year: number) => db.auditJob.findFirstOrThrow({ where: { clientId: id, year } });
  const [a24, a25, a26] = await Promise.all([job(2024), job(2025), job(2026)]);
  await db.auditJob.updateMany({ where: { clientId: id }, data: { stage: "DOCUMENTS_RECEIVED" } });
  return { id, input, a24, a25, a26 };
}

beforeAll(async () => {
  manager = await staff("MANAGER", "MP Manager");
  partner = await staff("PARTNER", "MP Partner");
  intake = await staff("AUDIT_ADMIN_ASSISTANT", "MP Intake");
  seniorA = await staff("SENIOR_1", "MP Senior A");
  seniorB = await staff("SENIOR_2", "MP Senior B");
});

describe("a person with two unfinished older periods keeps both (database)", { timeout: 60000 }, () => {
  it("Senior A acts on FY2024 and FY2025, not on FY2026; Senior B on FY2026", async () => {
    const { a24, a25, a26 } = await threeAudits();
    expect(await addTimesheetEntry(seniorA, time(a24.id))).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(seniorA, time(a25.id))).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(seniorA, time(a26.id))).toMatchObject({ ok: false });
    expect(await moveAuditStage(seniorA, a25.id, move("DOCUMENTS_RECEIVED"))).toMatchObject({ ok: true });
    expect(await moveAuditStage(seniorA, a26.id, move("DOCUMENTS_RECEIVED"))).toMatchObject({ ok: false });
    expect(await moveAuditStage(seniorB, a26.id, move("DOCUMENTS_RECEIVED"))).toMatchObject({ ok: true });
  });

  it("ends each older period's rights when its job completes, and company access when the last one does", async () => {
    const { id, a24, a25 } = await threeAudits();
    await db.auditJob.update({ where: { id: a24.id }, data: { stage: "DESPATCH" } });
    await syncAllRetainedAccess();
    expect(await addTimesheetEntry(seniorA, time(a24.id))).toMatchObject({ ok: false });
    expect(await addTimesheetEntry(seniorA, time(a25.id))).toMatchObject({ ok: true });
    expect(await sees(seniorA, id)).toBe(true);
    await db.auditJob.update({ where: { id: a25.id }, data: { stage: "DESPATCH" } });
    await syncAllRetainedAccess();
    expect(await sees(seniorA, id)).toBe(false);
    expect(await db.periodTeam.count({ where: { periodId: { in: [a24.periodId!, a25.periodId!] } } })).toBeGreaterThanOrEqual(2);
  });

  it("Form B: Senior A keeps FY2024 and FY2025 returns; each ends at despatch completion, not only at Done", async () => {
    const { id } = await company({ entityType: "ENTERPRISE", regNo: `MB${tag()}`, services: ["TAX"] });
    for (const [year, pic] of [[2024, seniorA], [2025, seniorA], [2026, seniorB]] as const) {
      expect(await createTaxJob(manager, id, { form: "FORM_B", year, team: { seniorId: pic.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
    }
    const b = (year: number) => db.taxJob.findFirstOrThrow({ where: { clientId: id, form: "FORM_B", periodEnd: new Date(`${year}-12-31T00:00:00Z`) } });
    const [b24, b25, b26] = await Promise.all([b(2024), b(2025), b(2026)]);
    expect(await setTaxDocsReceived(seniorA, b24.id, true)).toMatchObject({ ok: true });
    expect(await setTaxDocsReceived(seniorA, b25.id, true)).toMatchObject({ ok: true });
    expect(await setTaxDocsReceived(seniorA, b26.id, true)).toMatchObject({ ok: false });
    // FY2024 is despatched: its Form B stays at the Despatch stage with the date recorded, which is complete.
    await db.taxJob.update({ where: { id: b24.id }, data: { stage: "DESPATCH", despatchedAt: new Date("2026-11-30T00:00:00Z") } });
    await syncAllRetainedAccess();
    expect(await setTaxDocsReceived(seniorA, b24.id, false)).toMatchObject({ ok: false });
    expect(await setTaxDocsReceived(seniorA, b25.id, false)).toMatchObject({ ok: true });
    expect(await sees(seniorA, id)).toBe(true);
    // FY2025 is marked as needing no despatch: also complete, so Senior A's company access ends.
    await db.taxJob.update({ where: { id: b25.id }, data: { stage: "DESPATCH", noDespatch: true } });
    await syncAllRetainedAccess();
    expect(await sees(seniorA, id)).toBe(false);
  });
});

describe("moving older jobs is the Manager's recorded decision (database)", { timeout: 60000 }, () => {
  it("refuses a non-Manager who may edit the company, lets the company's Manager hand FY2024 and FY2025 to Senior B, and records it", async () => {
    const { id, input, a24, a25 } = await threeAudits();
    // The standing team is already Senior B. Intake may save the company but not move the older jobs.
    const again = { ...input, seniorId: seniorB.id };
    expect(await updateClient(intake, id, again, { moveOlderJobs: true })).toMatchObject({ ok: false, error: expect.stringContaining("Only the company's Manager") });
    expect(await addTimesheetEntry(seniorA, time(a24.id))).toMatchObject({ ok: true });
    expect(await updateClient(manager, id, { ...again, contactName: "Changed" }, { moveOlderJobs: true })).toMatchObject({ ok: true });
    const handover = await db.periodTeam.findFirstOrThrow({ where: { periodId: a25.periodId! }, orderBy: { recordedAt: "desc" } });
    expect(handover).toMatchObject({ origin: "HANDOVER", recordedById: manager.id, seniorId: seniorB.id });
    expect(await db.auditLog.count({ where: { entityId: id, action: "PERIOD_TEAM_RECORDED", actorId: manager.id } })).toBeGreaterThan(0);
    expect(await addTimesheetEntry(seniorA, time(a24.id))).toMatchObject({ ok: false });
    expect(await addTimesheetEntry(seniorB, time(a24.id))).toMatchObject({ ok: true });
    expect(await sees(seniorA, id)).toBe(false);
  });
});
