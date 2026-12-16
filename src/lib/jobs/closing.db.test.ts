import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { raiseDespatchChecks, recordDespatch } from "@/lib/jobs/despatch";
import { completeAdminStep, moveAuditStage } from "@/lib/jobs/service";
import { raiseNoUpdateAlerts } from "@/lib/notifications/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
const DAY = 86_400_000;
let manager: Person, partner: Person, senior: Person, admin: Person, outsider: Person, billing: Person;
let clientId: string, jobId: string;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({ data: { staffId: `D-${id}`, name, email: `d-${id}@example.com`, role, passwordHash: "x" } });
  return { id: member.id, role };
}

const note = (extra: Record<string, unknown> = {}) => ({
  fromStage: "FINAL_REVIEW", progressNote: "Report signed.", hours: "1", nextAction: "Print", ...extra,
});

beforeAll(async () => {
  manager = await staff("MANAGER", "Close Manager");
  partner = await staff("PARTNER", "Close Partner");
  senior = await staff("SENIOR_1", "Close Senior");
  admin = await staff("AUDIT_ADMIN_ASSISTANT", "Close Audit Admin");
  billing = await staff("ADMIN", "Close Admin");
  outsider = await staff("SENIOR_1", "Close Outsider");
  const client = await db.client.create({
    data: {
      name: `Close Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12,
      ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id, services: ["AUDIT"],
    },
  });
  clientId = client.id;
  jobId = (await db.auditJob.create({ data: { clientId, year: 2026, stage: "FINAL_REVIEW", createdById: manager.id } })).id;
});

describe("printing, billing and despatch (database)", () => {
  it("runs Finalisation → printing → bill → despatch, each by the right person", async () => {
    // Final review and finalisation are one stage and only the client's Manager completes it.
    expect(await moveAuditStage(senior, jobId, note())).toMatchObject({ ok: false });
    expect(await moveAuditStage(manager, jobId, note())).toMatchObject({ ok: true });
    // The team is then told to send the report for printing.
    expect(await db.notification.count({ where: { jobId, recipientId: senior.id, kind: "YOUR_TURN", closedAt: null, message: { contains: "please send the report for printing" } } })).toBe(1);
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: jobId } })).stage).toBe("PRINTING");
    // Audit Admin is told it is their turn; Admin is not, yet.
    expect(await db.notification.count({ where: { jobId, recipientId: admin.id, kind: "YOUR_TURN", closedAt: null } })).toBe(1);
    expect(await db.notification.count({ where: { jobId, recipientId: billing.id } })).toBe(0);

    // Audit Admin prints and Admin bills, each with a date and no hours.
    const printed = "2026-12-10";
    const billed = "2026-12-12";
    expect(await completeAdminStep(senior, jobId, "PRINTING", printed)).toMatchObject({ ok: false });
    expect(await completeAdminStep(billing, jobId, "PRINTING", printed)).toMatchObject({ ok: false });
    expect(await completeAdminStep(admin, jobId, "PRINTING", "2999-01-01")).toMatchObject({ ok: false, fieldErrors: { date: expect.any(Array) } });
    expect(await completeAdminStep(admin, jobId, "PRINTING", "")).toMatchObject({ ok: false, fieldErrors: { date: expect.any(Array) } });
    expect(await completeAdminStep(admin, jobId, "BILL", billed)).toMatchObject({ ok: false, error: expect.stringContaining("Someone else") });
    expect(await completeAdminStep(admin, jobId, "PRINTING", printed)).toMatchObject({ ok: true });
    expect(await db.notification.count({ where: { jobId, recipientId: billing.id, kind: "YOUR_TURN", closedAt: null } })).toBe(1);
    expect(await completeAdminStep(admin, jobId, "FINAL_REVIEW", billed)).toMatchObject({ ok: false });
    expect(await completeAdminStep(admin, jobId, "BILL", billed)).toMatchObject({ ok: false });
    expect(await completeAdminStep(billing, jobId, "BILL", billed)).toMatchObject({ ok: true });
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: jobId } })).stage).toBe("DESPATCH");
    const history = await db.auditStageChange.findMany({ where: { jobId, toStage: { in: ["BILL", "DESPATCH"] } }, orderBy: { at: "asc" } });
    expect(history.map((row) => [row.progressNote, Number(row.hours)])).toEqual([["Printing done on 10 Dec 2026.", 0], ["Bill raised on 12 Dec 2026.", 0]]);
    const dated = await db.auditJob.findUniqueOrThrow({ where: { id: jobId } });
    expect([dated.printedAt?.toISOString().slice(0, 10), dated.billedAt?.toISOString().slice(0, 10)]).toEqual([printed, billed]);
    // The person in charge hears it is theirs to confirm.
    expect(await db.notification.count({ where: { jobId, recipientId: senior.id, kind: "YOUR_TURN", closedAt: null, message: { contains: "Client sign and despatch" } } })).toBe(1);
  });

  it("lets the person in charge record the despatch once, which completes the audit", async () => {
    const today = new Date().toISOString().slice(0, 10);
    expect(await recordDespatch(outsider, jobId, { date: today })).toMatchObject({ ok: false });
    expect(await recordDespatch(admin, jobId, { date: today })).toMatchObject({ ok: false, error: "Your role does not record despatch." });
    expect(await recordDespatch(senior, jobId, { date: "2999-01-01" })).toMatchObject({ ok: false, fieldErrors: { date: expect.any(Array) } });
    expect(await recordDespatch(senior, jobId, { date: today })).toMatchObject({ ok: true });
    const job = await db.auditJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job).toMatchObject({ stage: "DESPATCH", despatchedById: senior.id });
    expect(await db.notification.count({ where: { jobId, kind: "YOUR_TURN", closedAt: null } })).toBe(0);
    expect(await recordDespatch(senior, jobId, { date: today })).toMatchObject({ ok: false, error: "The despatch is already recorded." });
  });

  it("warns the person in charge once after a month with no despatch, and the Manager not at all", async () => {
    const lateJob = await db.auditJob.create({
      data: { clientId, year: 2025, stage: "DESPATCH", createdById: manager.id, createdAt: new Date(Date.now() - 50 * DAY) },
    });
    await db.auditStageChange.create({
      data: { jobId: lateJob.id, fromStage: "BILL", toStage: "DESPATCH", byId: admin.id, at: new Date(Date.now() - 31 * DAY), progressNote: "Bill raised.", hours: 0, nextAction: "Despatch" },
    });
    // The database is shared with other tests, so look only at this job's warnings.
    const warnings = (id: string) => db.notification.count({ where: { jobId: id, kind: "DESPATCH_CHECK" } });
    await raiseDespatchChecks();
    expect(await warnings(lateJob.id)).toBe(1);
    const warning = await db.notification.findFirstOrThrow({ where: { jobId: lateJob.id, kind: "DESPATCH_CHECK" } });
    expect(warning.recipientId).toBe(senior.id);
    expect(warning.message).toBe("FY 2025 report was sent to the client 31 days ago. Has it been despatched? Please record it.");
    // Never again for the same job, even if the first warning is closed.
    await db.notification.updateMany({ where: { id: warning.id }, data: { closedAt: new Date() } });
    await raiseDespatchChecks();
    await raiseDespatchChecks(new Date(Date.now() + 60 * DAY));
    expect(await warnings(lateJob.id)).toBe(1);
    // The ordinary no-update alerts leave jobs waiting at the despatch stage alone.
    await raiseNoUpdateAlerts(new Date(Date.now() + 60 * DAY));
    expect(await db.notification.count({ where: { jobId: lateJob.id, kind: { in: ["NO_UPDATE_MANAGER", "NO_UPDATE_PARTNER"] } } })).toBe(0);
    // Recording the despatch ends it.
    expect(await recordDespatch(senior, lateJob.id, { date: new Date().toISOString().slice(0, 10) })).toMatchObject({ ok: true });
  });

  it("does not warn before a month", async () => {
    const freshJob = await db.auditJob.create({ data: { clientId, year: 2024, stage: "DESPATCH", createdById: manager.id } });
    await db.auditStageChange.create({
      data: { jobId: freshJob.id, fromStage: "BILL", toStage: "DESPATCH", byId: admin.id, at: new Date(Date.now() - 10 * DAY), progressNote: "Bill raised.", hours: 0, nextAction: "Despatch" },
    });
    await raiseDespatchChecks();
    expect(await db.notification.count({ where: { jobId: freshJob.id, kind: "DESPATCH_CHECK" } })).toBe(0);
  });
});
