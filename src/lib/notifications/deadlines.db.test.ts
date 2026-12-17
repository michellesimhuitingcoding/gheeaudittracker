import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { raiseDeadlineReminders } from "@/lib/notifications/deadlines";
import { deadlineLevel } from "@/lib/notifications/rules";

const tag = () => randomUUID().slice(0, 8);
const day = (value: string) => new Date(`${value}T00:00:00Z`);

async function staff(role: Role, name: string) {
  const id = tag();
  return db.staff.create({ data: { staffId: id, name, email: `${id}@ghee.test`, role, passwordHash: "x" } });
}

describe("deadline reminders (database)", () => {
  it("picks the level from the days left", () => {
    expect([8, 7, 2, 1, 0, -1].map((left) => deadlineLevel(left))).toEqual([null, "DEADLINE_WEEK", "DEADLINE_WEEK", "DEADLINE_DAY", "DEADLINE_DAY", "DEADLINE_OVERDUE"]);
  });

  it("reminds at 7 days, 1 day and overdue, once each, and closes when the date changes or it is filed", async () => {
    const manager = await staff("MANAGER", "Due Manager");
    const senior = await staff("SENIOR_1", "Due Senior");
    const client = await db.client.create({
      data: { name: `Due Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, seniorId: senior.id, services: ["TAX", "AUDIT"] },
    });
    const job = await db.taxJob.create({ data: { clientId: client.id, form: "FORM_C", periodEnd: day("2025-12-31"), dueDate: day("2026-07-31"), createdById: manager.id } });
    const open = async () =>
      (await db.notification.findMany({ where: { taxJobId: job.id, closedAt: null }, orderBy: { recipientId: "asc" } })).map((n) => `${n.kind} ${n.recipientId === senior.id ? "senior" : "manager"}`).sort();
    const run = (on: string) => raiseDeadlineReminders(new Date(`${on}T04:00:00Z`));

    await run("2026-07-20");
    expect(await open()).toEqual([]);
    await run("2026-07-24");
    await run("2026-07-25");
    expect(await open()).toEqual(["DEADLINE_WEEK senior"]);
    await run("2026-07-30");
    expect(await open()).toEqual(["DEADLINE_DAY manager", "DEADLINE_DAY senior"]);
    await run("2026-08-01");
    await run("2026-08-02");
    expect(await open()).toEqual(["DEADLINE_OVERDUE manager", "DEADLINE_OVERDUE senior"]);
    expect(await db.notification.count({ where: { taxJobId: job.id } })).toBe(5);
    // A new date closes the old reminder.
    await db.taxJob.update({ where: { id: job.id }, data: { dueDate: day("2026-09-30") } });
    await run("2026-08-03");
    expect(await open()).toEqual([]);
    await run("2026-09-25");
    expect(await open()).toEqual(["DEADLINE_WEEK senior"]);
    await db.taxJob.update({ where: { id: job.id }, data: { stage: "FILED" } });
    await run("2026-09-26");
    expect(await open()).toEqual([]);

    // Pre-audit deadline, until fieldwork starts.
    const audit = await db.auditJob.create({ data: { clientId: client.id, year: 2026, stage: "PRE_AUDIT", preAuditDeadline: day("2026-10-10"), createdById: manager.id } });
    await run("2026-10-05");
    expect(await db.notification.count({ where: { jobId: audit.id, kind: "DEADLINE_WEEK", closedAt: null } })).toBe(1);
    await db.auditJob.update({ where: { id: audit.id }, data: { stage: "IN_PROGRESS" } });
    await run("2026-10-06");
    expect(await db.notification.count({ where: { jobId: audit.id, closedAt: null } })).toBe(0);
  });
});
