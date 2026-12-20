import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { recordDespatch } from "@/lib/jobs/despatch";
import { archiveAudit, canRecordXbrl, recordMitrs, recordXbrl } from "@/lib/jobs/completion";
import { completeSecretarialStep } from "@/lib/jobs/secretarial";
import { checkStageMove } from "@/lib/jobs/stages";
import { completeAdminStep, moveAuditStage } from "@/lib/jobs/service";
import { raiseNoUpdateAlerts } from "@/lib/notifications/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
const DAY = 86_400_000;
let manager: Person, partner: Person, senior: Person, admin: Person, outsider: Person, billing: Person, secretary: Person, secretaryAssistant: Person, masterAdmin: Person;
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
  secretary = await staff("SECRETARIAL", "Close Secretarial");
  secretaryAssistant = await staff("SECRETARIAL_ASSISTANT", "Close Secretarial Assistant");
  masterAdmin = await staff("MASTER_ADMIN", "Close Master Admin");
  const client = await db.client.create({
    data: {
      name: `Close Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12,
      ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id, services: ["AUDIT", "SECRETARIAL"],
      secretarialId: secretary.id,
    },
  });
  clientId = client.id;
  jobId = (await db.auditJob.create({ data: { clientId, year: 2026, stage: "FINAL_REVIEW", createdById: manager.id } })).id;
});

describe("printing, billing, MBRS and completion (database)", () => {
  it("runs Finalisation → printing → bill → despatch, each by the right person", async () => {
    // Final review and finalisation are one stage and only the client's Manager completes it.
    expect(await moveAuditStage(senior, jobId, note())).toMatchObject({ ok: false });
    expect(await moveAuditStage(manager, jobId, note())).toMatchObject({ ok: true });
    // The team is then told to send the report for printing.
    expect(await db.notification.count({ where: { jobId, recipientId: senior.id, kind: "YOUR_TURN", closedAt: null, message: { contains: "please send the report for printing" } } })).toBe(1);
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: jobId } })).stage).toBe("PRINTING");
    // Audit Admin and Admin are both told it is their turn, at the same time.
    const open = (recipientId: string, id = jobId) => db.notification.count({ where: { jobId: id, recipientId, kind: "YOUR_TURN", closedAt: null } });
    expect(await open(admin.id)).toBe(1);
    expect(await open(billing.id)).toBe(1);

    // Each records their own step with a date and no hours, in either order. Billing first this time.
    const printed = "2026-12-10";
    const billed = "2026-12-12";
    expect(await completeAdminStep(senior, jobId, "PRINTING", printed)).toMatchObject({ ok: false });
    expect(await completeAdminStep(billing, jobId, "PRINTING", printed)).toMatchObject({ ok: false });
    expect(await completeAdminStep(admin, jobId, "BILL", billed)).toMatchObject({ ok: false });
    expect(await completeAdminStep(billing, jobId, "BILL", "2999-01-01")).toMatchObject({ ok: false, fieldErrors: { date: expect.any(Array) } });
    expect(await completeAdminStep(billing, jobId, "BILL", "")).toMatchObject({ ok: false, fieldErrors: { date: expect.any(Array) } });
    expect(await completeAdminStep(billing, jobId, "FINAL_REVIEW", billed)).toMatchObject({ ok: false });
    expect(await completeAdminStep(billing, jobId, "BILL", billed)).toMatchObject({ ok: true });
    // The job stays at printing and billing; only Admin's notice is closed.
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: jobId } })).stage).toBe("PRINTING");
    expect(await open(billing.id)).toBe(0);
    expect(await open(admin.id)).toBe(1);
    expect(await completeAdminStep(billing, jobId, "BILL", billed)).toMatchObject({ ok: false, error: "The billing is already recorded." });
    // The audit is not complete until both are done.
    expect(await recordDespatch(senior, jobId, { date: new Date().toISOString().slice(0, 10) })).toMatchObject({ ok: false, error: "This audit is not complete yet." });

    // Secretarial hears nothing until the report is printed.
    expect(await open(secretary.id)).toBe(0);
    expect(await completeAdminStep(admin, jobId, "PRINTING", printed)).toMatchObject({ ok: true });
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: jobId } })).stage).toBe("DESPATCH");
    // Printed, but the XBRL is compulsory: the team is told, and Secretarial cannot go on yet.
    expect(await open(secretary.id)).toBe(0);
    expect(await db.notification.count({ where: { jobId, recipientId: senior.id, kind: "XBRL_WAITING", closedAt: null } })).toBe(1);
    expect(await completeSecretarialStep(secretary, jobId, "MBRS", printed)).toMatchObject({ ok: false, error: "The XBRL has not been generated yet." });
    for (const other of [outsider, billing]) expect(await recordXbrl(other, jobId, printed)).toMatchObject({ ok: false });
    expect(await recordXbrl(senior, jobId, printed)).toMatchObject({ ok: true });
    expect(await recordXbrl(manager, jobId, printed)).toMatchObject({ ok: false, error: "The XBRL is already recorded." });
    expect(await db.notification.count({ where: { jobId, kind: "XBRL_WAITING", closedAt: null } })).toBe(0);
    // Now both Secretarial roles are asked to acknowledge the report and XBRL and submit the MBRS.
    expect(await open(secretary.id)).toBe(1);
    expect(await open(secretaryAssistant.id)).toBe(1);
    expect(await open(admin.id)).toBe(0);
    const history = await db.auditStageChange.findMany({ where: { jobId, fromStage: "PRINTING" }, orderBy: { at: "asc" } });
    expect(history.map((row) => [row.progressNote, row.toStage, Number(row.hours)])).toEqual([
      ["Bill raised on 12 Dec 2026.", "PRINTING", 0],
      ["Printing done on 10 Dec 2026.", "DESPATCH", 0],
    ]);
    const dated = await db.auditJob.findUniqueOrThrow({ where: { id: jobId } });
    expect([dated.printedAt?.toISOString().slice(0, 10), dated.billedAt?.toISOString().slice(0, 10)]).toEqual([printed, billed]);
    // Nobody is asked to despatch: the audit is simply complete.
    expect(await db.notification.count({ where: { jobId, recipientId: senior.id, kind: "YOUR_TURN", closedAt: null, message: { contains: "despatch" } } })).toBe(0);
  });

  it("also works printing first, and the job moves on only when both are done", async () => {
    const other = await db.auditJob.create({ data: { clientId, year: 2020, stage: "PRINTING", createdById: manager.id } });
    expect(await completeAdminStep(admin, other.id, "PRINTING", "2026-12-01")).toMatchObject({ ok: true });
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: other.id } })).stage).toBe("PRINTING");
    expect(await completeAdminStep(billing, other.id, "BILL", "2026-12-02")).toMatchObject({ ok: true });
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: other.id } })).stage).toBe("DESPATCH");
  });

  it("lets Secretarial record the acknowledgement and the MBRS, once each, and nobody else", async () => {
    const open = (recipientId: string) => db.notification.count({ where: { jobId, recipientId, kind: "YOUR_TURN", closedAt: null } });
    const today = new Date().toISOString().slice(0, 10);
    // Only the two Secretarial roles record these.
    for (const other of [senior, manager, partner, admin, billing]) {
      expect(await completeSecretarialStep(other, jobId, "MBRS", today)).toMatchObject({ ok: false, error: "Only Secretarial records this." });
    }
    expect(await completeSecretarialStep(secretary, jobId, "DESPATCH", today)).toMatchObject({ ok: false });
    expect(await completeSecretarialStep(secretary, jobId, "MBRS", "2999-01-01")).toMatchObject({ ok: false, fieldErrors: { date: expect.any(Array) } });
    expect(await completeSecretarialStep(secretary, jobId, "MBRS", "")).toMatchObject({ ok: false, fieldErrors: { date: expect.any(Array) } });
    expect(await completeSecretarialStep(secretaryAssistant, jobId, "ACKNOWLEDGE", "2026-12-11")).toMatchObject({ ok: true });
    expect(await open(secretary.id)).toBe(1); // still waiting on the MBRS
    expect(await completeSecretarialStep(secretary, jobId, "ACKNOWLEDGE", "2026-12-12")).toMatchObject({ ok: false, error: "Report and XBRL acknowledged is already recorded." });
    expect(await completeSecretarialStep(secretary, jobId, "MBRS", "2026-12-13")).toMatchObject({ ok: true });
    expect(await open(secretary.id)).toBe(0);
    expect(await open(secretaryAssistant.id)).toBe(0);
    const job = await db.auditJob.findUniqueOrThrow({ where: { id: jobId } });
    expect([job.reportAcknowledgedAt?.toISOString().slice(0, 10), job.mbrsSubmittedAt?.toISOString().slice(0, 10)]).toEqual(["2026-12-11", "2026-12-13"]);
    expect([job.reportAcknowledgedById, job.mbrsSubmittedById]).toEqual([secretaryAssistant.id, secretary.id]);
    // None of this changed the stage: the audit stays complete.
    expect(job.stage).toBe("DESPATCH");
  });

  it("lets the Secretarial Assistant record on any company, and tells the client's team when the MBRS is in", async () => {
    const other = await db.client.create({
      data: { name: `Other Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, seniorId: senior.id, services: ["AUDIT", "SECRETARIAL"] },
    });
    const job = await db.auditJob.create({ data: { clientId: other.id, year: 2020, stage: "FINALISATION", xbrlGeneratedAt: new Date("2026-12-01"), createdById: manager.id } });
    const told = (recipientId: string) => db.notification.count({ where: { jobId: job.id, recipientId, kind: "MBRS_SUBMITTED" } });
    // The Assistant needs no appointment: she can update any company. Her name is recorded against the date.
    expect(await completeSecretarialStep(secretaryAssistant, job.id, "ACKNOWLEDGE", "2026-12-02")).toMatchObject({ ok: true });
    expect(await db.notification.count({ where: { jobId: job.id, recipientId: senior.id, kind: "REPORT_ACKNOWLEDGED" } })).toBe(1);
    expect(await told(senior.id)).toBe(0);
    expect(await completeSecretarialStep(secretaryAssistant, job.id, "MBRS", "2026-12-03")).toMatchObject({ ok: true });
    expect(await db.auditJob.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ reportAcknowledgedById: secretaryAssistant.id, mbrsSubmittedById: secretaryAssistant.id });
    // The person in charge and the Manager hear about the MBRS, once; Secretarial are not told about their own work.
    expect(await told(senior.id)).toBe(1);
    expect(await told(manager.id)).toBe(1);
    expect(await told(secretary.id)).toBe(0);
    const note = await db.notification.findFirstOrThrow({ where: { jobId: job.id, recipientId: senior.id, kind: "MBRS_SUBMITTED" } });
    expect(note.message).toContain("3 Dec 2026");
    expect(note.message).toContain("Close Secretarial Assistant");
  });

  it("lets the client's team record the dates when the secretarial work is with another firm", async () => {
    const other = await db.client.create({
      data: { name: `Firm Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, seniorId: senior.id, secretarialFirm: "Other Secretarial Firm", services: ["AUDIT"] },
    });
    const job = await db.auditJob.create({ data: { clientId: other.id, year: 2021, stage: "FINALISATION", xbrlGeneratedAt: new Date("2026-12-01"), createdById: manager.id } });
    // Our Secretarial have nothing to do with it, and an outsider cannot record either.
    expect(await completeSecretarialStep(secretary, job.id, "ACKNOWLEDGE", "2026-12-02")).toMatchObject({ ok: false, error: "The secretarial work is with another firm. Only the client's team records these dates." });
    expect(await completeSecretarialStep(outsider, job.id, "ACKNOWLEDGE", "2026-12-02")).toMatchObject({ ok: false });
    expect(await completeSecretarialStep(senior, job.id, "ACKNOWLEDGE", "2026-12-02")).toMatchObject({ ok: true });
    expect(await completeSecretarialStep(manager, job.id, "MBRS", "2026-12-03")).toMatchObject({ ok: true });
    expect(await db.auditJob.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ reportAcknowledgedById: senior.id, mbrsSubmittedById: manager.id });
    // The other side of the team hears about each date; the person who recorded it does not.
    expect(await db.notification.count({ where: { jobId: job.id, recipientId: manager.id, kind: "REPORT_ACKNOWLEDGED" } })).toBe(1);
    expect(await db.notification.count({ where: { jobId: job.id, recipientId: senior.id, kind: "MBRS_SUBMITTED" } })).toBe(1);
    expect(await db.notification.count({ where: { jobId: job.id, recipientId: senior.id, kind: "REPORT_ACKNOWLEDGED" } })).toBe(0);
  });

  it("lets the Master Admin fix a stuck job: closing steps, XBRL and the secretarial dates, but not a review sign-off", async () => {
    const co = await db.client.create({
      data: { name: `Fix Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, seniorId: senior.id, services: ["AUDIT", "SECRETARIAL"] },
    });
    const job = await db.auditJob.create({ data: { clientId: co.id, year: 2017, stage: "PRINTING", createdById: manager.id } });
    // Stepping in for the person responsible needs a reason, which is kept in the history and the audit log.
    expect(await completeAdminStep(masterAdmin, job.id, "PRINTING", "2026-12-01")).toMatchObject({ ok: false, fieldErrors: { reason: expect.any(Array) } });
    expect(await completeAdminStep(masterAdmin, job.id, "PRINTING", "2026-12-01", { reason: "Audit Admin is on leave" })).toMatchObject({ ok: true });
    expect(await completeAdminStep(masterAdmin, job.id, "BILL", "2026-12-02", { reason: "Admin is on leave" })).toMatchObject({ ok: true });
    const history = await db.auditStageChange.findMany({ where: { jobId: job.id } });
    expect(history.some((row) => row.progressNote.includes("Audit Admin is on leave"))).toBe(true);
    expect(await db.auditLog.count({ where: { entityId: job.id, actorId: masterAdmin.id, action: "AUDIT_STAGE_CHANGED" } })).toBeGreaterThanOrEqual(2);
    expect(await recordXbrl(masterAdmin, job.id, "2026-12-03")).toMatchObject({ ok: true });
    expect(await completeSecretarialStep(masterAdmin, job.id, "ACKNOWLEDGE", "2026-12-04")).toMatchObject({ ok: true });
    expect(await completeSecretarialStep(masterAdmin, job.id, "MBRS", "2026-12-05")).toMatchObject({ ok: true });
    // Each is logged against the Master Admin, so the audit log shows who fixed it.
    expect(await db.auditJob.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ xbrlGeneratedById: masterAdmin.id, mbrsSubmittedById: masterAdmin.id });
    // A review sign-off still belongs to the reviewer.
    expect(checkStageMove({ id: masterAdmin.id, role: "MASTER_ADMIN" }, "PARTNER_REVIEW", { managerId: manager.id, partnerId: partner.id, signingPartnerIds: [] })).toMatchObject({ ok: false });
    expect(checkStageMove({ id: masterAdmin.id, role: "MASTER_ADMIN" }, "IN_PROGRESS", { managerId: manager.id, partnerId: partner.id, signingPartnerIds: [] })).toMatchObject({ ok: true });
  });

  it("lets Secretarial record from finalisation onwards, once the team has recorded the XBRL, but not before", async () => {
    const early = await db.auditJob.create({ data: { clientId, year: 2019, stage: "CLEAR_REVIEW", createdById: manager.id } });
    expect(await completeSecretarialStep(secretary, early.id, "MBRS", "2026-12-01")).toMatchObject({ ok: false, error: "You do not have permission to update this job." });
    expect(await recordXbrl(senior, early.id, "2026-12-01")).toMatchObject({ ok: false, error: "The report has not passed its final review yet." });
    // Secretarial cannot record the XBRL: the client's team does, on the day they generate it. Then Secretarial acknowledge and submit.
    const finalising = await db.auditJob.create({ data: { clientId, year: 2018, stage: "FINALISATION", createdById: manager.id } });
    expect(await completeSecretarialStep(secretary, finalising.id, "ACKNOWLEDGE", "2026-12-01")).toMatchObject({ ok: false, error: "The XBRL has not been generated yet." });
    expect(await recordXbrl(secretaryAssistant, finalising.id, "2026-12-01")).toMatchObject({ ok: false, error: "Only the client's team records the XBRL." });
    expect(await recordXbrl(senior, finalising.id, "2026-12-01")).toMatchObject({ ok: true });
    expect(await completeSecretarialStep(secretary, finalising.id, "ACKNOWLEDGE", "2026-12-02")).toMatchObject({ ok: true });
    expect(await completeSecretarialStep(secretary, finalising.id, "MBRS", "2026-12-03")).toMatchObject({ ok: true });
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: finalising.id } })).stage).toBe("FINALISATION");
    expect(canRecordXbrl(senior, { managerId: manager.id, seniorId: senior.id, assignedStaff: [] })).toBe(true);
  });

  it("lets the person in charge note the despatch date, once, but only on a complete audit", async () => {
    const today = new Date().toISOString().slice(0, 10);
    expect(await recordDespatch(outsider, jobId, { date: today })).toMatchObject({ ok: false });
    expect(await recordDespatch(admin, jobId, { date: today })).toMatchObject({ ok: false, error: "Your role does not record despatch." });
    expect(await recordDespatch(senior, jobId, { date: "2999-01-01" })).toMatchObject({ ok: false, fieldErrors: { date: expect.any(Array) } });
    expect(await recordDespatch(senior, jobId, { date: today })).toMatchObject({ ok: true, message: "Despatch recorded." });
    expect(await db.auditJob.findUniqueOrThrow({ where: { id: jobId } })).toMatchObject({ stage: "DESPATCH", despatchedById: senior.id });
    expect(await recordDespatch(senior, jobId, { date: today })).toMatchObject({ ok: false, error: "The despatch is already dealt with." });
  });

  it("opens the Form C job when the audit completes, once, and only for a Sdn Bhd with the Tax service", async () => {
    const complete = async (services: ("AUDIT" | "TAX")[], existing = false) => {
      const co = await db.client.create({
        data: { name: `Form C Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 30, fyeMonth: 6, ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id, services },
      });
      if (existing) await db.taxJob.create({ data: { clientId: co.id, form: "FORM_C", periodEnd: new Date("2025-06-30"), createdById: manager.id } });
      const job = await db.auditJob.create({ data: { clientId: co.id, year: 2025, stage: "PRINTING", createdById: manager.id } });
      await completeAdminStep(admin, job.id, "PRINTING", "2026-12-01");
      expect(await db.taxJob.count({ where: { clientId: co.id } })).toBe(existing ? 1 : 0);
      expect(await completeAdminStep(billing, job.id, "BILL", "2026-12-02")).toMatchObject({ ok: true });
      return db.taxJob.findMany({ where: { clientId: co.id }, include: { notifications: true } });
    };
    const [made, ...rest] = await complete(["AUDIT", "TAX"]);
    expect(rest).toHaveLength(0);
    expect([made.form, made.periodEnd.toISOString().slice(0, 10), made.dueDate?.toISOString().slice(0, 10)]).toEqual(["FORM_C", "2025-06-30", "2026-01-31"]);
    expect(made.notifications.map((n) => n.recipientId)).toContain(senior.id);
    expect(await complete(["AUDIT"])).toHaveLength(0);
    expect(await complete(["AUDIT", "TAX"], true)).toHaveLength(1);
  });

  it("archives a complete audit only after XBRL, MBRS, Form C and MITRS", async () => {
    const co = await db.client.create({
      data: { name: `Archive Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, seniorId: senior.id, services: ["AUDIT", "TAX", "SECRETARIAL"] },
    });
    const job = await db.auditJob.create({ data: { clientId: co.id, year: 2025, stage: "DESPATCH", printedAt: new Date("2026-01-05"), createdById: manager.id } });
    const form = await db.taxJob.create({ data: { clientId: co.id, form: "FORM_C", periodEnd: new Date("2025-12-31"), createdById: manager.id } });
    expect(await archiveAudit(senior, job.id)).toMatchObject({ ok: false });
    expect(await archiveAudit(admin, job.id)).toMatchObject({ ok: false, error: "Still waiting for the XBRL, the MBRS submission, the Form C filing, the MITRS submission." });
    await recordXbrl(senior, job.id, "2026-01-06");
    expect(await completeSecretarialStep(secretary, job.id, "MBRS", "2026-01-07")).toMatchObject({ ok: false, error: expect.stringContaining("acknowledged first") });
    await completeSecretarialStep(secretary, job.id, "ACKNOWLEDGE", "2026-01-06");
    await completeSecretarialStep(secretary, job.id, "MBRS", "2026-01-07");
    expect(await recordMitrs(senior, form.id, "2026-02-01")).toMatchObject({ ok: false, error: "File the Form C first." });
    await db.taxJob.update({ where: { id: form.id }, data: { stage: "FILED" } });
    for (const other of [outsider, manager, admin]) expect(await recordMitrs(other, form.id, "2026-02-01")).toMatchObject({ ok: false });
    expect(await recordMitrs(senior, form.id, "2026-02-01")).toMatchObject({ ok: true });
    expect(await archiveAudit(admin, job.id)).toMatchObject({ ok: true });
    expect(await archiveAudit(billing, job.id)).toMatchObject({ ok: false, error: "This audit is already archived." });
  });

  it("never chases a complete audit for despatch or for no update", async () => {
    const lateJob = await db.auditJob.create({
      data: { clientId, year: 2025, stage: "DESPATCH", createdById: manager.id, createdAt: new Date(Date.now() - 50 * DAY) },
    });
    await db.auditStageChange.create({
      data: { jobId: lateJob.id, fromStage: "PRINTING", toStage: "DESPATCH", byId: admin.id, at: new Date(Date.now() - 90 * DAY), progressNote: "Bill raised.", hours: 0, nextAction: "Done" },
    });
    await raiseNoUpdateAlerts(new Date(Date.now() + 60 * DAY));
    expect(await db.notification.count({ where: { jobId: lateJob.id, kind: { in: ["NO_UPDATE_MANAGER", "NO_UPDATE_PARTNER", "DESPATCH_CHECK"] } } })).toBe(0);
  });
});
