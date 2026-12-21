import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { createClient, updateClient } from "@/lib/clients/service";
import { bulkAssignClients } from "@/lib/clients/bulk";
import { createAuditJob } from "@/lib/jobs/service";
import { openGroup } from "@/lib/jobs/group-open";
import { toOpenFor } from "@/lib/jobs/to-open-service";
import { correctPeriod, periodsOf } from "@/lib/periods/service";
import { companyBudget } from "@/lib/timesheet/company-budget";
import { sendCompanyBill } from "@/lib/timesheet/billing";
import { createTaxJob } from "@/lib/tax/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, other: Person, partner: Person, master: Person, intake: Person, seniorA: Person, seniorB: Person, junior: Person;
async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `FB-${id}`, name, email: `fb-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
const input = (over: Record<string, unknown> = {}) => ({
  name: `FB Co ${tag()}`, entityType: "SDN_BHD", regNo: `FB${tag()}`, tin: "", fyeDay: "30", fyeMonth: "6", ownerId: manager.id, managerId: manager.id,
  partnerId: partner.id, seniorId: seniorA.id, services: ["AUDIT", "TAX"], dormant: false, status: "ACTIVE", prepareFormEA: false, auditFirmId: "audit_firm_internal", signingPartnerIds: [partner.id], ...over,
});
async function company(over: Record<string, unknown> = {}) {
  const data = input(over);
  const made = await createClient(intake, data);
  expect(made).toMatchObject({ ok: true });
  return { id: made.clientId!, data };
}
const day = (d: Date) => d.toISOString().slice(0, 10);

beforeAll(async () => {
  manager = await staff("MANAGER", "FB Manager");
  other = await staff("MANAGER", "FB Other");
  partner = await staff("PARTNER", "FB Partner");
  master = await staff("MASTER_ADMIN", "FB Master");
  intake = await staff("AUDIT_ADMIN_ASSISTANT", "FB Intake");
  seniorA = await staff("SENIOR_1", "FB Senior A");
  seniorB = await staff("SENIOR_2", "FB Senior B");
  junior = await staff("JUNIOR_1", "FB Junior");
});

describe("several financial periods in one calendar year (database)", () => {
  it("opens a short period after a change of year end, without reopening the old one by mistake", async () => {
    const { id, data } = await company();
    expect(await createAuditJob(manager, id, { year: 2026 })).toMatchObject({ ok: true });
    expect(await updateClient(master, id, { ...data, fyeDay: "31", fyeMonth: "12" })).toMatchObject({ ok: true });
    // A year alone would now mean a second audit in 2026: it asks for the year end.
    expect(await createAuditJob(manager, id, { year: 2026 })).toMatchObject({ ok: false, fieldErrors: { year: [expect.stringContaining("choose its year end")] } });
    expect(await createAuditJob(manager, id, { year: 2026, periodEnd: "2026-12-31" })).toMatchObject({ ok: true });
    // The same period twice is refused by the database rule, not only by the code.
    expect(await createAuditJob(manager, id, { year: 2026, periodEnd: "2026-12-31" })).toMatchObject({ ok: false });
    const rows = await periodsOf(id);
    expect(rows.map((row) => row.endsOn)).toEqual(["2026-12-31", "2026-06-30"]);
    expect(rows[0]).toMatchObject({ startsOn: "2026-07-01", months: 6, kind: "short", startFrom: "previous" });
    expect(await db.auditJob.count({ where: { clientId: id, year: 2026 } })).toBe(2);
  });

  it("gives an audit inserted without a period one by itself, and still refuses a second for the same period", async () => {
    const { id } = await company();
    const job = await db.auditJob.create({ data: { clientId: id, year: 2024, createdById: manager.id } });
    const row = await db.auditJob.findUniqueOrThrow({ where: { id: job.id }, include: { period: true } });
    expect(row.period && day(row.period.endsOn)).toBe("2024-06-30");
    expect(row.period?.basis).toBe("DERIVED");
    await expect(db.auditJob.create({ data: { clientId: id, year: 2024, createdById: manager.id } })).rejects.toThrow();
  });

  it("keeps a Form C and an audit of the old period matched after the change, and the Open Jobs list shows both periods", async () => {
    const { id, data } = await company();
    await createAuditJob(manager, id, { year: 2026 });
    await updateClient(master, id, { ...data, fyeDay: "31", fyeMonth: "12" });
    // A Form C opens by hand only once its audit has reached printing.
    await db.auditJob.updateMany({ where: { clientId: id }, data: { stage: "PRINTING" } });
    expect(await createTaxJob(manager, id, { form: "FORM_C", year: 2026, periodEnd: "2026-06-30" })).toMatchObject({ ok: true });
    const forms = await db.taxJob.findMany({ where: { clientId: id, form: "FORM_C" }, include: { period: true } });
    expect(forms).toHaveLength(1);
    expect(day(forms[0].periodEnd)).toBe("2026-06-30");
    const audit = await db.auditJob.findFirstOrThrow({ where: { clientId: id }, select: { periodId: true } });
    expect(forms[0].periodId).toBe(audit.periodId);
    const { rows } = await toOpenFor(manager);
    const mine = rows.filter((row) => row.clientId === id && row.form === null);
    // The audit for the old period is opened, so only the new period's audit is listed, with its own year end.
    expect(mine.map((row) => row.yearEnd)).not.toContain("2026-06-30");
    expect(mine.map((row) => row.yearEnd)).toContain("2026-12-31");
  });

  it("opens each period from the Open Jobs list by its own year end", async () => {
    const { id, data } = await company();
    await createAuditJob(manager, id, { year: 2026 });
    await updateClient(master, id, { ...data, fyeDay: "31", fyeMonth: "12" });
    const result = await openGroup(manager, { items: [{ clientId: id, year: 2026, periodEnd: "2026-12-31", form: null, seniorId: seniorA.id }], assignedStaffIds: [], counts: [] });
    expect(result).toMatchObject({ ok: true, message: expect.stringContaining("Opened 1 job") });
    expect(await db.auditJob.count({ where: { clientId: id } })).toBe(2);
  });

  it("budget and billing keep the two periods of one year apart", async () => {
    const { id, data } = await company();
    await createAuditJob(manager, id, { year: 2026 });
    await updateClient(master, id, { ...data, fyeDay: "31", fyeMonth: "12" });
    await createAuditJob(manager, id, { year: 2026, periodEnd: "2026-12-31" });
    const buckets = await companyBudget(id);
    expect(buckets.map((bucket) => bucket.periodEnd)).toEqual(["2026-12-31", "2026-06-30"]);
    expect(buckets[0].title).toBe("2026 (year end 31/12/2026)");
    const [late, early] = [await db.auditJob.findFirstOrThrow({ where: { clientId: id, period: { endsOn: new Date("2026-12-31T00:00:00Z") } } }), await db.auditJob.findFirstOrThrow({ where: { clientId: id, period: { endsOn: new Date("2026-06-30T00:00:00Z") } } })];
    expect(await sendCompanyBill(manager, id, "2026-06-30", { audit: "1000" })).toMatchObject({ ok: true });
    expect(await db.timeBilling.count({ where: { jobId: early.id } })).toBe(1);
    expect(await db.timeBilling.count({ where: { jobId: late.id } })).toBe(0);
  });
});

describe("correcting a financial period (database)", () => {
  const base = { source: "SIGNED_FINANCIAL_STATEMENTS", reason: "Signed accounts show the real date" };
  async function oneAudit() {
    const { id } = await company();
    await createAuditJob(manager, id, { year: 2026 });
    const [row] = await periodsOf(id);
    return { id, period: row };
  }

  it("lets the company's Manager, a Partner or Master Admin correct it, and nobody else", async () => {
    const { period } = await oneAudit();
    const change = { ...base, endsOn: "2026-07-31", startsOn: "2025-08-01", expectedEndsOn: period.endsOn, expectedStartsOn: "" };
    expect(await correctPeriod(other, period.id, change)).toMatchObject({ ok: false });
    expect(await correctPeriod(seniorA, period.id, change)).toMatchObject({ ok: false });
    expect(await correctPeriod(manager, period.id, change)).toMatchObject({ ok: true });
  });

  it("needs a source and a reason, keeps the history, and marks the date confirmed", async () => {
    const { id, period } = await oneAudit();
    expect(await correctPeriod(manager, period.id, { endsOn: "2026-07-31", reason: "x" })).toMatchObject({ ok: false });
    expect(await correctPeriod(manager, period.id, { endsOn: "2026-07-31", source: "OTHER", reason: "Checked" })).toMatchObject({ ok: false, fieldErrors: { sourceNote: expect.anything() } });
    expect(await correctPeriod(manager, period.id, { endsOn: "2026-07-31", startsOn: "2025-08-01", source: "SSM_RECORD", sourceNote: "Form 24", reason: "SSM record shows 31 July" })).toMatchObject({ ok: true });
    const [row] = await periodsOf(id);
    expect(row).toMatchObject({ endsOn: "2026-07-31", startsOn: "2025-08-01", basis: "CONFIRMED", months: 12, kind: "normal", startFrom: "recorded" });
    expect(row.changes.map((change) => [change.field, change.from, change.to, change.source])).toEqual(expect.arrayContaining([["endsOn", "2026-06-30", "2026-07-31", "SSM_RECORD"], ["startsOn", null, "2025-08-01", "SSM_RECORD"]]));
    expect(await db.auditLog.count({ where: { entityId: period.id, action: "PERIOD_CORRECTED" } })).toBe(1);
    // The audit follows its period, and nothing was deleted.
    const audit = await db.auditJob.findFirstOrThrow({ where: { clientId: id } });
    expect(audit.periodId).toBe(period.id);
  });

  it("does not store a start date that was only read from the period before, unless someone changes it", async () => {
    const { id } = await company();
    await createAuditJob(manager, id, { year: 2025 });
    await createAuditJob(manager, id, { year: 2026 });
    const rows = await periodsOf(id);
    const latest = rows[0];
    expect(latest).toMatchObject({ startsOn: "2025-07-01", recordedStart: null, startFrom: "previous" });
    // The screen sends back the start it showed; only the year end differs, so no start date is stored.
    const sent = { ...base, endsOn: "2026-07-31", startsOn: latest.startsOn, shownStartsOn: latest.startsOn, expectedEndsOn: latest.endsOn, expectedStartsOn: "" };
    expect(await correctPeriod(manager, latest.id, sent)).toMatchObject({ ok: true });
    const after = (await periodsOf(id))[0];
    expect(after.recordedStart).toBeNull();
    expect(after.changes.map((change) => change.field)).toEqual(["endsOn"]);
  });

  it("refuses a clash, a stale screen, and moving the end of a period that has a tax job or recorded sales", async () => {
    const { id, period } = await oneAudit();
    await createAuditJob(manager, id, { year: 2027 });
    expect(await correctPeriod(manager, period.id, { ...base, endsOn: "2027-06-30" })).toMatchObject({ ok: false, fieldErrors: { endsOn: [expect.stringContaining("already has a period")] } });
    expect(await correctPeriod(manager, period.id, { ...base, startsOn: "2025-07-01", expectedEndsOn: "2020-01-01", expectedStartsOn: "" })).toMatchObject({ ok: false, error: expect.stringContaining("Someone changed") });
    await db.clientSalesRevision.create({ data: { clientId: id, periodStart: new Date("2025-07-01T00:00:00Z"), periodEnd: new Date(`${period.endsOn}T00:00:00Z`), revisionNo: 1, amount: "1000.00", status: "PRELIMINARY", source: "OTHER", recordedById: manager.id } });
    expect(await correctPeriod(manager, period.id, { ...base, endsOn: "2026-07-15" })).toMatchObject({ ok: false, fieldErrors: { endsOn: [expect.stringContaining("never moved")] } });
    // The start date can still be corrected.
    expect(await correctPeriod(manager, period.id, { ...base, startsOn: "2025-07-01" })).toMatchObject({ ok: true });
    await db.auditJob.updateMany({ where: { clientId: id, year: 2026 }, data: { stage: "PRINTING" } });
    expect(await createTaxJob(manager, id, { form: "FORM_C", year: 2026, periodEnd: "2026-06-30" })).toMatchObject({ ok: true });
    expect(await correctPeriod(master, period.id, { ...base, endsOn: "2026-06-29", startsOn: "2025-07-01" })).toMatchObject({ ok: false, fieldErrors: { endsOn: [expect.stringContaining("tax job")] } });
  });
});

describe("who worked a period is recorded before the team changes (database)", () => {
  it("keeps the older unfinished job's team on record when a new job is opened with a different team", async () => {
    const { id } = await company({ fyeDay: "31", fyeMonth: "12" });
    expect(await createAuditJob(manager, id, { year: 2025, team: { seniorId: seniorA.id, assignedStaffIds: [junior.id] } })).toMatchObject({ ok: true });
    const result = await createAuditJob(manager, id, { year: 2026, team: { seniorId: seniorB.id, assignedStaffIds: [] } });
    expect(result).toMatchObject({ ok: true, message: expect.stringContaining("previous team stays recorded") });
    const newest = (end: string) => db.periodTeam.findFirstOrThrow({ where: { period: { clientId: id, endsOn: new Date(`${end}T00:00:00Z`) } }, orderBy: { recordedAt: "desc" } });
    expect(await newest("2025-12-31")).toMatchObject({ seniorId: seniorA.id, assignedStaffIds: [junior.id] });
    const fresh = await newest("2026-12-31");
    expect(fresh).toMatchObject({ seniorId: seniorB.id, origin: "OPENED" });
    expect((await db.client.findUniqueOrThrow({ where: { id } })).seniorId).toBe(seniorB.id);
  });

  it("carries the standing team forward by itself, and records nothing when it does not change", async () => {
    const { id } = await company({ fyeDay: "31", fyeMonth: "12" });
    await createAuditJob(manager, id, { year: 2025, team: { seniorId: seniorA.id, assignedStaffIds: [] } });
    const result = await createAuditJob(manager, id, { year: 2026 });
    expect(result).toMatchObject({ ok: true });
    expect((result as { message?: string }).message ?? "").not.toContain("previous team");
    const next = await db.periodTeam.findFirstOrThrow({ where: { period: { clientId: id, endsOn: new Date("2026-12-31T00:00:00Z") } } });
    expect(next.seniorId).toBe(seniorA.id);
    expect(await db.periodTeam.count({ where: { period: { clientId: id }, origin: "FROZEN" } })).toBe(0);
  });

  it("keeps the team an unfinished period had when the standing team changes mid-period, and ignores a finished period", async () => {
    const { id, data } = await company({ fyeDay: "31", fyeMonth: "12" });
    await createAuditJob(manager, id, { year: 2024 });
    await db.auditJob.updateMany({ where: { clientId: id, year: 2024 }, data: { stage: "DESPATCH" } });
    await createAuditJob(manager, id, { year: 2025, team: { seniorId: seniorA.id, assignedStaffIds: [] } });
    // The senior changes while 2025 is still unfinished (the bulk assignment bar), then again by a client edit.
    expect(await bulkAssignClients(partner, { clientIds: [id], seniorId: seniorB.id })).toMatchObject({ ok: true });
    const rows = await db.periodTeam.findMany({ where: { period: { clientId: id } }, include: { period: true }, orderBy: { recordedAt: "asc" } });
    const of = (end: string) => rows.filter((row) => day(row.period.endsOn) === end);
    expect(of("2025-12-31").map((row) => row.seniorId)).toEqual([seniorA.id]);
    // A period that is finished is never touched by a later team change.
    expect(await db.periodTeam.count({ where: { period: { clientId: id, endsOn: new Date("2024-12-31T00:00:00Z") } } })).toBe(1);
    await createAuditJob(manager, id, { year: 2026 });
    expect(await updateClient(manager, id, { ...data, seniorId: seniorA.id })).toMatchObject({ ok: true });
    const after = await db.periodTeam.findMany({ where: { period: { clientId: id, endsOn: new Date("2025-12-31T00:00:00Z") } }, orderBy: { recordedAt: "asc" } });
    // The client edit changed the senior again, so 2025's team (now Senior B) was written down before it moved to Senior A.
    expect(after.map((row) => row.seniorId)).toEqual([seniorA.id, seniorB.id]);
    expect(after.map((row) => row.origin)).toEqual(["OPENED", "FROZEN"]);
  });
});
