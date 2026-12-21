import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { bulkAssignClients } from "@/lib/clients/bulk";
import { createAuditJob, moveAuditStage } from "@/lib/jobs/service";
import { assignJobTeam } from "@/lib/jobs/team";
import { DOC_KEYS } from "@/lib/preaudit/content";
import { driveToApproval, fillAndSubmit, validContent, validReview } from "@/lib/preaudit/fixtures";
import {
  approvePreAudit,
  delegatePreAuditApproval,
  readPreAudit,
  returnToManager,
  returnToPic,
  savePreAuditReview,
  savePreAuditSection,
  sendToPartner,
  submitPreAudit,
} from "@/lib/preaudit/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, jointManager: Person, otherManager: Person, partner: Person, otherPartner: Person, senior: Person, otherSenior: Person, junior: Person, otherJunior: Person, master: Person;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `PRE-${id}`, name, email: `pre-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
const stage = async (jobId: string) => (await db.auditJob.findUniqueOrThrow({ where: { id: jobId } })).stage;
async function company(over: { seniorId?: string | null; assigned?: string[] } = {}) {
  const client = await db.client.create({
    data: {
      name: `PRE Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, partnerId: partner.id,
      seniorId: over.seniorId === undefined ? senior.id : over.seniorId, services: ["AUDIT"],
      assignedStaff: { create: (over.assigned ?? []).map((staffId) => ({ staffId })) },
    },
  });
  return client.id;
}
// A job at the Pre-audit stage, opened through the real services so its period team is recorded.
async function jobAtPreAudit(clientId: string, year: number) {
  expect(await createAuditJob(manager, clientId, { year })).toMatchObject({ ok: true });
  const job = await db.auditJob.findFirstOrThrow({ where: { clientId, year } });
  await db.auditJob.update({ where: { id: job.id }, data: { stage: "PRE_AUDIT" } });
  await db.$transaction((tx) => import("@/lib/preaudit/service").then((m) => m.ensurePreAudit(tx, job.id, manager.id)));
  return job.id;
}
const people = () => ({ picId: senior.id, managerId: manager.id, partnerId: partner.id });

beforeAll(async () => {
  manager = await staff("MANAGER", "PRE Manager");
  jointManager = await staff("MANAGER", "PRE Joint");
  otherManager = await staff("MANAGER", "PRE Other Manager");
  partner = await staff("PARTNER", "PRE Partner");
  otherPartner = await staff("PARTNER", "PRE Other Partner");
  senior = await staff("SENIOR_1", "PRE Senior");
  otherSenior = await staff("SENIOR_2", "PRE Other Senior");
  junior = await staff("JUNIOR_1", "PRE Junior");
  otherJunior = await staff("JUNIOR_2", "PRE Other Junior");
  master = await staff("MASTER_ADMIN", "PRE Master");
});

describe("Pre-Audit: the staff form (database)", () => {
  it("opens when the job reaches Pre-audit and tells the person in charge, and never opens for a job already Ready", async () => {
    const clientId = await company({ assigned: [junior.id] });
    expect(await createAuditJob(manager, clientId, { year: 2025 })).toMatchObject({ ok: true });
    const job = await db.auditJob.findFirstOrThrow({ where: { clientId, year: 2025 } });
    expect(await moveAuditStage(junior, job.id, { fromStage: "", hours: "0", progressNote: "In", nextAction: "Pre-audit" })).toMatchObject({ ok: true });
    expect(await moveAuditStage(junior, job.id, { fromStage: "DOCUMENTS_RECEIVED", hours: "0", progressNote: "Docs in", nextAction: "Pre-audit" })).toMatchObject({ ok: true });
    const record = await db.preAudit.findUniqueOrThrow({ where: { auditJobId: job.id }, include: { versions: true } });
    expect(record).toMatchObject({ state: "DRAFT", currentNumber: 1 });
    expect(record.versions).toHaveLength(1);
    expect(await db.notification.count({ where: { jobId: job.id, recipientId: senior.id, message: { contains: "Pre-Audit form" } } })).toBe(1);

    // A job that is already Ready (approved before this existed) is never given a Pre-Audit.
    const ready = await db.auditJob.create({ data: { clientId, year: 2020, stage: "READY", createdById: manager.id } });
    expect(await readPreAudit(manager.id, ready.id)).toMatchObject({ record: null });
    expect(await db.preAudit.count({ where: { auditJobId: ready.id } })).toBe(0);
  });

  it("saves a half-empty draft, keeps every section, and lets only the people on this job edit", async () => {
    const jobId = await jobAtPreAudit(await company({ assigned: [junior.id] }), 2025);
    expect(await savePreAuditSection(senior.id, jobId, 1, "documents", { bank: { status: "OUTSTANDING", note: "Dec missing" } })).toMatchObject({ ok: true });
    expect(await savePreAuditSection(junior.id, jobId, 1, "sales", { movements: "Revenue up" })).toMatchObject({ ok: true });
    const saved = await db.preAuditVersion.findFirstOrThrow({ where: { preAudit: { auditJobId: jobId }, number: 1 } });
    const content = saved.content as { documents: { bank: { status: string }; trialBalance: { status: string } }; sales: { movements: string } };
    expect(content.documents.bank.status).toBe("OUTSTANDING");
    expect(content.documents.trialBalance.status).toBe("NOT_CHECKED");
    expect(content.sales.movements).toBe("Revenue up");
    // Everyone else is refused, including by direct request.
    for (const who of [otherSenior, otherJunior, manager, otherManager, partner, master]) expect(await savePreAuditSection(who.id, jobId, 1, "documents", { bank: { status: "RECEIVED" } })).toMatchObject({ ok: false });
    expect(await savePreAuditSection(senior.id, jobId, 1, "nonsense", {})).toMatchObject({ ok: false });
    expect(await savePreAuditSection(senior.id, jobId, 1, "documents", { bank: { status: "MAYBE" } })).toMatchObject({ ok: false });
  });

  it("lets only the person in charge submit, and only when the minimum is met (not every document received)", async () => {
    const jobId = await jobAtPreAudit(await company({ assigned: [junior.id] }), 2025);
    const early = await submitPreAudit(senior.id, jobId, 1);
    expect(early).toMatchObject({ ok: false });
    const content = validContent();
    for (const section of ["documents", "sales", "findings", "work", "submit"] as const) await savePreAuditSection(senior.id, jobId, 1, section, content[section]);
    expect(await submitPreAudit(junior.id, jobId, 1)).toMatchObject({ ok: false, error: "Only the person in charge of this job can submit the Pre-Audit." });
    expect(await submitPreAudit(otherSenior.id, jobId, 1)).toMatchObject({ ok: false });
    // An outstanding document with no follow-up stops submission; a Not applicable needs its reason.
    await savePreAuditSection(senior.id, jobId, 1, "documents", { ...content.documents, payroll: { status: "OUTSTANDING", note: "Awaiting", followUp: "" }, loans: { status: "NOT_APPLICABLE", note: "" } });
    const blocked = await submitPreAudit(senior.id, jobId, 1);
    expect(blocked).toMatchObject({ ok: false });
    expect(JSON.stringify(blocked)).toContain("Payroll records: say who follows up");
    expect(JSON.stringify(blocked)).toContain("Loan statements: give the reason it is not applicable");
    await savePreAuditSection(senior.id, jobId, 1, "documents", content.documents);
    expect(await submitPreAudit(senior.id, jobId, 1)).toMatchObject({ ok: true });
    // A submitted version cannot be edited or submitted again.
    expect(await savePreAuditSection(senior.id, jobId, 1, "documents", content.documents)).toMatchObject({ ok: false });
    expect(await submitPreAudit(senior.id, jobId, 1)).toMatchObject({ ok: false });
    // Managers are told; the preparer is not.
    expect(await db.notification.count({ where: { jobId, recipientId: manager.id, kind: "MANAGER_REVIEW" } })).toBe(1);
  });

  it("asks for the count arrangements the job needs, and accepts recorded sales instead of an explanation", async () => {
    const clientId = await company();
    const jobId = await jobAtPreAudit(clientId, 2025);
    await db.auditJob.update({ where: { id: jobId }, data: { needsStockCount: true } });
    const content = validContent();
    content.sales.explanation = "";
    for (const section of ["documents", "sales", "findings", "work", "submit"] as const) await savePreAuditSection(senior.id, jobId, 1, section, content[section]);
    let result = await submitPreAudit(senior.id, jobId, 1);
    expect(JSON.stringify(result)).toContain("current annual sales");
    expect(JSON.stringify(result)).toContain("stock count");
    const job = await db.auditJob.findUniqueOrThrow({ where: { id: jobId } });
    const period = await db.financialPeriod.findUniqueOrThrow({ where: { id: job.periodId! } });
    await db.clientSalesRevision.create({ data: { clientId, periodStart: new Date("2025-01-01T00:00:00Z"), periodEnd: period.endsOn, revisionNo: 1, amount: 1000000, status: "PRELIMINARY", source: "UNAUDITED_FS", recordedById: senior.id } });
    await savePreAuditSection(senior.id, jobId, 1, "findings", { ...content.findings, stockCount: "Attend the year-end count" });
    result = await submitPreAudit(senior.id, jobId, 1);
    expect(result).toMatchObject({ ok: true });
  });

  it("lets a Manager help with the audit work for a Junior-only team and signs it, but nothing else", async () => {
    const jobId = await jobAtPreAudit(await company({ seniorId: null, assigned: [junior.id] }), 2025);
    expect(await savePreAuditSection(manager.id, jobId, 1, "work", { procedures: "Planning by Manager" })).toMatchObject({ ok: true });
    expect(await savePreAuditSection(manager.id, jobId, 1, "documents", { bank: { status: "RECEIVED" } })).toMatchObject({ ok: false });
    const version = await db.preAuditVersion.findFirstOrThrow({ where: { preAudit: { auditJobId: jobId } } });
    expect((version.content as { work: { enteredByManagerId: string } }).work.enteredByManagerId).toBe(manager.id);
    // The Junior can submit (no Senior), and cannot forge the mark by posting it.
    expect(await savePreAuditSection(junior.id, jobId, 1, "work", { procedures: "Junior text", enteredByManagerId: "someone-else" })).toMatchObject({ ok: true });
    const again = await db.preAuditVersion.findFirstOrThrow({ where: { preAudit: { auditJobId: jobId } } });
    expect((again.content as { work: { enteredByManagerId: string } }).work.enteredByManagerId).toBe(manager.id);
    // With a Senior on the job a Manager gets no such access.
    const withSenior = await jobAtPreAudit(await company(), 2025);
    expect(await savePreAuditSection(manager.id, withSenior, 1, "work", { procedures: "x" })).toMatchObject({ ok: false });
  });
});

describe("Pre-Audit: Manager review and Partner decision (database)", () => {
  it("runs the whole route: return, revise, resubmit, send, Partner returns, re-review, approve with Ready in the same save", async () => {
    const jobId = await jobAtPreAudit(await company(), 2025);
    expect(await fillAndSubmit(senior.id, jobId)).toMatchObject({ ok: true });
    // Only the client's Manager reviews; not another Manager, the Partner or staff.
    for (const who of [otherManager, partner, senior, junior]) expect(await savePreAuditReview(who.id, jobId, 1, validReview())).toMatchObject({ ok: false });
    expect(await returnToPic(otherManager.id, jobId, 1, "x reason")).toMatchObject({ ok: false });
    expect(await returnToPic(manager.id, jobId, 1, "")).toMatchObject({ ok: false });
    expect(await returnToPic(manager.id, jobId, 1, "Add the bank reconciliations")).toMatchObject({ ok: true });
    // Version 1 is kept, version 2 is a copy for the person in charge.
    const versions = await db.preAuditVersion.findMany({ where: { preAudit: { auditJobId: jobId } }, orderBy: { number: "asc" } });
    expect(versions.map((row) => [row.number, row.state])).toEqual([[1, "RETURNED_TO_PIC"], [2, "DRAFT"]]);
    expect(versions[0].returnReason).toBe("Add the bank reconciliations");
    expect(JSON.stringify(versions[1].content)).toBe(JSON.stringify(versions[0].content));
    // The old version number is now stale for every action.
    expect(await submitPreAudit(senior.id, jobId, 1)).toMatchObject({ ok: false });
    expect(await savePreAuditSection(senior.id, jobId, 1, "documents", {})).toMatchObject({ ok: false });
    expect(await submitPreAudit(senior.id, jobId, 2)).toMatchObject({ ok: true });

    // The Manager must finish the review before sending.
    expect(await sendToPartner(manager.id, jobId, 2)).toMatchObject({ ok: false });
    expect(await savePreAuditReview(manager.id, jobId, 2, validReview())).toMatchObject({ ok: true });
    expect(await sendToPartner(manager.id, jobId, 2)).toMatchObject({ ok: true });
    expect(await returnToManager(otherPartner.id, jobId, 2, "Not my client")).toMatchObject({ ok: false });
    expect(await returnToManager(partner.id, jobId, 2, "Explain the risk response")).toMatchObject({ ok: true });
    const afterReturn = await db.preAudit.findUniqueOrThrow({ where: { auditJobId: jobId } });
    expect(afterReturn).toMatchObject({ state: "SUBMITTED", currentNumber: 3 });
    expect(await approvePreAudit(partner.id, jobId, 2, { checklistConfirmed: true })).toMatchObject({ ok: false });
    expect(await sendToPartner(manager.id, jobId, 3)).toMatchObject({ ok: true });

    // Approval needs the checklist confirmation, and moves the job to Ready in the same save.
    expect(await approvePreAudit(partner.id, jobId, 3, { checklistConfirmed: false })).toMatchObject({ ok: false });
    expect(await stage(jobId)).toBe("PRE_AUDIT");
    expect(await approvePreAudit(partner.id, jobId, 3, { checklistConfirmed: true })).toMatchObject({ ok: true });
    expect(await stage(jobId)).toBe("READY");
    const record = await db.preAudit.findUniqueOrThrow({ where: { auditJobId: jobId }, include: { versions: true } });
    expect(record).toMatchObject({ state: "APPROVED", approvedById: partner.id });
    expect(record.versions.find((row) => row.number === 3)).toMatchObject({ state: "APPROVED", checklistConfirmed: true });
    expect(await db.auditStageChange.count({ where: { jobId, fromStage: "PRE_AUDIT", toStage: "READY" } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: jobId, action: "PRE_AUDIT_APPROVED" } })).toBe(1);
    // Nothing can approve it twice.
    expect(await approvePreAudit(partner.id, jobId, 3, { checklistConfirmed: true })).toMatchObject({ ok: false });
    expect(await db.auditStageChange.count({ where: { jobId, fromStage: "PRE_AUDIT", toStage: "READY" } })).toBe(1);
  });

  it("refuses approval while acceptance, independence, readiness or a Manager-marked document blocks it", async () => {
    const jobId = await jobAtPreAudit(await company(), 2025);
    await fillAndSubmit(senior.id, jobId);
    const blocked = { ...validReview(), acceptance: "UNRESOLVED" as const };
    await savePreAuditReview(manager.id, jobId, 1, blocked);
    expect(await sendToPartner(manager.id, jobId, 1)).toMatchObject({ ok: true });
    expect(await approvePreAudit(partner.id, jobId, 1, { checklistConfirmed: true })).toMatchObject({ ok: false });
    expect(await stage(jobId)).toBe("PRE_AUDIT");

    // A document the Manager says must be in hand, still Outstanding, blocks; Received or Not applicable does not.
    const second = await jobAtPreAudit(await company(), 2025);
    await fillAndSubmit(senior.id, second);
    await savePreAuditReview(manager.id, second, 1, { ...validReview(), blockingDocs: ["loans"] });
    await sendToPartner(manager.id, second, 1);
    const refused = await approvePreAudit(partner.id, second, 1, { checklistConfirmed: true });
    expect(refused).toMatchObject({ ok: false });
    expect(JSON.stringify(refused)).toContain("Loan statements");
    expect(await stage(second)).toBe("PRE_AUDIT");
  });

  it("makes delegation a hand-over of one reviewed version to one named Manager, never an approval", async () => {
    const jobId = await jobAtPreAudit(await company(), 2025);
    await fillAndSubmit(senior.id, jobId);
    // No delegation before the Manager has reviewed and sent it.
    expect(await delegatePreAuditApproval(partner.id, jobId, 1, manager.id)).toMatchObject({ ok: false });
    await savePreAuditReview(manager.id, jobId, 1, validReview());
    await sendToPartner(manager.id, jobId, 1);
    expect(await delegatePreAuditApproval(otherPartner.id, jobId, 1, manager.id)).toMatchObject({ ok: false });
    expect(await delegatePreAuditApproval(partner.id, jobId, 1, otherManager.id)).toMatchObject({ ok: false });
    expect(await delegatePreAuditApproval(partner.id, jobId, 1, senior.id)).toMatchObject({ ok: false });
    expect(await delegatePreAuditApproval(partner.id, jobId, 1, manager.id)).toMatchObject({ ok: true });
    expect(await stage(jobId)).toBe("PRE_AUDIT");
    // Only the named Manager, not the other Manager of the company or a non-signing Partner.
    await db.clientJointManager.create({ data: { clientId: (await db.auditJob.findUniqueOrThrow({ where: { id: jobId } })).clientId, staffId: jointManager.id, startsOn: new Date("2020-01-01T00:00:00Z"), addedById: manager.id, reason: "Cover" } });
    expect(await approvePreAudit(jointManager.id, jobId, 1, { checklistConfirmed: true })).toMatchObject({ ok: false });
    expect(await approvePreAudit(otherPartner.id, jobId, 1, { checklistConfirmed: true })).toMatchObject({ ok: false });
    expect(await approvePreAudit(manager.id, jobId, 1, { checklistConfirmed: true })).toMatchObject({ ok: true });
    expect(await stage(jobId)).toBe("READY");

    // Returning a version lapses the delegation: the next version needs a fresh hand-over.
    const next = await jobAtPreAudit(await company(), 2025);
    await fillAndSubmit(senior.id, next);
    await savePreAuditReview(manager.id, next, 1, validReview());
    await sendToPartner(manager.id, next, 1);
    await delegatePreAuditApproval(partner.id, next, 1, manager.id);
    expect(await returnToManager(partner.id, next, 1, "Please add more detail")).toMatchObject({ ok: true });
    await sendToPartner(manager.id, next, 2);
    expect(await approvePreAudit(manager.id, next, 2, { checklistConfirmed: true })).toMatchObject({ ok: false });
    expect((await db.preAudit.findUniqueOrThrow({ where: { auditJobId: next } })).delegatedToId).toBeNull();
  });

  it("has exactly one winner when the Partner and the delegate approve at the same time, and the stage moves once", async () => {
    const jobId = await jobAtPreAudit(await company(), 2025);
    await fillAndSubmit(senior.id, jobId);
    await savePreAuditReview(manager.id, jobId, 1, validReview());
    await sendToPartner(manager.id, jobId, 1);
    await delegatePreAuditApproval(partner.id, jobId, 1, manager.id);
    const results = await Promise.all([approvePreAudit(partner.id, jobId, 1, { checklistConfirmed: true }), approvePreAudit(manager.id, jobId, 1, { checklistConfirmed: true })]);
    expect(results.filter((row) => row.ok)).toHaveLength(1);
    expect(await db.auditStageChange.count({ where: { jobId, fromStage: "PRE_AUDIT", toStage: "READY" } })).toBe(1);
    expect(await stage(jobId)).toBe("READY");
  });

  it("lets no generic stage move, direct stage change or old route bypass the approval", async () => {
    const jobId = await jobAtPreAudit(await company(), 2025);
    const move = { fromStage: "PRE_AUDIT", hours: "0", progressNote: "skip", nextAction: "Fieldwork", rescueReason: "stuck job" };
    for (const who of [partner, manager, senior, master, otherManager]) expect(await moveAuditStage(who, jobId, move)).toMatchObject({ ok: false });
    expect(await stage(jobId)).toBe("PRE_AUDIT");
    // An approval request for a stale or invented version number is refused too.
    expect(await approvePreAudit(partner.id, jobId, 1, { checklistConfirmed: true })).toMatchObject({ ok: false });
    expect(await approvePreAudit(partner.id, jobId, 99, { checklistConfirmed: true })).toMatchObject({ ok: false });
  });
});

describe("Pre-Audit: the right people for this job and period (database)", () => {
  it("keeps an older job's Pre-Audit with its own person in charge, not the company's latest team", async () => {
    const clientId = await company();
    const older = await jobAtPreAudit(clientId, 2024);
    // The company's standing team moves on to another Senior (bulk reassignment).
    expect(await bulkAssignClients(partner, { clientIds: [clientId], seniorId: otherSenior.id })).toMatchObject({ ok: true });
    const content = validContent();
    for (const section of ["documents", "sales", "findings", "work", "submit"] as const) {
      expect(await savePreAuditSection(otherSenior.id, older, 1, section, content[section])).toMatchObject({ ok: false });
      expect(await savePreAuditSection(senior.id, older, 1, section, content[section])).toMatchObject({ ok: true });
    }
    expect(await submitPreAudit(otherSenior.id, older, 1)).toMatchObject({ ok: false });
    expect(await submitPreAudit(senior.id, older, 1)).toMatchObject({ ok: true });
    // The company's retained access (company list, timesheet) gives the old person in charge no role on any other job.
    const newer = await jobAtPreAudit(clientId, 2025);
    expect(await savePreAuditSection(senior.id, newer, 1, "documents", { bank: { status: "RECEIVED" } })).toMatchObject({ ok: false });
    expect(await savePreAuditSection(otherSenior.id, newer, 1, "documents", { bank: { status: "RECEIVED" } })).toMatchObject({ ok: true });
  });

  it("follows a deliberate job-level change of team and a deliberate handover, and leaves other periods alone", async () => {
    const clientId = await company();
    const first = await jobAtPreAudit(clientId, 2024);
    const second = await jobAtPreAudit(clientId, 2025);
    // The Manager changes the team from the second job's page: that job takes the new team, the older one keeps its own.
    expect(await assignJobTeam(manager, { jobId: second }, { seniorId: otherSenior.id, assignedStaffIds: [] })).toMatchObject({ ok: true });
    expect(await savePreAuditSection(otherSenior.id, second, 1, "documents", {})).toMatchObject({ ok: true });
    expect(await savePreAuditSection(senior.id, second, 1, "documents", {})).toMatchObject({ ok: false });
    expect(await savePreAuditSection(senior.id, first, 1, "documents", {})).toMatchObject({ ok: true });
    expect(await savePreAuditSection(otherSenior.id, first, 1, "documents", {})).toMatchObject({ ok: false });
    // A deliberate handover of the portfolio moves the older job too.
    const successor = await staff("SENIOR_1", "PRE Successor");
    expect(await bulkAssignClients(partner, { clientIds: [clientId], seniorId: successor.id, moveOlderJobs: true })).toMatchObject({ ok: true });
    expect(await savePreAuditSection(successor.id, first, 1, "documents", {})).toMatchObject({ ok: true });
    expect(await savePreAuditSection(senior.id, first, 1, "documents", {})).toMatchObject({ ok: false });
  });

  it("checks the person at every action: deactivated, locked or past the last day, whatever the session says", async () => {
    const jobId = await jobAtPreAudit(await company(), 2025);
    const off = await staff("SENIOR_1", "PRE Gone");
    const clientId = (await db.auditJob.findUniqueOrThrow({ where: { id: jobId } })).clientId;
    await db.client.update({ where: { id: clientId }, data: { seniorId: off.id } });
    const second = await jobAtPreAudit(clientId, 2026);
    expect(await savePreAuditSection(off.id, second, 1, "documents", {})).toMatchObject({ ok: true });
    await db.staff.update({ where: { id: off.id }, data: { lockedAt: new Date() } });
    expect(await savePreAuditSection(off.id, second, 1, "documents", {})).toMatchObject({ ok: false });
    await db.staff.update({ where: { id: off.id }, data: { lockedAt: null, active: false } });
    expect(await savePreAuditSection(off.id, second, 1, "documents", {})).toMatchObject({ ok: false });
    await db.staff.update({ where: { id: off.id }, data: { active: true, lastDay: new Date("2020-01-01T00:00:00Z") } });
    expect(await savePreAuditSection(off.id, second, 1, "documents", {})).toMatchObject({ ok: false });
    // A role change takes effect at once: a Senior moved to Junior may still edit as an assistant but is no Manager or Partner.
    await db.staff.update({ where: { id: partner.id }, data: { role: "SENIOR_1" } });
    expect(await returnToManager(partner.id, jobId, 1, "Reason")).toMatchObject({ ok: false });
    await db.staff.update({ where: { id: partner.id }, data: { role: "PARTNER" } });
  });

  it("keeps the other jobs' behaviour: a Ready or later job and the rest of the audit still move on after approval", async () => {
    const jobId = await jobAtPreAudit(await company(), 2025);
    expect(await driveToApproval(people(), jobId)).toMatchObject({ ok: true });
    expect(await moveAuditStage(senior, jobId, { fromStage: "READY", hours: "1", progressNote: "Fieldwork starts", nextAction: "Fieldwork" })).toMatchObject({ ok: true });
    expect(await stage(jobId)).toBe("IN_PROGRESS");
    expect(DOC_KEYS).toHaveLength(11);
  });
});
