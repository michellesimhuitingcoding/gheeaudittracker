import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { createClient } from "@/lib/clients/service";
import { createAuditJob, moveAuditStage } from "@/lib/jobs/service";
import { addInternalNote } from "@/lib/notes/service";
import { createTaxJob, openFormCForAudit, setTaxDocsReceived } from "@/lib/tax/service";
import { addTimesheetEntry } from "@/lib/timesheet/service";

// Display is not enforcement: these tests act through the services, not the pages.
type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, partner: Person, intake: Person, oldPic: Person, oldJunior: Person, newPic: Person, stranger: Person;
async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `EN-${id}`, name, email: `en-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
const move = (fromStage: string) => ({ fromStage, progressNote: "Done", hours: "0", nextAction: "Next" });
const denied = { ok: false, error: expect.stringMatching(/permission|Only the client's|not assigned|assigned to/i) };

// 2025 is done by Old PIC with Old Junior; the 2026 job opens with New PIC, so the old two are kept on for 2025 only.
async function twoPeriods() {
  const made = await createClient(intake, {
    name: `EN Co ${tag()}`, entityType: "SDN_BHD", regNo: `EN${tag()}`, tin: "", fyeDay: "31", fyeMonth: "12", ownerId: manager.id, managerId: manager.id,
    partnerId: partner.id, seniorId: oldPic.id, assignedStaffIds: [oldJunior.id], services: ["AUDIT", "TAX"], dormant: false, status: "ACTIVE", prepareFormEA: false, auditFirmId: "audit_firm_internal", signingPartnerIds: [partner.id],
  });
  expect(made).toMatchObject({ ok: true });
  const clientId = made.clientId!;
  expect(await createAuditJob(manager, clientId, { year: 2025, team: { seniorId: oldPic.id, assignedStaffIds: [oldJunior.id] } })).toMatchObject({ ok: true });
  expect(await createAuditJob(manager, clientId, { year: 2026, team: { seniorId: newPic.id, assignedStaffIds: [] } })).toMatchObject({ ok: true });
  const old = await db.auditJob.findFirstOrThrow({ where: { clientId, year: 2025 } });
  const recent = await db.auditJob.findFirstOrThrow({ where: { clientId, year: 2026 } });
  await db.auditJob.updateMany({ where: { id: { in: [old.id, recent.id] } }, data: { stage: "DOCUMENTS_RECEIVED" } });
  return { clientId, old, recent };
}

beforeAll(async () => {
  manager = await staff("MANAGER", "EN Manager");
  partner = await staff("PARTNER", "EN Partner");
  intake = await staff("AUDIT_ADMIN_ASSISTANT", "EN Intake");
  oldPic = await staff("SENIOR_1", "EN Old PIC");
  oldJunior = await staff("JUNIOR_1", "EN Old Junior");
  newPic = await staff("SENIOR_2", "EN New PIC");
  stranger = await staff("SENIOR_1", "EN Stranger");
});

describe("people kept on for an older period act only on that period (database)", { timeout: 30000 }, () => {
  it("is set up as expected: the old PIC and Junior are kept on for 2025 only", async () => {
    const { clientId, old } = await twoPeriods();
    const kept = await db.clientAssignedStaff.findMany({ where: { clientId, retainedForPeriodId: { not: null } }, select: { staffId: true, retainedForPeriodId: true } });
    expect(kept.map((row) => row.staffId).sort()).toEqual([oldJunior.id, oldPic.id].sort());
    expect(new Set(kept.map((row) => row.retainedForPeriodId))).toEqual(new Set([old.periodId]));
  });

  it("audit stage move: the old PIC may move the 2025 job but not the 2026 job; the new PIC may move both", async () => {
    const { old, recent } = await twoPeriods();
    expect(await moveAuditStage(oldPic, recent.id, move("DOCUMENTS_RECEIVED"))).toMatchObject(denied);
    expect(await moveAuditStage(oldJunior, recent.id, move("DOCUMENTS_RECEIVED"))).toMatchObject(denied);
    expect(await moveAuditStage(oldPic, old.id, move("DOCUMENTS_RECEIVED"))).toMatchObject({ ok: true });
    expect(await moveAuditStage(newPic, recent.id, move("DOCUMENTS_RECEIVED"))).toMatchObject({ ok: true });
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: recent.id } })).stage).not.toBe("DOCUMENTS_RECEIVED");
  });

  it("timesheet: the old Junior may log time to 2025, not to 2026; a stranger to neither", async () => {
    const { old, recent } = await twoPeriods();
    const entry = (jobId: string) => ({ date: "2026-12-01", category: "WORK", jobId, hours: "1", note: "Work" });
    expect(await addTimesheetEntry(oldJunior, entry(old.id))).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(oldJunior, entry(recent.id))).toMatchObject({ ok: false });
    expect(await addTimesheetEntry(stranger, entry(old.id))).toMatchObject({ ok: false });
    // The standing team keeps its existing right to the older job.
    expect(await addTimesheetEntry(newPic, entry(old.id))).toMatchObject({ ok: true });
  });

  it("tax: the old PIC may work the 2025 Form C, but not a calendar-year return or the 2026 return", async () => {
    const { clientId, old, recent } = await twoPeriods();
    // Form C opens from the audit, as it does when the audit is final.
    expect(await db.$transaction((tx) => openFormCForAudit(tx, manager.id, clientId, 2025, old.id))).toBe(true);
    expect(await db.$transaction((tx) => openFormCForAudit(tx, manager.id, clientId, 2026, recent.id))).toBe(true);
    // Opening the FY2025 Form C automatically must not re-record FY2025 under today's team (a silent transfer).
    const t25 = await db.periodTeam.findFirstOrThrow({ where: { periodId: old.periodId! }, orderBy: { recordedAt: "desc" } });
    expect(t25.seniorId).toBe(oldPic.id);
    expect(await createTaxJob(manager, clientId, { form: "FORM_E", year: 2026 })).toMatchObject({ ok: true });
    const c25 = await db.taxJob.findFirstOrThrow({ where: { clientId, form: "FORM_C", periodEnd: new Date("2025-12-31T00:00:00Z") } });
    const c26 = await db.taxJob.findFirstOrThrow({ where: { clientId, form: "FORM_C", periodEnd: new Date("2026-12-31T00:00:00Z") } });
    const e26 = await db.taxJob.findFirstOrThrow({ where: { clientId, form: "FORM_E" } });
    expect(c25.periodId).not.toBeNull();
    expect(await setTaxDocsReceived(oldPic, c25.id, true)).toMatchObject({ ok: true });
    expect(await setTaxDocsReceived(oldPic, c26.id, true)).toMatchObject({ ok: false });
    expect(await setTaxDocsReceived(oldPic, e26.id, true)).toMatchObject({ ok: false });
    expect(await setTaxDocsReceived(newPic, e26.id, true)).toMatchObject({ ok: true });
    const tax = (taxJobId: string) => ({ date: "2026-12-01", category: "WORK", taxJobId, hours: "1", note: "Tax" });
    expect(await addTimesheetEntry(oldJunior, tax(c25.id))).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(oldJunior, tax(c26.id))).toMatchObject({ ok: false });
  });

  it("notes: the old Junior may write on the 2025 job but not on the 2026 job", async () => {
    const { clientId, old, recent } = await twoPeriods();
    expect(await addInternalNote(oldJunior, { clientId, jobId: old.id }, { body: "Bank letter chased" })).toMatchObject({ ok: true });
    expect(await addInternalNote(oldJunior, { clientId, jobId: recent.id }, { body: "Not mine" })).toMatchObject({ ok: false });
  });

  it("access ends when the 2025 period is finished: the old PIC may then act on nothing", async () => {
    const { clientId, old } = await twoPeriods();
    await db.auditJob.update({ where: { id: old.id }, data: { stage: "DESPATCH" } });
    const { syncAllRetainedAccess } = await import("@/lib/periods/access");
    await syncAllRetainedAccess();
    expect(await db.clientAssignedStaff.count({ where: { clientId, staffId: oldPic.id } })).toBe(0);
    // The history stays.
    expect(await db.periodTeam.count({ where: { periodId: old.periodId! } })).toBeGreaterThan(0);
  });
});
