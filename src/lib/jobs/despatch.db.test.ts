import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { raiseDespatchChecks, recordDespatch, recordNoDespatch, recordTaxDespatch, recordTaxNoDespatch } from "@/lib/jobs/despatch";
import { DEFAULT_SETTINGS } from "@/lib/settings/schema";

type Person = { id: string; role: Role };
let manager: Person, senior: Person, junior: Person, outsider: Person, biller: Person;

async function staff(role: Role): Promise<Person> {
  const id = randomUUID().slice(0, 8);
  const row = await db.staff.create({ data: { staffId: `DS-${id}`, name: `DS ${role} ${id}`, email: `ds-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
const client = () =>
  db.client.create({
    data: {
      name: `Despatch Co ${randomUUID().slice(0, 6)}`,
      entityType: "SDN_BHD",
      fyeDay: 31,
      fyeMonth: 12,
      services: ["AUDIT", "TAX"],
      ownerId: manager.id,
      managerId: manager.id,
      seniorId: senior.id,
      assignedStaff: { create: [{ staffId: junior.id }] },
    },
  });

// All dates are fixed, after the day the reminder started (2026-12-18).
const at = (iso: string) => new Date(`${iso}T00:00:00Z`);
const finished = at("2027-01-10");
const settings = DEFAULT_SETTINGS;

beforeAll(async () => {
  [manager, senior, junior, outsider, biller] = await Promise.all((["MANAGER", "SENIOR_1", "JUNIOR_1", "SENIOR_2", "ADMIN"] as Role[]).map(staff));
});

async function auditDone(clientId: string, when = finished) {
  const job = await db.auditJob.create({ data: { clientId, year: 2026, stage: "DESPATCH", createdById: manager.id } });
  await db.auditStageChange.create({ data: { jobId: job.id, fromStage: "BILL", toStage: "DESPATCH", byId: manager.id, at: when, progressNote: "Done.", hours: 0, nextAction: "None" } });
  return job;
}
async function taxDone(clientId: string, stage: "DONE" | "DESPATCH", when = finished, periodEnd = "2026-12-31") {
  const job = await db.taxJob.create({ data: { clientId, form: "FORM_C", periodEnd: at(periodEnd), stage, createdById: manager.id } });
  await db.taxStageChange.create({ data: { jobId: job.id, fromStage: "FILED", toStage: stage, byId: manager.id, at: when, progressNote: "Done.", hours: 0, nextAction: "None" } });
  return job;
}

describe("despatch reminder for every job (database)", () => {
  it("reminds the whole team once after 15 days, for audit and tax jobs, and not before", async () => {
    const co = await client();
    const audit = await auditDone(co.id);
    const tax = await taxDone(co.id, "DONE");
    const count = (where: object) => db.notification.count({ where: { kind: "DESPATCH_CHECK", ...where } });

    await raiseDespatchChecks(at("2027-01-24"), settings); // 14 days
    expect(await count({ clientId: co.id })).toBe(0);

    await raiseDespatchChecks(at("2027-01-25"), settings); // 15 days
    // Manager, person in charge and one assisting staff member, for each of the two jobs.
    expect(await count({ jobId: audit.id })).toBe(3);
    expect(await count({ taxJobId: tax.id })).toBe(3);
    const who = await db.notification.findMany({ where: { jobId: audit.id, kind: "DESPATCH_CHECK" }, select: { recipientId: true } });
    expect(who.map((row) => row.recipientId).sort()).toEqual([manager.id, senior.id, junior.id].sort());

    await raiseDespatchChecks(at("2027-01-26"), settings);
    expect(await count({ clientId: co.id })).toBe(6);
  });

  it("does not chase jobs finished before the reminder started", async () => {
    const co = await client();
    const old = await auditDone(co.id, at("2026-11-01"));
    await raiseDespatchChecks(at("2027-03-01"), settings);
    expect(await db.notification.count({ where: { jobId: old.id } })).toBe(0);
  });

  it("brings the pop-up back a week later while the notice is still open, and stops once it is dealt with", async () => {
    const co = await client();
    const audit = await auditDone(co.id);
    await raiseDespatchChecks(at("2027-01-26"), settings);
    await db.notification.updateMany({ where: { jobId: audit.id }, data: { shownAt: at("2027-01-26") } });

    await raiseDespatchChecks(at("2027-02-01"), settings); // 6 days after it was shown
    expect(await db.notification.count({ where: { jobId: audit.id, shownAt: null } })).toBe(0);
    await raiseDespatchChecks(at("2027-02-02"), settings); // 7 days
    expect(await db.notification.count({ where: { jobId: audit.id, shownAt: null } })).toBe(3);

    expect(await recordNoDespatch(senior, audit.id, { note: "" })).toMatchObject({ ok: true });
    expect(await db.notification.count({ where: { jobId: audit.id, closedAt: null } })).toBe(0);
    await db.notification.updateMany({ where: { jobId: audit.id }, data: { shownAt: at("2027-01-01") } });
    await raiseDespatchChecks(at("2027-03-01"), settings);
    expect(await db.notification.count({ where: { jobId: audit.id, shownAt: null } })).toBe(0);
  });

  it("lets the team record the date or say no need, once, with the right people only", async () => {
    const co = await client();
    const audit = await auditDone(co.id);
    expect(await recordNoDespatch(biller, audit.id, {})).toMatchObject({ ok: false });
    expect(await recordNoDespatch(outsider, audit.id, {})).toMatchObject({ ok: false });
    expect(await recordNoDespatch(junior, audit.id, { note: "x".repeat(201) })).toMatchObject({ ok: false });
    expect(await recordNoDespatch(junior, audit.id, {})).toMatchObject({ ok: true });
    expect(await db.auditJob.findUniqueOrThrow({ where: { id: audit.id } })).toMatchObject({ noDespatch: true, noDespatchNote: "Client collects the documents", despatchMethod: null });
    expect(await recordNoDespatch(junior, audit.id, {})).toMatchObject({ ok: false, error: "The despatch is already dealt with." });
    expect(await recordDespatch(senior, audit.id, { date: "2026-12-01" })).toMatchObject({ ok: false });

    // A tax job finished at Done takes the date afterwards; one finished at Despatch is complete with "no need".
    const done = await taxDone(co.id, "DONE");
    expect(await recordTaxDespatch(senior, done.id, { date: "2026-12-10", method: "SOMEHOW" })).toMatchObject({ ok: false, fieldErrors: { method: expect.any(Array) } });
    expect(await recordTaxDespatch(senior, done.id, { date: "2026-12-10", method: "CLIENT_COLLECTED" })).toMatchObject({ ok: true });
    expect(await db.taxJob.findUniqueOrThrow({ where: { id: done.id } })).toMatchObject({ stage: "DONE", despatchedById: senior.id, despatchMethod: "CLIENT_COLLECTED" });
    const logged = await db.auditLog.findFirstOrThrow({ where: { entityId: done.id, action: "TAX_JOB_DESPATCHED" } });
    expect(logged.changes).toMatchObject({ despatch: "Collected by the client", despatchedOn: "2026-12-10" });

    // Without a method it counts as despatched by the company.
    const second = await taxDone(co.id, "DONE", finished, "2024-12-31");
    expect(await recordTaxDespatch(senior, second.id, { date: "2026-12-10" })).toMatchObject({ ok: true });
    expect(await db.taxJob.findUniqueOrThrow({ where: { id: second.id } })).toMatchObject({ despatchMethod: "BY_COMPANY" });

    const closing = await taxDone(co.id, "DESPATCH", finished, "2025-12-31");
    expect(await db.taxJob.count({ where: { id: closing.id, stage: "DESPATCH", noDespatch: false, despatchedAt: null } })).toBe(1);
    expect(await recordTaxNoDespatch(senior, closing.id, { note: "Client collects" })).toMatchObject({ ok: true });
    const { openTaxJobWhere } = await import("@/lib/tax/forms");
    expect(await db.taxJob.count({ where: { id: closing.id, ...openTaxJobWhere } })).toBe(0);
    expect(await db.auditLog.count({ where: { entityId: closing.id, action: "TAX_JOB_NO_DESPATCH" } })).toBe(1);
  });
});
