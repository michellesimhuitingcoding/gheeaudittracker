import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { approvePreAudit, delegatePreAuditApproval, readPreAudit, savePreAuditReview, sendToPartner } from "@/lib/preaudit/service";
import { driveToApproval, fillAndSubmit, validReview } from "@/lib/preaudit/fixtures";
import { createAuditJob, moveAuditStage } from "@/lib/jobs/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let admin: Person, auditAdmin: Person, manager: Person, otherManager: Person, partner: Person, senior: Person, outsider: Person;
let clientId: string;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({
    data: { staffId: `J-${id}`, name, email: `j-${id}@example.com`, role, passwordHash: "x" },
  });
  return { id: member.id, role };
}

const gate = (fromStage: string, extra: Record<string, unknown> = {}) => ({
  fromStage,
  progressNote: "Done",
  hours: "2",
  nextAction: "Next",
  ...extra,
});

beforeAll(async () => {
  admin = await staff("ADMIN", "Job Admin");
  auditAdmin = await staff("AUDIT_ADMIN_ASSISTANT", "Job Audit Admin");
  manager = await staff("MANAGER", "Job Manager");
  otherManager = await staff("MANAGER", "Other Job Manager");
  partner = await staff("PARTNER", "Job Partner");
  senior = await staff("SENIOR_1", "Job Senior");
  outsider = await staff("SENIOR_1", "Unassigned Senior");
  const client = await db.client.create({
    data: {
      name: `Audit Co ${tag()}`,
      entityType: "SDN_BHD",
      fyeDay: 31,
      fyeMonth: 12,
      ownerId: manager.id,
      managerId: manager.id,
      partnerId: partner.id,
      seniorId: senior.id,
      services: ["AUDIT"],
    },
  });
  clientId = client.id;
});

