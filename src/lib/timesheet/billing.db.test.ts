import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { confirmPreAuditDeadline } from "@/lib/jobs/deadline";
import { assignJobTeam } from "@/lib/jobs/team";
import { addInternalNote } from "@/lib/notes/service";
import { markTimeBilled, sendBillFigure, setTimeLock } from "@/lib/timesheet/billing";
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

  it("sends Admin the Manager's figure, replaces it until billed, and closes the notice", async () => {
    expect(await sendBillFigure(senior, { jobId }, "5000", now)).toMatchObject({ ok: false });
    expect(await sendBillFigure(manager, { jobId }, "0", now)).toMatchObject({ ok: false });
    expect(await sendBillFigure(manager, { jobId }, "5000", now)).toMatchObject({ ok: true });
    expect(await sendBillFigure(manager, { jobId }, "4500.50", now)).toMatchObject({ ok: true });
    const rows = await db.timeBilling.findMany({ where: { jobId } });
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].amount)).toBe(4500.5);
    expect((await notices(admin.id, "TIME_TO_BILL")).filter((row) => row.closedAt === null)).toHaveLength(1);

    expect(await markTimeBilled(senior, rows[0].id)).toMatchObject({ ok: false });
    expect(await markTimeBilled(admin, rows[0].id)).toMatchObject({ ok: true });
    expect((await notices(admin.id, "TIME_TO_BILL")).filter((row) => row.closedAt === null)).toHaveLength(0);
  });
});
