import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { confirmBasisPeriod, createTaxJob } from "@/lib/tax/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, other: Person, partner: Person, senior: Person;
async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `BP-${id}`, name, email: `bp-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
const company = () => db.client.create({ data: { name: `BP Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id, services: ["TAX"] } });
const day = (d: Date | null | undefined) => d?.toISOString().slice(0, 10);

beforeAll(async () => {
  manager = await staff("MANAGER", "BP Manager");
  other = await staff("MANAGER", "BP Other");
  partner = await staff("PARTNER", "BP Partner");
  senior = await staff("SENIOR_1", "BP Senior");
});

describe("CP204 follows the real basis period (database)", () => {
  it("works a normal 12-month period to LHDN's example method (31 days before the first day)", async () => {
    const co = await company();
    expect(await createTaxJob(manager, co.id, { form: "CP204", year: 2027 })).toMatchObject({ ok: true });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: co.id, form: "CP204" } });
    expect(day(job.dueDate)).toBe("2026-12-01");
    const reminders = await db.taxRevisionReminder.findMany({ where: { taxJobId: job.id }, orderBy: { month: "asc" } });
    expect(reminders.map((r) => [r.month, day(r.dueOn)])).toEqual([[6, "2027-06-15"], [9, "2027-09-15"], [11, "2027-11-15"]]);
  });

  it("counts a short period from its real start, drops a revision month it does not reach, and asks for confirmation", async () => {
    const co = await company();
    // A year end change: the period to 30/06/2026, then a short one to 31/12/2026.
    expect(await createTaxJob(manager, co.id, { form: "FORM_C", year: 2026, periodEnd: "2026-06-30" })).toMatchObject({ ok: true });
    expect(await createTaxJob(manager, co.id, { form: "FORM_C", year: 2026, periodEnd: "2026-12-31" })).toMatchObject({ ok: true });
    expect(await createTaxJob(manager, co.id, { form: "CP204", year: 2026, periodEnd: "2026-12-31" })).toMatchObject({ ok: true });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: co.id, form: "CP204", periodEnd: new Date("2026-12-31T00:00:00Z") } });
    // 30 days before 01/07/2026, not 30 days before 01/01/2026.
    expect(day(job.dueDate)).toBe("2026-05-31");
    const reminders = await db.taxRevisionReminder.findMany({ where: { taxJobId: job.id }, orderBy: { month: "asc" } });
    expect(reminders.map((r) => [r.month, day(r.dueOn)])).toEqual([[6, "2026-12-15"]]);
    // Authorised confirmation only; a note is required; the dates do not change.
    expect(await confirmBasisPeriod(other, job.id, "PR 6/2021")).toMatchObject({ ok: false });
    expect(await confirmBasisPeriod(senior, job.id, "PR 6/2021")).toMatchObject({ ok: false });
    expect(await confirmBasisPeriod(manager, job.id, "")).toMatchObject({ ok: false });
    expect(await confirmBasisPeriod(manager, job.id, "Checked against LHDN letter")).toMatchObject({ ok: true });
    const after = await db.taxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect([after.basisConfirmedById, day(after.dueDate)]).toEqual([manager.id, "2026-05-31"]);
    // A normal period has nothing to confirm.
    const normal = await db.taxJob.findFirstOrThrow({ where: { clientId: co.id, form: "FORM_C", periodEnd: new Date("2026-06-30T00:00:00Z") } });
    expect(await confirmBasisPeriod(manager, normal.id, "x y z")).toMatchObject({ ok: false });
  });

  it("tracks CP204B as its own job, due 30 days before the closing date it relates to (PR 6/2021 examples 6 and 7)", async () => {
    const co = await company();
    // Shortened period ending 30/09/2021, and an extended period originally ending 31/03/2021.
    expect(await createTaxJob(manager, co.id, { form: "CP204B", year: 2021, periodEnd: "2021-09-30" })).toMatchObject({ ok: true });
    expect(await createTaxJob(manager, co.id, { form: "CP204B", year: 2021, periodEnd: "2021-03-31" })).toMatchObject({ ok: true });
    const jobs = await db.taxJob.findMany({ where: { clientId: co.id, form: "CP204B" }, orderBy: { periodEnd: "asc" } });
    expect(jobs.map((j) => day(j.dueDate))).toEqual(["2021-02-28", "2021-08-30"]);
    // A CP204B closing date is not a financial period: it adds none, so it cannot change another job's basis period.
    expect(jobs.every((j) => j.periodId === null)).toBe(true);
    expect(await db.financialPeriod.count({ where: { clientId: co.id } })).toBe(0);
    expect(await db.taxRevisionReminder.count({ where: { taxJobId: { in: jobs.map((j) => j.id) } } })).toBe(0);
  });

  it("records a confirmed combined basis period and YA (PR 8/2014 example 6) without making another return", async () => {
    const co = await company();
    // Accounting periods 01/03/2014 to 31/12/2014 and 01/01/2015 to 31/12/2015 form one 22-month basis period for YA 2015.
    expect(await createTaxJob(manager, co.id, { form: "CP204", year: 2015, periodEnd: "2015-12-31" })).toMatchObject({ ok: true });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: co.id, form: "CP204" } });
    const before = await db.taxJob.count({ where: { clientId: co.id } });
    expect(await confirmBasisPeriod(other, job.id, { note: "PR 8/2014 example 6", start: "2014-03-01", end: "2015-12-31", ya: "2015" })).toMatchObject({ ok: false });
    expect(await confirmBasisPeriod(manager, job.id, { note: "PR 8/2014 example 6", start: "2015-12-31", end: "2014-03-01" })).toMatchObject({ ok: false });
    expect(await confirmBasisPeriod(manager, job.id, { note: "PR 8/2014 example 6", start: "2014-03-01", end: "2015-12-31", ya: "2015" })).toMatchObject({ ok: true });
    const after = await db.taxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect([day(after.basisStart), day(after.basisEnd), after.basisYa]).toEqual(["2014-03-01", "2015-12-31", 2015]);
    // The deadline and the unanswered revision reminders now follow the confirmed start, 31 days before 01/03/2014 and the 6th, 9th, 11th months from it.
    expect(day(after.dueDate)).toBe("2014-01-29");
    const reminders = await db.taxRevisionReminder.findMany({ where: { taxJobId: job.id }, orderBy: { month: "asc" } });
    expect(reminders.map((r) => [r.month, day(r.dueOn)])).toEqual([[6, "2014-08-15"], [9, "2014-11-15"], [11, "2015-01-15"]]);
    // Nothing else was created or changed.
    expect(await db.taxJob.count({ where: { clientId: co.id } })).toBe(before);
  });

  it("leaves a due date that was changed by hand alone when the basis is confirmed", async () => {
    const co = await company();
    expect(await createTaxJob(manager, co.id, { form: "CP204", year: 2026, periodEnd: "2026-12-31" })).toMatchObject({ ok: true });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: co.id, form: "CP204" } });
    await db.taxJob.update({ where: { id: job.id }, data: { dueDate: new Date("2026-02-15T00:00:00Z"), dueDateEditedAt: new Date(), dueDateReason: "Announced extension" } });
    expect(await confirmBasisPeriod(partner, job.id, { note: "Checked with LHDN letter", start: "2026-03-01", end: "2026-12-31" })).toMatchObject({ ok: true });
    const after = await db.taxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect([day(after.dueDate), day(after.calculatedDueDate)]).toEqual(["2026-02-15", "2026-01-29"]);
  });
});
