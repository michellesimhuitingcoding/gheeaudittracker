import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { setTimeLock } from "@/lib/timesheet/billing";
import {
  addTimesheetEntry,
  removeTimesheetEntry,
  updateTimesheetEntry,
} from "@/lib/timesheet/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, partner: Person, senior: Person, outsider: Person, admin: Person, otherManager: Person, secretarial: Person;
let jobId: string;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({
    data: { staffId: `T-${id}`, name, email: `t-${id}@example.com`, role, passwordHash: "x" },
  });
  return { id: member.id, role };
}

const entry = (extra: Record<string, unknown> = {}) => ({
  date: "2026-01-05",
  category: "WORK",
  jobId,
  hours: "8",
  note: "Fieldwork",
  ...extra,
});

beforeAll(async () => {
  manager = await staff("MANAGER", "Time Manager");
  partner = await staff("PARTNER", "Time Partner");
  senior = await staff("SENIOR_1", "Time Senior");
  outsider = await staff("SENIOR_1", "Unassigned Time Senior");
  admin = await staff("ADMIN", "Time Admin");
  otherManager = await staff("MANAGER", "Other Time Manager");
  secretarial = await staff("SECRETARIAL", "Time Secretary");
  const client = await db.client.create({
    data: {
      name: `Time Co ${tag()}`,
      entityType: "SDN_BHD",
      fyeDay: 31,
      fyeMonth: 12,
      ownerId: manager.id,
      managerId: manager.id,
      partnerId: partner.id,
      seniorId: senior.id,
      services: ["AUDIT"],
    },
  });
  const job = await db.auditJob.create({ data: { clientId: client.id, year: 2025, createdById: manager.id } });
  jobId = job.id;
});

