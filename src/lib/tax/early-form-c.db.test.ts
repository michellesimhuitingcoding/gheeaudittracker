import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { createAuditJob } from "@/lib/jobs/service";
import { createTaxJob, moveTaxStage, openFormCForAudit, reconcileFormC, startEarlyFormC } from "@/lib/tax/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, partner: Person, senior: Person, outsider: Person, other: Person;
async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `EF-${id}`, name, email: `ef-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
const move = (who: Person, jobId: string, fromStage: string) => moveTaxStage(who, jobId, { fromStage, progressNote: "Done", hours: "0", nextAction: "Next", reviewNote: "Reviewed", submittedOn: "2026-12-15" });

beforeAll(async () => {
  manager = await staff("MANAGER", "EF Manager");
  partner = await staff("PARTNER", "EF Partner");
  senior = await staff("SENIOR_1", "EF Senior");
  outsider = await staff("SENIOR_2", "EF Outsider");
  other = await staff("MANAGER", "EF Other Manager");
});

async function setup() {
  const client = await db.client.create({ data: { name: `EF Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id, services: ["AUDIT", "TAX"] } });
  expect(await createAuditJob(manager, client.id, { year: 2026 })).toMatchObject({ ok: true });
  const audit = await db.auditJob.findFirstOrThrow({ where: { clientId: client.id } });
  return { clientId: client.id, auditId: audit.id };
}

describe("early Form C drafting and reconciliation (database)", () => {
  it("opens one canonical Form C during final review, and the later automatic opening reuses it", async () => {
    const { clientId, auditId } = await setup();
    // Not before final review.
    await db.auditJob.update({ where: { id: auditId }, data: { stage: "IN_PROGRESS" } });
    expect(await startEarlyFormC(manager, auditId)).toMatchObject({ ok: false });
    await db.auditJob.update({ where: { id: auditId }, data: { stage: "FINAL_REVIEW" } });
    // Not for people outside the client's team.
    expect(await startEarlyFormC(outsider, auditId)).toMatchObject({ ok: false });
    expect(await startEarlyFormC(other, auditId)).toMatchObject({ ok: false });
    // Two people at once: one job.
    const results = await Promise.all([startEarlyFormC(manager, auditId), startEarlyFormC(senior, auditId)]);
    expect(results.every((row) => row.ok)).toBe(true);
    expect(await db.taxJob.count({ where: { clientId, form: "FORM_C" } })).toBe(1);
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId, form: "FORM_C" } });
    expect(job.earlyDraftAt).not.toBeNull();
    expect(job.stage).toBe("PREPARING");
    expect(job.periodId).toBe((await db.auditJob.findUniqueOrThrow({ where: { id: auditId } })).periodId);
    // The existing automatic trigger reuses the same record.
    await db.auditJob.update({ where: { id: auditId }, data: { stage: "PRINTING" } });
    expect(await db.$transaction((tx) => openFormCForAudit(tx, manager.id, clientId, 2026, auditId))).toBe(false);
    expect(await db.taxJob.count({ where: { clientId, form: "FORM_C" } })).toBe(1);
    // The Tax form creation screen is unchanged: it still reports the job as existing.
    expect(await createTaxJob(manager, clientId, { form: "FORM_C", year: 2026 })).toMatchObject({ ok: false });
  });

  it("holds approval and submission until reconciled to the final audit, and invalidates it when the source changes", async () => {
    const { clientId, auditId } = await setup();
    await db.auditJob.update({ where: { id: auditId }, data: { stage: "FINAL_REVIEW" } });
    await startEarlyFormC(senior, auditId);
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId, form: "FORM_C" } });
    // Drafting and review preparation go on as normal.
    expect(await move(senior, job.id, "PREPARING")).toMatchObject({ ok: true });
    // Manager review cannot be completed while the audit is provisional.
    const early = await move(manager, job.id, "MANAGER_REVIEW");
    expect(early).toMatchObject({ ok: false });
    expect(JSON.stringify(early)).toContain("provisional");
    // Reconciling is refused until the audit is final.
    expect(await reconcileFormC(manager, job.id, "x")).toMatchObject({ ok: false });
    await db.auditJob.update({ where: { id: auditId }, data: { stage: "PRINTING" } });
    // Needs doing first, and only by the right people.
    expect(JSON.stringify(await move(manager, job.id, "MANAGER_REVIEW"))).toContain("Reconcile");
    expect(await reconcileFormC(outsider, job.id, "x")).toMatchObject({ ok: false });
    expect(await reconcileFormC(senior, job.id, "Agreed to signed accounts")).toMatchObject({ ok: true });
    expect(await move(manager, job.id, "MANAGER_REVIEW")).toMatchObject({ ok: true });
    // The annual sales figure is revised after reconciling: the reconciliation no longer counts.
    await db.clientSalesRevision.create({ data: { clientId, periodStart: new Date("2026-01-01T00:00:00Z"), periodEnd: new Date("2026-12-31T00:00:00Z"), revisionNo: 1, amount: "1000000", status: "FINALISED", source: "AUDITED_FS", recordedById: manager.id } });
    const stale = await move(partner, job.id, "PARTNER_REVIEW");
    expect(stale).toMatchObject({ ok: false });
    expect(JSON.stringify(stale)).toContain("changed after");
    expect(await reconcileFormC(manager, job.id, "Rechecked after the sales revision")).toMatchObject({ ok: true });
    expect(await move(partner, job.id, "PARTNER_REVIEW")).toMatchObject({ ok: true });
    // The audit is sent back and finalised again: invalid again, before submission.
    await db.auditStageChange.create({ data: { jobId: auditId, fromStage: "PRINTING", toStage: "FINAL_REVIEW", byId: manager.id, progressNote: "Reopened", hours: 0, nextAction: "Fix" } });
    await db.auditJob.update({ where: { id: auditId }, data: { stage: "PRINTING" } });
    expect(await move(manager, job.id, "FINALISATION")).toMatchObject({ ok: false });
    expect(await reconcileFormC(manager, job.id, "Again")).toMatchObject({ ok: true });
    expect(await move(manager, job.id, "FINALISATION")).toMatchObject({ ok: true });
  });

  it("leaves a Form C opened the usual way, and the independent obligations, ungated", async () => {
    const { clientId, auditId } = await setup();
    await db.auditJob.update({ where: { id: auditId }, data: { stage: "PRINTING" } });
    expect(await db.$transaction((tx) => openFormCForAudit(tx, manager.id, clientId, 2026, auditId))).toBe(true);
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId, form: "FORM_C" } });
    expect(job.earlyDraftAt).toBeNull();
    expect(await move(senior, job.id, "PREPARING")).toMatchObject({ ok: true });
    expect(await move(manager, job.id, "MANAGER_REVIEW")).toMatchObject({ ok: true });
    expect(await reconcileFormC(manager, job.id, "")).toMatchObject({ ok: false });
    for (const form of ["CP204", "CP204A"] as const) expect(await createTaxJob(manager, clientId, { form, year: 2027, title: "" })).toMatchObject({ ok: true });
  });
});
