import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { confirmPreAuditDeadline } from "@/lib/jobs/deadline";
import { assignJobTeam } from "@/lib/jobs/team";
import { addInternalNote } from "@/lib/notes/service";
import { markTimeBilled, sendAdminWorkBill, sendCompanyBill, setTimeLock } from "@/lib/timesheet/billing";
import { addTimesheetEntry, removeTimesheetEntry } from "@/lib/timesheet/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, senior: Person, junior: Person, admin: Person, otherManager: Person;
let jobId: string, clientId: string;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({
    data: { staffId: `B-${id}`, name, email: `b-${id}@example.com`, role, passwordHash: "x" },
  });
  return { id: member.id, role };
}

const notices = (recipientId: string, kind: "NOTE_ADDED" | "TIME_TO_BILL" | "JOB_ASSIGNED") =>
  db.notification.findMany({ where: { recipientId, kind, clientId } });

const entry = (date: string) => ({ date, category: "WORK", jobId, hours: "3", note: "Fieldwork" });
const now = new Date("2026-01-06T04:00:00Z");

beforeAll(async () => {
  manager = await staff("MANAGER", "Bill Manager");
  senior = await staff("SENIOR_1", "Bill Senior");
  junior = await staff("JUNIOR_1", "Bill Junior");
  admin = await staff("ADMIN", "Bill Admin");
  otherManager = await staff("MANAGER", "Bill Other");
  const client = await db.client.create({
    data: { name: `Bill Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, seniorId: senior.id, services: ["AUDIT"] },
  });
  clientId = client.id;
  jobId = (await db.auditJob.create({ data: { clientId, year: 2025, createdById: manager.id } })).id;
});

describe("job page actions (database)", () => {
  it("lets only the client's Manager assign staff, and tells those added", async () => {
    const team = { seniorId: senior.id, assignedStaffIds: [junior.id] };
    expect(await assignJobTeam(otherManager, { jobId }, team)).toMatchObject({ ok: false });
    expect(await assignJobTeam(manager, { jobId }, team)).toMatchObject({ ok: true });
    expect(await notices(junior.id, "JOB_ASSIGNED")).toHaveLength(1);
    expect(await notices(senior.id, "JOB_ASSIGNED")).toHaveLength(0);
  });

  it("tells the Manager and the staff on the job about a note, not its author", async () => {
    expect(await addInternalNote(senior, { clientId, jobId }, { body: "Bank letter is in." })).toMatchObject({ ok: true });
    expect(await notices(manager.id, "NOTE_ADDED")).toHaveLength(1);
    expect(await notices(junior.id, "NOTE_ADDED")).toHaveLength(1);
    expect(await notices(senior.id, "NOTE_ADDED")).toHaveLength(0);
  });

  it("lets the client's Manager set the pre-audit deadline", async () => {
    expect(await confirmPreAuditDeadline(otherManager, jobId, { preAuditDeadline: "2026-03-01" })).toMatchObject({ ok: false });
    expect(await confirmPreAuditDeadline(manager, jobId, { preAuditDeadline: "2026-03-01" })).toMatchObject({ ok: true });
  });

  it("locks and unlocks time up to today, leaving later days open", async () => {
    expect(await addTimesheetEntry(senior, entry("2026-01-05"))).toMatchObject({ ok: true });
    expect(await setTimeLock(senior, { jobId }, true, now)).toMatchObject({ ok: false });
    expect(await setTimeLock(manager, { jobId }, true, now)).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(senior, entry("2026-01-06"))).toMatchObject({ ok: false });
    const logged = await db.timesheetEntry.findFirstOrThrow({ where: { jobId } });
    expect(await removeTimesheetEntry(senior, logged.id)).toMatchObject({ ok: false });
    expect(await addTimesheetEntry(senior, entry("2026-01-07"))).toMatchObject({ ok: true });

    expect(await setTimeLock(manager, { jobId }, false, now)).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(senior, entry("2026-01-06"))).toMatchObject({ ok: true });
  });

  it("sends Admin one bill for audit and tax services, replaces it until billed, and closes the notice", async () => {
    const { clientId, year } = await db.auditJob.findUniqueOrThrow({ where: { id: jobId }, select: { clientId: true, year: true } });
    const form = await db.taxJob.create({ data: { clientId, form: "FORM_C", periodEnd: new Date(`${year}-12-31`), createdById: manager.id } });

    expect(await sendCompanyBill(senior, clientId, year, { audit: "5000" }, now)).toMatchObject({ ok: false });
    expect(await sendCompanyBill(manager, clientId, year, { audit: "0" }, now)).toMatchObject({ ok: false });
    expect(await sendCompanyBill(manager, clientId, year, {}, now)).toMatchObject({ ok: false });
    expect(await sendCompanyBill(manager, clientId, year, { audit: "5000", tax: "900" }, now)).toMatchObject({ ok: true });
    expect(await sendCompanyBill(manager, clientId, year, { audit: "4500.50", tax: "1200" }, now)).toMatchObject({ ok: true });
    const rows = await db.timeBilling.findMany({ where: { OR: [{ jobId }, { taxJobId: form.id }] }, orderBy: { amount: "asc" } });
    expect(rows.map((row) => Number(row.amount))).toEqual([1200, 4500.5]);
    expect(rows[0].groupId).toBe(rows[1].groupId);
    const open = async () => (await notices(admin.id, "TIME_TO_BILL")).filter((row) => row.closedAt === null);
    expect(await open()).toHaveLength(1);
    expect((await open())[0].message).toContain("5,700.50");

    expect(await markTimeBilled(senior, rows[0].id)).toMatchObject({ ok: false });
    expect(await markTimeBilled(manager, rows[0].id)).toMatchObject({ ok: false });
    // Admin must give an invoice number for a charged bill.
    expect(await markTimeBilled(admin, rows[0].id)).toMatchObject({ ok: false });
    expect(await markTimeBilled(admin, rows[0].id, "bad;drop")).toMatchObject({ ok: false });
    expect(await markTimeBilled(admin, rows[0].id, "INV-001")).toMatchObject({ ok: true });
    expect(await db.timeBilling.count({ where: { groupId: rows[0].groupId, billedAt: null } })).toBe(0);
    expect(await db.timeBilling.count({ where: { groupId: rows[0].groupId, invoiceNo: "INV-001" } })).toBe(2);
    expect(await open()).toHaveLength(0);
  });

  it("needs a reason for no charge, and needs no invoice number when nothing is charged", async () => {
    const { clientId, year } = await db.auditJob.findUniqueOrThrow({ where: { id: jobId }, select: { clientId: true, year: true } });
    await db.timeBilling.deleteMany({ where: { jobId } });
    expect(await sendCompanyBill(manager, clientId, year, { auditNoCharge: true }, now)).toMatchObject({ ok: false });
    expect(await sendCompanyBill(manager, clientId, year, { auditNoCharge: true, auditReason: "ab" }, now)).toMatchObject({ ok: false });
    expect(await sendCompanyBill(manager, clientId, year, { auditNoCharge: true, auditReason: "Goodwill" }, now)).toMatchObject({ ok: true });
    const row = await db.timeBilling.findFirstOrThrow({ where: { jobId, billedAt: null } });
    expect(Number(row.amount)).toBe(0);
    expect(row.noChargeReason).toBe("Goodwill");
    expect(await markTimeBilled(admin, row.id)).toMatchObject({ ok: true });
  });
});

describe("admin work on a closed company (database)", () => {
  it("lets the company's Manager send Admin an amount, or no charge with a reason, with no hours kept", async () => {
    const closed = await db.client.create({
      data: { name: `Closed Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, seniorId: senior.id, services: ["AUDIT"], status: "INACTIVE" },
    });
    // Only the company's Manager or Partner, and something has to be entered.
    expect(await sendAdminWorkBill(senior, closed.id, { amount: "300" }, now)).toMatchObject({ ok: false });
    expect(await sendAdminWorkBill(otherManager, closed.id, { amount: "300" }, now)).toMatchObject({ ok: false });
    expect(await sendAdminWorkBill(manager, closed.id, {}, now)).toMatchObject({ ok: false, fieldErrors: { amount: expect.any(Array) } });
    expect(await sendAdminWorkBill(manager, closed.id, { amount: "300" }, now)).toMatchObject({ ok: true });
    const waiting = await db.timeBilling.findFirstOrThrow({ where: { clientId: closed.id } });
    expect([Number(waiting.hours), Number(waiting.amount), waiting.billedAt, waiting.jobId, waiting.taxJobId]).toEqual([0, 300, null, null, null]);
    expect((await db.notification.findMany({ where: { clientId: closed.id, kind: "TIME_TO_BILL", recipientId: admin.id } })).length).toBe(1);

    // Sending again before it is billed replaces it.
    expect(await sendAdminWorkBill(manager, closed.id, { amount: "350" }, now)).toMatchObject({ ok: true });
    expect((await db.timeBilling.findMany({ where: { clientId: closed.id } })).map((row) => Number(row.amount))).toEqual([350]);
    expect((await db.notification.findMany({ where: { clientId: closed.id, kind: "TIME_TO_BILL", closedAt: null, recipientId: admin.id } })).length).toBe(1);

    // Only Admin marks it billed, and a charged bill needs an invoice number.
    const row = await db.timeBilling.findFirstOrThrow({ where: { clientId: closed.id } });
    expect(await markTimeBilled(manager, row.id, "INV-9")).toMatchObject({ ok: false });
    expect(await markTimeBilled(admin, row.id)).toMatchObject({ ok: false, fieldErrors: { invoiceNo: expect.any(Array) } });
    expect(await markTimeBilled(admin, row.id, "INV-9")).toMatchObject({ ok: true });
    expect((await db.timeBilling.findUniqueOrThrow({ where: { id: row.id } })).invoiceNo).toBe("INV-9");

    // No charge needs a reason, still goes to Admin to record, and needs no invoice number.
    expect(await sendAdminWorkBill(manager, closed.id, { noCharge: true }, now)).toMatchObject({ ok: false, fieldErrors: { reason: expect.any(Array) } });
    expect(await sendAdminWorkBill(manager, closed.id, { noCharge: true, reason: "Goodwill, long-time client" }, now)).toMatchObject({ ok: true });
    const free = await db.timeBilling.findFirstOrThrow({ where: { clientId: closed.id, billedAt: null } });
    expect([Number(free.amount), free.noChargeReason]).toEqual([0, "Goodwill, long-time client"]);
    expect(await markTimeBilled(admin, free.id)).toMatchObject({ ok: true, message: "Recorded as no charge." });
    expect(await db.timeBilling.count({ where: { clientId: closed.id } })).toBe(2);
  });
});