describe("audit jobs (database)", () => {
  it("creates one job per client per year, only for audit clients", async () => {
    expect(await createAuditJob(otherManager, clientId, { year: 2024 })).toMatchObject({ ok: false });
    expect(await createAuditJob(admin, clientId, { year: 2024 })).toMatchObject({ ok: false });
    expect(await createAuditJob(manager, clientId, { year: 2024 })).toMatchObject({ ok: true });
    expect(await createAuditJob(manager, clientId, { year: 2024 })).toMatchObject({
      ok: false,
      fieldErrors: { year: ["An audit for 2024 already exists for this client."] },
    });

    const taxOnly = await db.client.create({
      data: { name: `Tax Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, services: ["TAX"] },
    });
    expect(await createAuditJob(manager, taxOnly.id, { year: 2024 })).toMatchObject({
      ok: false,
      error: "Audit jobs are only for Sdn Bhd clients with the Audit service.",
    });
  });

  it("moves through the stages with the right people, logging each change", async () => {
    await createAuditJob(manager, clientId, { year: 2025 });
    const job = await db.auditJob.findFirstOrThrow({ where: { clientId, year: 2025 } });

    expect(await moveAuditStage(auditAdmin, job.id, gate(""))).toMatchObject({ ok: true });
    expect(await moveAuditStage(outsider, job.id, gate("DOCUMENTS_RECEIVED"))).toMatchObject({ ok: false });
    expect(await moveAuditStage(senior, job.id, gate("DOCUMENTS_RECEIVED"))).toMatchObject({ ok: true });
    // Nobody can move a job out of Pre-audit with the stage form, not even the Partner: only the Pre-Audit approval does.
    for (const who of [senior, manager, otherManager, partner]) expect(await moveAuditStage(who, job.id, gate("PRE_AUDIT"))).toMatchObject({ ok: false });
    expect(await driveToApproval({ picId: senior.id, managerId: manager.id, partnerId: partner.id }, job.id)).toMatchObject({ ok: true });

    // When the Partner would rather not look at one job, they hand that reviewed version to a named Manager, who approves it.
    await createAuditJob(manager, clientId, { year: 2023 });
    const second = await db.auditJob.findFirstOrThrow({ where: { clientId, year: 2023 } });
    await db.auditJob.update({ where: { id: second.id }, data: { stage: "PRE_AUDIT" } });
    await readPreAudit(senior.id, second.id);
    expect(await fillAndSubmit(senior.id, second.id)).toMatchObject({ ok: true });
    // Delegation before the Manager has reviewed and sent it is refused: delegation is not approval and not a shortcut.
    expect(await delegatePreAuditApproval(partner.id, second.id, 1, manager.id)).toMatchObject({ ok: false });
    expect(await savePreAuditReview(manager.id, second.id, 1, validReview())).toMatchObject({ ok: true });
    expect(await sendToPartner(manager.id, second.id, 1)).toMatchObject({ ok: true });
    expect(await delegatePreAuditApproval(manager.id, second.id, 1, manager.id)).toMatchObject({ ok: false });
    expect(await delegatePreAuditApproval(senior.id, second.id, 1, manager.id)).toMatchObject({ ok: false });
    expect(await moveAuditStage(manager, second.id, gate("PRE_AUDIT"))).toMatchObject({ ok: false });
    expect(await approvePreAudit(manager.id, second.id, 1, { checklistConfirmed: true })).toMatchObject({ ok: false });
    expect(await delegatePreAuditApproval(partner.id, second.id, 1, manager.id)).toMatchObject({ ok: true });
    expect(await db.notification.count({ where: { jobId: second.id, recipientId: manager.id, message: { contains: "asked you to approve" } } })).toBe(1);
    expect(await approvePreAudit(otherManager.id, second.id, 1, { checklistConfirmed: true })).toMatchObject({ ok: false });
    expect(await approvePreAudit(manager.id, second.id, 1, { checklistConfirmed: true })).toMatchObject({ ok: true });
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: second.id } })).stage).toBe("READY");
    expect(
      await db.notification.count({ where: { jobId: second.id, recipientId: partner.id, kind: "STAGE_CHANGED", message: { contains: "approved by the Manager" } } }),
    ).toBe(1);
    for (const from of ["READY", "IN_PROGRESS"]) {
      expect(await moveAuditStage(senior, job.id, gate(from))).toMatchObject({ ok: true });
    }
    expect(await moveAuditStage(senior, job.id, gate("MANAGER_REVIEW", { reviewNote: "x" }))).toMatchObject({
      ok: false,
    });
    expect(await moveAuditStage(manager, job.id, gate("MANAGER_REVIEW"))).toMatchObject({
      ok: false,
      fieldErrors: { reviewNote: ["Write a review note, or tick No review points."] },
    });
    expect(await moveAuditStage(manager, job.id, gate("MANAGER_REVIEW", { reviewNote: "Looks fine" }))).toMatchObject({
      ok: true,
    });

    // The Partner has nothing to raise: the tick clears the review and is recorded as the note, under their name.
    expect(await moveAuditStage(partner, job.id, gate("PARTNER_REVIEW", { noReviewPoints: "on" }))).toMatchObject({ ok: true });
    expect(await db.auditStageChange.findFirstOrThrow({ where: { jobId: job.id, toStage: "CLEAR_REVIEW" } })).toMatchObject({ byId: partner.id, reviewNote: "No review points" });
    await db.auditStageChange.deleteMany({ where: { jobId: job.id, toStage: "CLEAR_REVIEW" } });
    await db.auditJob.update({ where: { id: job.id }, data: { stage: "PARTNER_REVIEW" } });

    const updated = await db.auditJob.findUniqueOrThrow({ where: { id: job.id }, include: { stageChanges: true } });
    expect(updated.stage).toBe("PARTNER_REVIEW");
    expect(updated.stageChanges).toHaveLength(6);
    // The approval is written by the Pre-Audit with no hours; every other move carries the 2 hours logged with it.
    expect(updated.stageChanges.filter((change) => change.fromStage !== "PRE_AUDIT").every((change) => change.hours.toString() === "2")).toBe(true);

    const entry = await db.auditLog.findFirstOrThrow({
      where: { entityType: "AuditJob", entityId: job.id, actorId: manager.id },
      orderBy: [{ at: "desc" }, { id: "desc" }],
    });
    expect(entry).toMatchObject({
      action: "AUDIT_STAGE_CHANGED",
      actorId: manager.id,
      changes: { stage: { from: "5. Manager review", to: "6. Partner review" }, reviewNote: "Looks fine" },
    });
  });

  it("rejects a move based on a stale stage", async () => {
    await createAuditJob(manager, clientId, { year: 2026 });
    const job = await db.auditJob.findFirstOrThrow({ where: { clientId, year: 2026 } });
    expect(await moveAuditStage(senior, job.id, gate(""))).toMatchObject({ ok: true });
    expect(await moveAuditStage(senior, job.id, gate(""))).toEqual({
      ok: false,
      error: "Someone else has moved this job. Refresh to see the latest stage.",
    });
  });
});

describe("pre-audit deadline (database)", () => {
  it("lets the client's Manager or Partner set it, and logs the change", async () => {
    const { confirmPreAuditDeadline } = await import("@/lib/jobs/deadline");
    await createAuditJob(manager, clientId, { year: 2027 });
    const job = await db.auditJob.findFirstOrThrow({ where: { clientId, year: 2027 } });

    expect(await confirmPreAuditDeadline(senior, job.id, { preAuditDeadline: "2027-03-31" })).toMatchObject({
      ok: false,
    });
    expect(await confirmPreAuditDeadline(manager, job.id, { preAuditDeadline: "2027-03-15" })).toMatchObject({
      ok: true,
    });
    expect(await confirmPreAuditDeadline(partner, job.id, { preAuditDeadline: "2027-03-31" })).toMatchObject({
      ok: true,
    });
    expect(await confirmPreAuditDeadline(partner, job.id, { preAuditDeadline: "2027-04-15" })).toMatchObject({
      ok: true,
    });

    const updated = await db.auditJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(updated.preAuditDeadline?.toISOString().slice(0, 10)).toBe("2027-04-15");
    expect(updated.preAuditDeadlineConfirmedById).toBe(partner.id);

    const entry = await db.auditLog.findFirstOrThrow({
      where: { entityType: "AuditJob", entityId: job.id, action: "PRE_AUDIT_DEADLINE_CONFIRMED" },
      orderBy: [{ at: "desc" }, { id: "desc" }],
    });
    expect(entry.changes).toEqual({ preAuditDeadline: { from: "2027-03-31", to: "2027-04-15" } });
  });
});

describe("quick stage moves (database)", () => {
  it("moves with no note, hours or next action and writes plain defaults", async () => {
    const senior = await db.staff.create({
      data: { staffId: `QM-${randomUUID().slice(0, 8)}`, name: "Quick Mover", email: `qm-${randomUUID().slice(0, 8)}@example.com`, role: "SENIOR_1", passwordHash: "x" },
    });
    const manager = await db.staff.create({
      data: { staffId: `QN-${randomUUID().slice(0, 8)}`, name: "Quick Boss", email: `qn-${randomUUID().slice(0, 8)}@example.com`, role: "MANAGER", passwordHash: "x" },
    });
    const client = await db.client.create({
      data: { name: `Quick Move Co ${randomUUID().slice(0, 8)}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, seniorId: senior.id, services: ["AUDIT"] },
    });
    const job = await db.auditJob.create({ data: { clientId: client.id, year: 2026, stage: "IN_PROGRESS", createdById: manager.id } });
    expect(await moveAuditStage({ id: senior.id, role: senior.role }, job.id, { fromStage: "IN_PROGRESS" })).toMatchObject({ ok: true });
    const change = await db.auditStageChange.findFirstOrThrow({ where: { jobId: job.id } });
    expect(change).toMatchObject({ progressNote: "Moved to 5. Manager review.", nextAction: "Continue at 5. Manager review" });
    expect(Number(change.hours)).toBe(0);
  });
});
