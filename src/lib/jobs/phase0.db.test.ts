import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { createAuditJob, completeAdminStep } from "@/lib/jobs/service";
import { createTaxJob, completeTaxAdminStep } from "@/lib/tax/service";
import { openedToday, undoOpenedJob } from "@/lib/jobs/group-open";
import { markTimeBilled, sendCompanyBill } from "@/lib/timesheet/billing";
import { addTimesheetEntry } from "@/lib/timesheet/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, senior: Person, admin: Person, auditAdmin: Person, masterAdmin: Person;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({ data: { staffId: `P0-${id}`, name, email: `p0-${id}@example.com`, role, passwordHash: "x" } });
  return { id: member.id, role };
}

async function company(extra: Record<string, unknown> = {}, services: ("AUDIT" | "TAX")[] = ["AUDIT", "TAX"]) {
  return db.client.create({
    data: { name: `P0 Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, seniorId: senior.id, services, ...extra },
  });
}

beforeAll(async () => {
  manager = await staff("MANAGER", "P0 Manager");
  senior = await staff("SENIOR_1", "P0 Senior");
  admin = await staff("ADMIN", "P0 Admin");
  auditAdmin = await staff("AUDIT_ADMINISTRATIVE", "P0 Audit Admin");
  masterAdmin = await staff("MASTER_ADMIN", "P0 Master");
});

describe("billing and the job's billed date are one record (database)", () => {
  it("marks the audit and tax jobs billed when Admin records the invoice, and completes the audit after printing", async () => {
    const co = await company();
    const audit = await db.auditJob.create({ data: { clientId: co.id, year: 2024, stage: "PRINTING", printedAt: new Date("2026-12-01"), createdById: manager.id } });
    const tax = await db.taxJob.create({ data: { clientId: co.id, form: "FORM_C", periodEnd: new Date("2024-12-31"), stage: "PRINTING", createdById: manager.id } });
    expect(await sendCompanyBill(manager, co.id, 2024, { audit: "3000", tax: "1000" })).toMatchObject({ ok: true });
    const rows = await db.timeBilling.findMany({ where: { clientId: null, OR: [{ jobId: audit.id }, { taxJobId: tax.id }] } });
    expect(rows).toHaveLength(2);
    // Nothing is billed yet: a pending instruction is not a bill.
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: audit.id } })).billedAt).toBeNull();

    expect(await markTimeBilled(admin, rows[0].id, "")).toMatchObject({ ok: false, fieldErrors: { invoiceNo: expect.any(Array) } });
    expect(await markTimeBilled(admin, rows[0].id, "INV-100")).toMatchObject({ ok: true });
    const after = await db.auditJob.findUniqueOrThrow({ where: { id: audit.id } });
    expect(after.billedAt).not.toBeNull();
    expect(after.stage).toBe("DESPATCH");
    expect((await db.taxJob.findUniqueOrThrow({ where: { id: tax.id } })).billedAt).not.toBeNull();
    // Recording it again does nothing twice.
    expect(await markTimeBilled(admin, rows[0].id, "INV-100")).toMatchObject({ ok: false });
    expect(await db.auditStageChange.count({ where: { jobId: audit.id, toStage: "DESPATCH" } })).toBe(1);
  });

  it("keeps the job at printing when the bill is recorded before the report is printed", async () => {
    const co = await company();
    const audit = await db.auditJob.create({ data: { clientId: co.id, year: 2023, stage: "PRINTING", createdById: manager.id } });
    await sendCompanyBill(manager, co.id, 2023, { audit: "500" });
    const row = await db.timeBilling.findFirstOrThrow({ where: { jobId: audit.id } });
    expect(await markTimeBilled(admin, row.id, "INV-200")).toMatchObject({ ok: true });
    expect(await db.auditJob.findUniqueOrThrow({ where: { id: audit.id } })).toMatchObject({ stage: "PRINTING" });
    expect(await completeAdminStep(auditAdmin, audit.id, "PRINTING", "2026-12-02")).toMatchObject({ ok: true });
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: audit.id } })).stage).toBe("DESPATCH");
  });

  it("refuses the job's Bill raised button while a bill waits on the Billing page, and lets a Master Admin settle it with a reason", async () => {
    const co = await company();
    const audit = await db.auditJob.create({ data: { clientId: co.id, year: 2022, stage: "PRINTING", printedAt: new Date("2026-12-01"), createdById: manager.id } });
    await sendCompanyBill(manager, co.id, 2022, { audit: "800" });
    expect(await completeAdminStep(admin, audit.id, "BILL", "2026-12-03")).toMatchObject({ ok: false, error: expect.stringContaining("Billing page") });
    expect(await completeAdminStep(masterAdmin, audit.id, "BILL", "2026-12-03", { invoiceNo: "INV-300" })).toMatchObject({ ok: false, fieldErrors: { reason: expect.any(Array) } });
    expect(await completeAdminStep(masterAdmin, audit.id, "BILL", "2026-12-03", { reason: "Admin on leave" })).toMatchObject({ ok: false, fieldErrors: { invoiceNo: expect.any(Array) } });
    expect(await completeAdminStep(masterAdmin, audit.id, "BILL", "2026-12-03", { reason: "Admin on leave", invoiceNo: "INV-300" })).toMatchObject({ ok: true });
    // Both records agree.
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: audit.id } })).billedAt).not.toBeNull();
    expect(await db.timeBilling.findFirstOrThrow({ where: { jobId: audit.id } })).toMatchObject({ invoiceNo: "INV-300", billedById: masterAdmin.id });
    expect(await db.auditLog.count({ where: { actorId: masterAdmin.id, action: "TIMESHEET_TIME_BILLED" } })).toBeGreaterThanOrEqual(1);
  });

  it("still lets Admin raise the bill on the job when no bill is waiting", async () => {
    const co = await company();
    const audit = await db.auditJob.create({ data: { clientId: co.id, year: 2021, stage: "PRINTING", createdById: manager.id } });
    expect(await completeAdminStep(admin, audit.id, "BILL", "2026-12-03")).toMatchObject({ ok: true });
  });

  it("keeps a pending audit bill when only the tax bill is sent, and sends both to Admin as one bill", async () => {
    const co = await company();
    const audit = await db.auditJob.create({ data: { clientId: co.id, year: 2020, createdById: manager.id } });
    const tax = await db.taxJob.create({ data: { clientId: co.id, form: "FORM_C", periodEnd: new Date("2020-12-31"), createdById: manager.id } });
    await sendCompanyBill(manager, co.id, 2020, { audit: "1000", tax: "200" });
    expect(await sendCompanyBill(manager, co.id, 2020, { tax: "250" })).toMatchObject({ ok: true });
    const pending = await db.timeBilling.findMany({ where: { billedAt: null, OR: [{ jobId: audit.id }, { taxJobId: tax.id }] } });
    expect(pending.map((row) => [row.jobId ? "audit" : "tax", Number(row.amount)]).sort()).toEqual([["audit", 1000], ["tax", 250]]);
    expect(new Set(pending.map((row) => row.groupId)).size).toBe(1);
    // Sending the audit part again replaces only the audit part.
    await sendCompanyBill(manager, co.id, 2020, { audit: "900" });
    const again = await db.timeBilling.findMany({ where: { billedAt: null, OR: [{ jobId: audit.id }, { taxJobId: tax.id }] } });
    expect(again.map((row) => [row.jobId ? "audit" : "tax", Number(row.amount)]).sort()).toEqual([["audit", 900], ["tax", 250]]);
  });

  it("settles a tax job's closing step the same way", async () => {
    const co = await company();
    const tax = await db.taxJob.create({ data: { clientId: co.id, form: "FORM_C", periodEnd: new Date("2019-12-31"), stage: "PRINTING", printedAt: new Date("2026-12-01"), createdById: manager.id } });
    await sendCompanyBill(manager, co.id, 2019, { tax: "400" });
    expect(await completeTaxAdminStep(admin, tax.id, "BILL", "2026-12-03")).toMatchObject({ ok: false });
    const row = await db.timeBilling.findFirstOrThrow({ where: { taxJobId: tax.id } });
    expect(await markTimeBilled(admin, row.id, "INV-400")).toMatchObject({ ok: true });
    expect(await db.taxJob.findUniqueOrThrow({ where: { id: tax.id } })).toMatchObject({ stage: "DESPATCH" });
  });
});

describe("new jobs, undo and time on removed or busy jobs (database)", () => {
  it("does not open a new job for a company that is removed or has gone to another auditor", async () => {
    const removed = await company({ removedAt: new Date() });
    const gone = await company({ status: "INACTIVE" });
    for (const co of [removed, gone]) {
      expect(await createAuditJob(manager, co.id, { year: 2026 })).toMatchObject({ ok: false });
      expect(await createTaxJob(manager, co.id, { form: "FORM_C", year: 2026 })).toMatchObject({ ok: false });
    }
    // A company being struck off can still be worked on.
    const closing = await company();
    await db.closureCase.create({ data: { clientId: closing.id, type: "STRIKE_OFF", initiatedById: manager.id, updatedById: manager.id, applicationDate: new Date("2026-01-01") } });
    expect(await createAuditJob(manager, closing.id, { year: 2026 })).toMatchObject({ ok: true });
  });

  it("does not take new time for a removed company, but lets existing entries be corrected", async () => {
    const co = await company();
    const job = await db.auditJob.create({ data: { clientId: co.id, year: 2018, createdById: manager.id } });
    await db.clientAssignedStaff.create({ data: { clientId: co.id, staffId: senior.id } }).catch(() => undefined);
    const entry = { date: "2026-12-01", category: "WORK", jobId: job.id, hours: "1", note: "Work" };
    expect(await addTimesheetEntry(senior, entry)).toMatchObject({ ok: true });
    await db.client.update({ where: { id: co.id }, data: { removedAt: new Date() } });
    expect(await addTimesheetEntry(senior, { ...entry, date: "2026-12-02" })).toMatchObject({ ok: false });
  });

  it("saves one entry when the same form is sent twice, but two separate entries of the same hours both save", async () => {
    const co = await company();
    const job = await db.auditJob.create({ data: { clientId: co.id, year: 2017, createdById: manager.id } });
    const entry = { date: "2026-12-03", category: "WORK", jobId: job.id, hours: "0.5", note: "Same" };
    const first = await addTimesheetEntry(senior, { ...entry, submissionId: "tok-1" });
    const second = await addTimesheetEntry(senior, { ...entry, submissionId: "tok-1" });
    expect(first).toMatchObject({ ok: true });
    expect(second).toMatchObject({ ok: true });
    expect(await db.timesheetEntry.count({ where: { staffId: senior.id, jobId: job.id } })).toBe(1);
    // Two requests at the same moment.
    const both = await Promise.all([addTimesheetEntry(senior, { ...entry, submissionId: "tok-2" }), addTimesheetEntry(senior, { ...entry, submissionId: "tok-2" })]);
    expect(both.every((result) => result.ok)).toBe(true);
    expect(await db.timesheetEntry.count({ where: { staffId: senior.id, jobId: job.id } })).toBe(2);
    // A genuine second entry has its own token.
    expect(await addTimesheetEntry(senior, { ...entry, submissionId: "tok-3" })).toMatchObject({ ok: true });
    expect(await db.timesheetEntry.count({ where: { staffId: senior.id, jobId: job.id } })).toBe(3);
  });

  it("undoes a job opened today only while nothing has been done on it, and says why when it cannot", async () => {
    const co = await company();
    const fresh = await db.auditJob.create({ data: { clientId: co.id, year: 2016, createdById: manager.id } });
    const budgeted = await db.auditJob.create({ data: { clientId: co.id, year: 2015, createdById: manager.id, budgetHours: "5", budgetCost: "500" } });
    const moved = await db.auditJob.create({ data: { clientId: co.id, year: 2014, createdById: manager.id, stage: "DOCUMENTS_RECEIVED" } });
    const list = await openedToday(manager);
    const undoable = (id: string) => list.find((row) => row.id === id)?.undoable;
    expect([undoable(fresh.id), undoable(budgeted.id), undoable(moved.id)]).toEqual([true, false, false]);
    expect(await undoOpenedJob(manager, "audit", budgeted.id)).toMatchObject({ ok: false, error: expect.stringContaining("budget") });
    expect(await undoOpenedJob(manager, "audit", moved.id)).toMatchObject({ ok: false, error: expect.stringContaining("stage") });
    expect(await db.auditJob.count({ where: { id: { in: [budgeted.id, moved.id] } } })).toBe(2);
    expect(await undoOpenedJob(manager, "audit", fresh.id)).toMatchObject({ ok: true });
    expect(await db.auditJob.count({ where: { id: fresh.id } })).toBe(0);
  });
});