describe("timesheet (database)", () => {
  it("logs Work and Overtime only to jobs the person is assigned to", async () => {
    expect(await addTimesheetEntry(senior, entry())).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(partner, entry())).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(partner, entry({ category: "OT" }))).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(senior, entry({ category: "OT", date: "2026-01-08", hours: "2" }))).toMatchObject({ ok: true });

    const notAssigned = { ok: false, fieldErrors: { jobId: ["You can only log Work or Overtime to jobs you are assigned to."] } };
    expect(await addTimesheetEntry(outsider, entry())).toMatchObject(notAssigned);
    expect(await addTimesheetEntry(outsider, entry({ category: "OT" }))).toMatchObject(notAssigned);
    // Operational staff cannot widen it, even by sending the flag.
    expect(await addTimesheetEntry(outsider, entry({ includeAllFirm: "on" }))).toMatchObject(notAssigned);
    // Admin issues bills and keeps no timesheet.
    expect(await addTimesheetEntry(admin, entry())).toEqual({ ok: false, error: "Your role does not keep a timesheet." });
    // A Manager or a Partner covering another file says so with "Include all firm jobs".
    expect(await addTimesheetEntry(otherManager, entry())).toMatchObject(notAssigned);
    expect(await addTimesheetEntry(otherManager, entry({ category: "OT", includeAllFirm: "on" }))).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(secretarial, entry())).toEqual({ ok: false, error: "Your role does not keep a timesheet." });

    const logged = await db.auditLog.findFirstOrThrow({
      where: { action: "TIMESHEET_ENTRY_ADDED", actorId: senior.id },
    });
    expect(logged.changes).toMatchObject({ date: "2026-01-05", category: "Work", hours: 8 });
  });

  it("logs Admin & Internal Ops time without a job, with the AI-assisted flag", async () => {
    expect(
      await addTimesheetEntry(senior, entry({ date: "2026-01-09", category: "INTERNAL_AI_OPS", jobId: "", note: "" })),
    ).toMatchObject({ ok: false, fieldErrors: { note: ["Describe what you did."] } });
    const result = await addTimesheetEntry(
      senior,
      entry({
        date: "2026-01-09",
        category: "INTERNAL_AI_OPS",
        jobId: "",
        hours: "1.5",
        aiAssisted: "on",
        note: "Calling / Follow-up — Called client for bank statements",
      }),
    );
    expect(result).toMatchObject({ ok: true });
    const saved = await db.timesheetEntry.findFirstOrThrow({
      where: { staffId: senior.id, category: "INTERNAL_AI_OPS" },
    });
    expect(saved).toMatchObject({ jobId: null, aiAssisted: true });
    // Needs no assignment at all.
    expect(await addTimesheetEntry(outsider, entry({ category: "INTERNAL_AI_OPS", jobId: "" }))).toMatchObject({ ok: true });
  });

  it("logs time to a tax job under the same own-portfolio rule", async () => {
    const [mine] = await db.client.findMany({ where: { seniorId: senior.id, services: { has: "AUDIT" } }, take: 1 });
    const taxJob = await db.taxJob.create({
      data: {
        clientId: mine.id,
        form: "FORM_C",
        periodEnd: new Date("2026-12-31"),
        createdById: manager.id,
      },
    });
    const ok = await addTimesheetEntry(senior, { ...entry({ date: "2026-01-12", hours: "2" }), jobId: "", taxJobId: taxJob.id });
    expect(ok).toMatchObject({ ok: true });
    expect(await db.timesheetEntry.count({ where: { staffId: senior.id, taxJobId: taxJob.id } })).toBe(1);
    const logged = await db.auditLog.findFirstOrThrow({ where: { action: "TIMESHEET_ENTRY_ADDED", actorId: senior.id }, orderBy: { at: "desc" } });
    expect(String((logged.changes as { job: string }).job)).toContain("Form C 2026");

    expect(await addTimesheetEntry(outsider, { ...entry({ date: "2026-01-12" }), jobId: "", taxJobId: taxJob.id })).toMatchObject({
      ok: false,
      fieldErrors: { jobId: ["You can only log Work or Overtime to jobs you are assigned to."] },
    });
    expect(await addTimesheetEntry(senior, { ...entry({ date: "2026-01-12" }), jobId, taxJobId: taxJob.id })).toMatchObject({
      ok: false,
      fieldErrors: { jobId: ["Choose one job."] },
    });
  });

  it("caps a day at 24 hours", async () => {
    const date = "2026-01-06";
    expect(await addTimesheetEntry(manager, entry({ date, hours: "20" }))).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(manager, entry({ date, hours: "4.5" }))).toMatchObject({
      ok: false,
      fieldErrors: { hours: ["Only 4 more hours can be logged on this day."] },
    });
    expect(await addTimesheetEntry(manager, entry({ date, category: "TRAINING_CPD", hours: "4" }))).toMatchObject({
      ok: true,
    });
  });

  it("lets staff change and remove only their own entries", async () => {
    await addTimesheetEntry(senior, entry({ date: "2026-01-07", hours: "3" }));
    const own = await db.timesheetEntry.findFirstOrThrow({ where: { staffId: senior.id, date: new Date("2026-01-07") } });

    expect(await updateTimesheetEntry(manager, own.id, entry({ date: "2026-01-07" }))).toMatchObject({ ok: false });
    expect(await updateTimesheetEntry(senior, own.id, entry({ date: "2026-01-07", hours: "5" }))).toMatchObject({
      ok: true,
    });
    expect((await db.timesheetEntry.findUniqueOrThrow({ where: { id: own.id } })).hours.toString()).toBe("5");
    const updated = await db.auditLog.findFirstOrThrow({ where: { action: "TIMESHEET_ENTRY_UPDATED", entityId: own.id } });
    expect(updated.changes).toEqual({ hours: { from: 3, to: 5 } });

    expect(await removeTimesheetEntry(manager, own.id)).toMatchObject({ ok: false });
    expect(await removeTimesheetEntry(senior, own.id)).toMatchObject({ ok: true });
    expect(await db.timesheetEntry.findUnique({ where: { id: own.id } })).toBeNull();
    expect(
      await db.auditLog.findFirst({ where: { action: "TIMESHEET_ENTRY_REMOVED", entityId: own.id } }),
    ).not.toBeNull();
  });

  it("unlocks a job closed under the old whole-job lock", async () => {
    const client = await db.client.create({
      data: { name: `Lock Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, services: ["AUDIT"] },
    });
    const job = await db.auditJob.create({ data: { clientId: client.id, year: 2031, createdById: manager.id, timesheetLock: "BILLED", frozenHours: "4" } });
    expect(await setTimeLock(senior, { jobId: job.id }, false)).toMatchObject({ ok: false });
    expect(await setTimeLock(manager, { jobId: job.id }, true)).toMatchObject({ ok: false });
    expect(await setTimeLock(manager, { jobId: job.id }, false)).toMatchObject({ ok: true });
    expect(await db.auditJob.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ timesheetLock: "OPEN", frozenHours: null });
  });

  it("lets Audit Administrative log Accounting for a company, but never job time, and keeps it out of the budget", async () => {
    const aa = await staff("AUDIT_ADMINISTRATIVE", "Time Audit Administrative");
    const job = await db.auditJob.findUniqueOrThrow({ where: { id: jobId }, select: { clientId: true } });
    const accounting = (extra: Record<string, unknown> = {}) => ({ date: "2026-01-05", category: "ACCOUNTING", hours: "3", note: "Bank reconciliation", clientId: job.clientId, ...extra });

    expect(await addTimesheetEntry(aa, entry())).toMatchObject({ ok: false, fieldErrors: { category: ["You cannot log Work time."] } });
    expect(await addTimesheetEntry(aa, accounting({ note: "" }))).toMatchObject({ ok: false });
    expect(await addTimesheetEntry(aa, accounting({ clientId: "missing" }))).toMatchObject({ ok: false, fieldErrors: { clientId: ["Company not found."] } });
    expect(await addTimesheetEntry(aa, accounting())).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(aa, accounting({ clientId: "", hours: "1" }))).toMatchObject({ ok: true });
    // Nobody else may log Accounting.
    expect(await addTimesheetEntry(senior, accounting())).toMatchObject({ ok: false, fieldErrors: { category: ["You cannot log Accounting time."] } });

    const rows = await db.timesheetEntry.findMany({ where: { staffId: aa.id }, orderBy: { hours: "desc" } });
    expect(rows.map((row) => [row.category, row.clientId, row.jobId])).toEqual([["ACCOUNTING", job.clientId, null], ["ACCOUNTING", null, null]]);
    // Accounting time is not charged to the audit job.
    const onJob = await db.timesheetEntry.count({ where: { jobId, category: { in: ["WORK", "OT", "STOCK_COUNT", "CASH_COUNT", "PPE_SIGHTING"] }, staffId: aa.id } });
    expect(onJob).toBe(0);
  });
});
