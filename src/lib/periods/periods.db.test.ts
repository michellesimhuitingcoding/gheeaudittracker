import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { createClient, updateClient } from "@/lib/clients/service";
import { archiveBlockers } from "@/lib/jobs/completion";
import { createAuditJob } from "@/lib/jobs/service";
import { auditPeriodEnd } from "@/lib/periods/dates";
import { confirmPeriod, ensurePeriod, periodsOf, pinPeriods } from "@/lib/periods/service";
import { openDueFormEJobs, openFormCForAudit } from "@/lib/tax/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, other: Person, partner: Person, master: Person, intake: Person, senior: Person;
async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `FP-${id}`, name, email: `fp-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
const input = (over: Record<string, unknown> = {}) => ({
  name: `FP Co ${tag()}`, entityType: "SDN_BHD", regNo: `FP${tag()}`, tin: "", fyeDay: "31", fyeMonth: "12", ownerId: manager.id, managerId: manager.id,
  partnerId: partner.id, services: ["AUDIT", "TAX"], dormant: false, status: "ACTIVE", prepareFormEA: false, auditFirmId: "audit_firm_internal", signingPartnerIds: [partner.id], ...over,
});
async function company(over: Record<string, unknown> = {}) {
  const data = input(over);
  const made = await createClient(intake, data);
  expect(made).toMatchObject({ ok: true });
  return { id: made.clientId!, data };
}
const dateOf = (d: Date) => d.toISOString().slice(0, 10);

beforeAll(async () => {
  manager = await staff("MANAGER", "FP Manager");
  other = await staff("MANAGER", "FP Other Manager");
  partner = await staff("PARTNER", "FP Partner");
  master = await staff("MASTER_ADMIN", "FP Master");
  intake = await staff("AUDIT_ADMIN_ASSISTANT", "FP Intake");
  senior = await staff("SENIOR_1", "FP Senior");
});

describe("financial periods (database)", () => {
  it("links a new audit job to a period dated from the year end it was opened with", async () => {
    const { id } = await company();
    expect(await createAuditJob(manager, id, { year: 2026 })).toMatchObject({ ok: true });
    const job = await db.auditJob.findFirstOrThrow({ where: { clientId: id, year: 2026 }, include: { period: true } });
    expect(job.period && dateOf(job.period.endsOn)).toBe("2026-12-31");
    expect(job.period?.basis).toBe("CREATED");
  });

  it("keeps a year only once per company, so two jobs for one period are still refused", async () => {
    const { id } = await company();
    expect(await createAuditJob(manager, id, { year: 2026 })).toMatchObject({ ok: true });
    expect(await createAuditJob(manager, id, { year: 2026 })).toMatchObject({ ok: false });
    expect(await db.financialPeriod.count({ where: { clientId: id } })).toBe(1);
  });

  it("makes exactly one period when many requests ask at the same time", async () => {
    const { id } = await company();
    const ids = await Promise.all(Array.from({ length: 6 }, () => db.$transaction((tx) => ensurePeriod(tx, id, "2031-03-31", "CREATED"))));
    expect(new Set(ids).size).toBe(1);
    expect(await db.financialPeriod.count({ where: { clientId: id, endsOn: new Date("2031-03-31T00:00:00Z") } })).toBe(1);
  });

  it("does not move an old job's dates when the company's year end changes", async () => {
    const { id, data } = await company();
    expect(await createAuditJob(manager, id, { year: 2026 })).toMatchObject({ ok: true });
    // An older job opened before periods existed has no link yet.
    await db.auditJob.create({ data: { clientId: id, year: 2025, createdById: manager.id } });
    expect(await updateClient(master, id, { ...data, fyeDay: "30", fyeMonth: "6" })).toMatchObject({ ok: true });
    const jobs = await db.auditJob.findMany({ where: { clientId: id }, include: { period: true, client: true }, orderBy: { year: "asc" } });
    expect(jobs.map((j) => dateOf(j.period!.endsOn))).toEqual(["2025-12-31", "2026-12-31"]);
    // A job for the next year opens on the new year end.
    expect(await createAuditJob(manager, id, { year: 2027 })).toMatchObject({ ok: true });
    const next = await db.auditJob.findFirstOrThrow({ where: { clientId: id, year: 2027 }, include: { period: true } });
    expect(dateOf(next.period!.endsOn)).toBe("2027-06-30");
    // The old job still answers with its old date; the pinned 2025 one is flagged as worked out.
    expect(auditPeriodEnd(jobs[1], jobs[1].client).endsOn).toBe("2026-12-31");
    expect(auditPeriodEnd(jobs[0], jobs[0].client)).toEqual({ endsOn: "2025-12-31", uncertain: true });
    // The database gave the job opened before periods existed its period on insert, so nothing was left to pin.
    expect(await db.auditLog.count({ where: { entityId: id, action: "PERIODS_PINNED" } })).toBe(0);
  });

  it("keeps the Form C that follows an audit on that audit's period after a year end change, and never opens two", async () => {
    const { id, data } = await company();
    await createAuditJob(manager, id, { year: 2026 });
    await updateClient(master, id, { ...data, fyeDay: "30", fyeMonth: "6" });
    const first = await db.$transaction((tx) => openFormCForAudit(tx, manager.id, id, 2026));
    const again = await db.$transaction((tx) => openFormCForAudit(tx, manager.id, id, 2026));
    expect([first, again]).toEqual([true, false]);
    const forms = await db.taxJob.findMany({ where: { clientId: id, form: "FORM_C" }, include: { period: true } });
    expect(forms).toHaveLength(1);
    expect(dateOf(forms[0].periodEnd)).toBe("2026-12-31");
    expect(forms[0].period && dateOf(forms[0].period.endsOn)).toBe("2026-12-31");
    // The audit's archive check finds that Form C (the old year end), not one looked up with the new year end.
    const audit = await db.auditJob.findFirstOrThrow({ where: { clientId: id }, include: { client: true, period: true } });
    await db.taxJob.update({ where: { id: forms[0].id }, data: { stage: "FILED", mitrsUploadedAt: new Date() } });
    const waiting = await archiveBlockers({ ...audit, stage: "DESPATCH" });
    expect(waiting).not.toContain("the Form C filing");
    expect(waiting).not.toContain("the MITRS submission");
    expect(waiting).toContain("the XBRL");
  });

  it("opens Form E as before, with no financial period (it follows the calendar year)", async () => {
    const { id } = await company({ services: ["TAX"], prepareFormEA: true });
    await db.client.update({ where: { id }, data: { hasEmployees: "YES" } });
    await openDueFormEJobs("2027-03-01");
    const forms = await db.taxJob.findMany({ where: { clientId: id, form: "FORM_E" } });
    for (const form of forms) expect(form.periodId).toBeNull();
    await openDueFormEJobs("2027-03-02");
    expect(await db.taxJob.count({ where: { clientId: id, form: "FORM_E" } })).toBe(forms.length);
  });

  it("lets only the company's Manager, a Partner or Master Admin confirm a worked-out date, once", async () => {
    const { id } = await company();
    await db.auditJob.create({ data: { clientId: id, year: 2022, createdById: manager.id } });
    await db.$transaction((tx) => pinPeriods(tx, id, manager.id));
    const [row] = await periodsOf(id);
    expect(row.basis).toBe("DERIVED");
    expect(await confirmPeriod(other, row.id)).toMatchObject({ ok: false });
    expect(await confirmPeriod(senior, row.id)).toMatchObject({ ok: false });
    expect(await confirmPeriod(manager, row.id)).toMatchObject({ ok: true });
    expect((await periodsOf(id))[0]).toMatchObject({ basis: "CONFIRMED", confirmedBy: "FP Manager" });
    expect(await confirmPeriod(partner, row.id)).toMatchObject({ ok: true, message: "Already confirmed." });
    expect(await db.auditLog.count({ where: { entityId: row.id, action: "PERIOD_CONFIRMED" } })).toBe(1);
  });

  it("never deletes a period or its job link when a job is later amended", async () => {
    const { id } = await company();
    await createAuditJob(manager, id, { year: 2026 });
    const before = await db.financialPeriod.count({ where: { clientId: id } });
    await db.auditJob.updateMany({ where: { clientId: id }, data: { needsStockCount: true } });
    expect(await db.financialPeriod.count({ where: { clientId: id } })).toBe(before);
  });
});
