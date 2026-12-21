import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { ambiguousYears, fyLabel } from "@/lib/periods/label";
import { companyBudget } from "@/lib/timesheet/company-budget";
import { sendCompanyBill } from "@/lib/timesheet/billing";
import { addTimesheetEntry } from "@/lib/timesheet/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, senior: Person;
const d = (s: string) => new Date(`${s}T00:00:00Z`);

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `BL-${id}`, name, email: `bl-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
// A company with two audit periods ending in 2026 (30 Jun and 31 Dec) and, optionally, a Form E for the calendar year.
async function twoPeriodCompany(withSecondPeriod = true) {
  const client = await db.client.create({ data: { name: `BL Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, seniorId: senior.id, services: ["AUDIT"] } });
  const p1 = await db.financialPeriod.create({ data: { clientId: client.id, endsOn: d("2026-06-30"), basis: "RECORDED" } });
  const p2 = withSecondPeriod ? await db.financialPeriod.create({ data: { clientId: client.id, endsOn: d("2026-12-31"), basis: "RECORDED" } }) : null;
  const a1 = await db.auditJob.create({ data: { clientId: client.id, year: 2026, periodId: p1.id, createdById: manager.id } });
  const a2 = p2 ? await db.auditJob.create({ data: { clientId: client.id, year: 2026, periodId: p2.id, createdById: manager.id } }) : null;
  const formE = await db.taxJob.create({ data: { clientId: client.id, form: "FORM_E", periodEnd: d("2026-12-31"), createdById: manager.id } });
  return { clientId: client.id, a1, a2, formE };
}

beforeAll(async () => {
  manager = await staff("MANAGER", "BL Manager");
  senior = await staff("SENIOR_1", "BL Senior");
});

describe("calendar-year returns and periods in the same year (database)", () => {
  it("gives each period its own bucket and puts the Form E in its own calendar-year bucket", async () => {
    const { clientId } = await twoPeriodCompany();
    const buckets = await companyBudget(clientId);
    expect(buckets.map((b) => b.periodEnd).sort()).toEqual(["2026-06-30", "2026-12-31", "CY-2026"]);
    const cy = buckets.find((b) => b.periodEnd === "CY-2026")!;
    expect(cy.title).toContain("calendar-year returns");
    expect(cy.lines.map((line) => line.kind)).toEqual(["tax"]);
    for (const end of ["2026-06-30", "2026-12-31"]) {
      const bucket = buckets.find((b) => b.periodEnd === end)!;
      expect(bucket.lines.map((line) => line.kind)).toEqual(["audit"]);
      expect(bucket.title).toContain("year end");
    }
  });

  it("bills the Form E only in the calendar-year instruction, once, and leaves period bills and earlier bills alone", async () => {
    const { clientId, a1, formE } = await twoPeriodCompany();
    const now = new Date("2026-12-21T04:00:00Z");
    expect(await addTimesheetEntry(senior, { date: "2026-12-15", category: "WORK", jobId: a1.id, hours: "2", note: "Fieldwork" })).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(senior, { date: "2026-12-15", category: "WORK", taxJobId: formE.id, hours: "1", note: "Form E" })).toMatchObject({ ok: true });

    // A tax charge cannot be put on a period that has no tax job of its own.
    expect(await sendCompanyBill(manager, clientId, "2026-06-30", { audit: "5000", tax: "900" }, now)).toMatchObject({ ok: false });
    expect(await sendCompanyBill(manager, clientId, "2026-06-30", { audit: "5000" }, now)).toMatchObject({ ok: true });
    // The period instruction carries the audit only: the Form E is not attached to a period.
    expect(await db.timeBilling.count({ where: { jobId: a1.id } })).toBe(1);
    expect(await db.timeBilling.count({ where: { taxJobId: formE.id } })).toBe(0);

    expect(await sendCompanyBill(manager, clientId, "CY-2026", { tax: "900" }, now)).toMatchObject({ ok: true });
    expect(await db.timeBilling.count({ where: { taxJobId: formE.id } })).toBe(1);
    // The calendar-year instruction has no audit, and the period bill is unchanged.
    expect(await sendCompanyBill(manager, clientId, "CY-2026", { audit: "100" }, now)).toMatchObject({ ok: false });
    expect(await db.timeBilling.count({ where: { jobId: a1.id } })).toBe(1);
    // Sending the calendar-year bill again replaces its unbilled amount instead of adding a second charge.
    expect(await sendCompanyBill(manager, clientId, "CY-2026", { tax: "950" }, now)).toMatchObject({ ok: true });
    const open = await db.timeBilling.findMany({ where: { taxJobId: formE.id, billedAt: null } });
    expect(open).toHaveLength(1);
    expect(Number(open[0].amount)).toBe(950);
  });

  it("keeps the Form E with the period when the company has only one period that year", async () => {
    const { clientId, a1, formE } = await twoPeriodCompany(false);
    const buckets = await companyBudget(clientId);
    expect(buckets.map((b) => b.periodEnd)).toEqual(["2026-06-30"]);
    const now = new Date("2026-12-21T04:00:00Z");
    expect(await addTimesheetEntry(senior, { date: "2026-12-15", category: "WORK", taxJobId: formE.id, hours: "1", note: "Form E" })).toMatchObject({ ok: true });
    expect(await sendCompanyBill(manager, clientId, "2026-06-30", { audit: "5000", tax: "900" }, now)).toMatchObject({ ok: true });
    expect(await db.timeBilling.count({ where: { jobId: a1.id } })).toBe(1);
    expect(await db.timeBilling.count({ where: { taxJobId: formE.id } })).toBe(1);
  });
});

