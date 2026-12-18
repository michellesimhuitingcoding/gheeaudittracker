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
    expect(await markTimeBilled(admin, rows[0].id)).toMatchObject({ ok: true });
    expect(await db.timeBilling.count({ where: { groupId: rows[0].groupId, billedAt: null } })).toBe(0);
    expect(await open()).toHaveLength(0);
  });
});

describe("admin work on a closed company (database)", () => {
  const work = (closedId: string, date: string, extra: Record<string, unknown> = {}) => ({ date, category: "WORK", clientId: closedId, hours: "2", note: "Clearance letter", ...extra });

  it("takes time against a company that has changed auditor, then settles it with the Manager", async () => {
    const closed = await db.client.create({
      data: { name: `Closed Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, seniorId: senior.id, services: ["AUDIT"], status: "INACTIVE" },
    });
    // Only for companies that are finished, and only for people on the company.
    expect(await addTimesheetEntry(senior, work(clientId, "2026-01-05"))).toMatchObject({ ok: false });
    expect(await addTimesheetEntry(junior, work(closed.id, "2026-01-05"))).toMatchObject({ ok: false });
    expect(await addTimesheetEntry(senior, work(closed.id, "2026-01-05", { category: "OT" }))).toMatchObject({ ok: false });
    expect(await addTimesheetEntry(senior, work(closed.id, "2026-01-05"))).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(senior, work(closed.id, "2026-01-06", { hours: "1" }))).toMatchObject({ ok: true });

    // Only the company's Manager settles it, and something has to be entered.
    expect(await sendAdminWorkBill(senior, closed.id, { amount: "300" }, now)).toMatchObject({ ok: false });
    expect(await sendAdminWorkBill(otherManager, closed.id, { amount: "300" }, now)).toMatchObject({ ok: false });
    expect(await sendAdminWorkBill(manager, closed.id, {}, now)).toMatchObject({ ok: false });
    expect(await sendAdminWorkBill(manager, closed.id, { amount: "300" }, now)).toMatchObject({ ok: true });
    const waiting = await db.timeBilling.findFirstOrThrow({ where: { clientId: closed.id } });
    expect([Number(waiting.hours), Number(waiting.amount), waiting.billedAt]).toEqual([3, 300, null]);
    expect((await db.notification.findMany({ where: { clientId: closed.id, kind: "TIME_TO_BILL", recipientId: admin.id } })).length).toBe(1);

    // Time up to the day it was sent is locked; Admin alone marks it billed.
    expect(await addTimesheetEntry(senior, work(closed.id, "2026-01-06"))).toMatchObject({ ok: false });
    expect(await markTimeBilled(manager, waiting.id)).toMatchObject({ ok: false });
    expect(await markTimeBilled(admin, waiting.id)).toMatchObject({ ok: true });

    // Later time starts the next round, which can be left as no charge.
    expect(await addTimesheetEntry(senior, work(closed.id, "2026-01-07"))).toMatchObject({ ok: true });
    expect(await sendAdminWorkBill(manager, closed.id, { noCharge: true }, new Date("2026-01-08T04:00:00Z"))).toMatchObject({ ok: true });
    const free = await db.timeBilling.findFirstOrThrow({ where: { clientId: closed.id, amount: 0 } });
    expect([Number(free.hours), free.billedAt === null]).toEqual([2, false]);
    expect(await sendAdminWorkBill(manager, closed.id, { noCharge: true }, new Date("2026-01-09T04:00:00Z"))).toMatchObject({ ok: false });
  });
});
