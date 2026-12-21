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
  it("keeps a normal 12-month period exactly as before", async () => {
    const co = await company();
    expect(await createTaxJob(manager, co.id, { form: "CP204", year: 2027 })).toMatchObject({ ok: true });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: co.id, form: "CP204" } });
    expect(day(job.dueDate)).toBe("2026-12-02");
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
    expect(day(job.dueDate)).toBe("2026-06-01");
    const reminders = await db.taxRevisionReminder.findMany({ where: { taxJobId: job.id }, orderBy: { month: "asc" } });
    expect(reminders.map((r) => [r.month, day(r.dueOn)])).toEqual([[6, "2026-12-15"]]);
    // Authorised confirmation only; a note is required; the dates do not change.
    expect(await confirmBasisPeriod(other, job.id, "PR 6/2021")).toMatchObject({ ok: false });
    expect(await confirmBasisPeriod(senior, job.id, "PR 6/2021")).toMatchObject({ ok: false });
    expect(await confirmBasisPeriod(manager, job.id, "")).toMatchObject({ ok: false });
    expect(await confirmBasisPeriod(manager, job.id, "Checked against LHDN letter")).toMatchObject({ ok: true });
    const after = await db.taxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect([after.basisConfirmedById, day(after.dueDate)]).toEqual([manager.id, "2026-06-01"]);
    // A normal period has nothing to confirm.
    const normal = await db.taxJob.findFirstOrThrow({ where: { clientId: co.id, form: "FORM_C", periodEnd: new Date("2026-06-30T00:00:00Z") } });
    expect(await confirmBasisPeriod(manager, normal.id, "x y z")).toMatchObject({ ok: false });
  });

  it("tracks CP204B as its own job with no invented due date", async () => {
    const co = await company();
    expect(await createTaxJob(manager, co.id, { form: "CP204B", year: 2026 })).toMatchObject({ ok: true });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: co.id, form: "CP204B" } });
    expect(job.dueDate).toBeNull();
    expect(await db.taxRevisionReminder.count({ where: { taxJobId: job.id } })).toBe(0);
  });
});