describe("re-sending a bill (database)", () => {
  const now = new Date("2026-12-21T04:00:00Z");
  it("replaces only the part sent again while it is waiting, keeps unrelated waiting parts, and never touches an issued invoice", async () => {
    const { clientId, a1, formE } = await twoPeriodCompany(false);
    await db.taxJob.update({ where: { id: formE.id }, data: { periodId: (await db.financialPeriod.findFirstOrThrow({ where: { clientId } })).id } });
    expect(await addTimesheetEntry(senior, { date: "2026-12-15", category: "WORK", jobId: a1.id, hours: "2", note: "Fieldwork" })).toMatchObject({ ok: true });
    expect(await sendCompanyBill(manager, clientId, "2026-06-30", { audit: "5000", tax: "900" }, now)).toMatchObject({ ok: true });
    const waiting = () => db.timeBilling.findMany({ where: { OR: [{ jobId: a1.id }, { taxJobId: formE.id }] }, orderBy: { sentAt: "asc" } });
    const first = await waiting();
    expect(first).toHaveLength(2);
    const auditRow = first.find((row) => row.jobId === a1.id)!;
    // Sending only the tax part again: the audit part waiting for Admin stays exactly as it was.
    expect(await sendCompanyBill(manager, clientId, "2026-06-30", { tax: "1100" }, now)).toMatchObject({ ok: true });
    const second = await waiting();
    expect(second).toHaveLength(2);
    expect(second.find((row) => row.jobId === a1.id)).toMatchObject({ id: auditRow.id, amount: auditRow.amount });
    expect(Number(second.find((row) => row.taxJobId === formE.id)!.amount)).toBe(1100);
    // Admin issues the audit invoice. Sending the audit part again makes a new waiting part and leaves the issued one alone.
    await db.timeBilling.update({ where: { id: auditRow.id }, data: { billedAt: new Date("2026-12-20T00:00:00Z"), invoiceNo: "INV-1" } });
    expect(await sendCompanyBill(manager, clientId, "2026-06-30", { audit: "300" }, now)).toMatchObject({ ok: true });
    const issued = await db.timeBilling.findUniqueOrThrow({ where: { id: auditRow.id } });
    expect([Number(issued.amount), issued.invoiceNo, issued.billedAt !== null]).toEqual([5000, "INV-1", true]);
    expect(await db.timeBilling.count({ where: { jobId: a1.id, billedAt: null } })).toBe(1);
    expect(await db.timeBilling.count({ where: { taxJobId: formE.id, billedAt: null } })).toBe(1);
  });

  it("keeps a calendar-year instruction and the period instructions apart when each is re-sent", async () => {
    const { clientId, a1, a2, formE } = await twoPeriodCompany();
    expect(await sendCompanyBill(manager, clientId, "2026-06-30", { audit: "5000" }, now)).toMatchObject({ ok: true });
    expect(await sendCompanyBill(manager, clientId, "2026-12-31", { audit: "4000" }, now)).toMatchObject({ ok: true });
    expect(await sendCompanyBill(manager, clientId, "CY-2026", { tax: "900" }, now)).toMatchObject({ ok: true });
    expect(await sendCompanyBill(manager, clientId, "CY-2026", { tax: "950" }, now)).toMatchObject({ ok: true });
    expect(await sendCompanyBill(manager, clientId, "2026-06-30", { audit: "5100" }, now)).toMatchObject({ ok: true });
    const amount = async (where: object) => (await db.timeBilling.findMany({ where: { ...where, billedAt: null } })).map((row) => Number(row.amount));
    expect(await amount({ jobId: a1.id })).toEqual([5100]);
    expect(await amount({ jobId: a2!.id })).toEqual([4000]);
    expect(await amount({ taxJobId: formE.id })).toEqual([950]);
  });
});

describe("job labels (database)", () => {
  it("adds the year end only where a company has two audits in the same year", async () => {
    const { clientId, a1, a2 } = await twoPeriodCompany();
    const other = await db.client.create({ data: { name: `BL Plain ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, services: ["AUDIT"] } });
    const plain = await db.auditJob.create({ data: { clientId: other.id, year: 2026, createdById: manager.id } });
    const ambiguous = await ambiguousYears.call(null as never);
    expect(ambiguous.has(`${clientId}:2026`) || [...ambiguous].some((key) => key.includes(clientId))).toBe(true);
    const withPeriod = (job: { clientId: string; year: number }, end: string) => ({ ...job, period: { endsOn: d(end) } });
    expect(fyLabel(withPeriod(a1, "2026-06-30"), ambiguous)).toBe("FY 2026 (year end 30/06/2026)");
    expect(fyLabel(withPeriod(a2!, "2026-12-31"), ambiguous)).toBe("FY 2026 (year end 31/12/2026)");
    expect(fyLabel({ clientId: other.id, year: plain.year }, ambiguous)).toBe("FY 2026");
  });
});
