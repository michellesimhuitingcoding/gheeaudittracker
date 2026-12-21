import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { loadManagerCard } from "@/lib/clients/manager-card";
import { addJointManager, currentJointManagerIds, endJointManager, endJointTermsOfLeaver, MAX_JOINT_MANAGERS, MAX_MANAGERS } from "@/lib/clients/managers";
import { managedBy } from "@/lib/clients/manager-of";
import { bulkAssignClients } from "@/lib/clients/bulk";
import { createAuditJob, moveAuditStage } from "@/lib/jobs/service";
import { createTaxJob, moveTaxStage } from "@/lib/tax/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
const plusDays = (days: number) => new Date(new Date(`${todayInMyt()}T00:00:00Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);
let primary: Person, joint: Person, joint2: Person, spare: Person, partner: Person, auditAdmin: Person, master: Person, senior: Person, junior: Person;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({ data: { staffId: `JD-${id}`, name, email: `jd-${id}@example.com`, role, passwordHash: "x" } });
  return { id: member.id, role };
}
const company = () =>
  db.client.create({
    data: { name: `JD Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: primary.id, managerId: primary.id, partnerId: partner.id, seniorId: senior.id, services: ["AUDIT", "TAX"] },
  });
const clientsOf = async (person: Person) => (await db.client.findMany({ where: managedBy(person.id), select: { id: true } })).map((row) => row.id);

beforeAll(async () => {
  primary = await staff("MANAGER", "JD Primary");
  joint = await staff("SENIOR_MANAGER", "JD Joint");
  joint2 = await staff("ASSISTANT_MANAGER", "JD Joint Two");
  spare = await staff("MANAGER", "JD Spare");
  partner = await staff("PARTNER", "JD Partner");
  auditAdmin = await staff("AUDIT_ADMINISTRATIVE", "JD Audit Admin");
  master = await staff("MASTER_ADMIN", "JD Master");
  senior = await staff("SENIOR_1", "JD Senior");
  junior = await staff("JUNIOR_1", "JD Junior");
});

describe("joint Manager limits and dates (database)", () => {
  it("allows three Managers in total: one primary and two joint", async () => {
    expect(MAX_MANAGERS).toBe(3);
    expect(MAX_JOINT_MANAGERS).toBe(2);
    const co = await company();
    expect(await addJointManager(partner, co.id, joint.id, "Cover")).toMatchObject({ ok: true });
    expect(await addJointManager(partner, co.id, joint2.id, "Cover")).toMatchObject({ ok: true });
    expect(await addJointManager(partner, co.id, spare.id, "Too many")).toMatchObject({ ok: false, error: expect.stringContaining("3 Managers") });
    // Ending one makes room.
    expect(await endJointManager(partner, co.id, joint2.id, "Finished")).toMatchObject({ ok: true });
    expect(await addJointManager(partner, co.id, spare.id, "Now fits")).toMatchObject({ ok: true });
  });

  it("gives a future appointment no access until its start date, but it counts towards the limit", async () => {
    const co = await company();
    expect(await addJointManager(partner, co.id, joint.id, "From next month", plusDays(10))).toMatchObject({ ok: true, message: expect.stringContaining("No access before then") });
    expect(await currentJointManagerIds(db, co.id)).toEqual([]);
    expect(await clientsOf(joint)).not.toContain(co.id);
    expect(await createAuditJob(joint, co.id, { year: 2026 })).toMatchObject({ ok: false });
    expect(await db.notification.count({ where: { recipientId: joint.id, clientId: co.id } })).toBe(1);
    // It takes a place, so two more cannot be added.
    expect(await addJointManager(partner, co.id, joint2.id, "Second")).toMatchObject({ ok: true });
    expect(await addJointManager(partner, co.id, spare.id, "Third")).toMatchObject({ ok: false });
    // The start day arrives: move the stored date back to simulate it.
    await db.clientJointManager.updateMany({ where: { clientId: co.id, staffId: joint.id }, data: { startsOn: new Date(`${todayInMyt()}T00:00:00Z`) } });
    expect(await clientsOf(joint)).toContain(co.id);
    expect(await createAuditJob(joint, co.id, { year: 2026 })).toMatchObject({ ok: true });
  });

  it("refuses a date in the past or too far ahead, and a bad date", async () => {
    const co = await company();
    expect(await addJointManager(partner, co.id, joint.id, "Back-dated", plusDays(-1))).toMatchObject({ ok: false, fieldErrors: { startsOn: expect.any(Array) } });
    expect(await addJointManager(partner, co.id, joint.id, "Far", plusDays(500))).toMatchObject({ ok: false, fieldErrors: { startsOn: expect.any(Array) } });
    expect(await addJointManager(partner, co.id, joint.id, "Junk", "31/12/2026")).toMatchObject({ ok: false, fieldErrors: { startsOn: expect.any(Array) } });
  });

  it("ends access on the chosen date, keeps the history, and withdraws an appointment that has not started", async () => {
    const co = await company();
    await addJointManager(partner, co.id, joint.id, "Shared");
    expect(await endJointManager(partner, co.id, joint.id, "Leaves next week", plusDays(7))).toMatchObject({ ok: true, message: expect.stringContaining("until") });
    // Still has access until then.
    expect(await currentJointManagerIds(db, co.id)).toEqual([joint.id]);
    expect(await clientsOf(joint)).toContain(co.id);
    // The date arrives: access stops.
    await db.clientJointManager.updateMany({ where: { clientId: co.id, staffId: joint.id }, data: { endsOn: new Date(`${todayInMyt()}T00:00:00Z`) } });
    expect(await currentJointManagerIds(db, co.id)).toEqual([]);
    expect(await clientsOf(joint)).not.toContain(co.id);
    expect(await createAuditJob(joint, co.id, { year: 2026 })).toMatchObject({ ok: false });
    expect(await db.clientJointManager.count({ where: { clientId: co.id, staffId: joint.id } })).toBe(1);

    const later = await company();
    await addJointManager(partner, later.id, joint.id, "Planned", plusDays(5));
    expect(await endJointManager(partner, later.id, joint.id, "Plan cancelled")).toMatchObject({ ok: true });
    expect(await endJointManager(partner, later.id, joint.id, "Again")).toMatchObject({ ok: false });
    expect(await clientsOf(joint)).not.toContain(later.id);
  });

  it("closes the joint term when the person becomes primary, and leaves the Senior and Junior in charge alone", async () => {
    const co = await company();
    await db.clientAssignedStaff.create({ data: { clientId: co.id, staffId: junior.id, allocatedById: partner.id } });
    await addJointManager(partner, co.id, joint.id, "Shared");
    expect(await bulkAssignClients(partner, { clientIds: [co.id], managerId: joint.id, managerChangeReason: "Handover" })).toMatchObject({ ok: true });
    const after = await db.client.findUniqueOrThrow({ where: { id: co.id }, include: { assignedStaff: true } });
    expect(after.managerId).toBe(joint.id);
    expect(after.seniorId).toBe(senior.id);
    expect(after.assignedStaff.map((row) => row.staffId)).toEqual([junior.id]);
    expect(await currentJointManagerIds(db, co.id)).toEqual([]);
    expect(await db.clientJointManager.findFirstOrThrow({ where: { clientId: co.id, staffId: joint.id } })).toMatchObject({ endReason: "Became the primary Manager" });
    // The previous primary has no access any more.
    expect(await clientsOf(primary)).not.toContain(co.id);
  });

  it("ends a leaver's terms at once, including appointments that had not started", async () => {
    const leaver = await staff("MANAGER", "JD Leaver");
    const now = await company();
    const soon = await company();
    await addJointManager(partner, now.id, leaver.id, "Shared");
    await addJointManager(partner, soon.id, leaver.id, "Later", plusDays(20));
    await db.$transaction((tx) => endJointTermsOfLeaver(tx, leaver.id, partner.id));
    expect(await clientsOf(leaver)).toEqual([]);
    expect(await db.clientJointManager.count({ where: { staffId: leaver.id } })).toBe(2);
    // The later appointment never becomes active.
    const term = await db.clientJointManager.findFirstOrThrow({ where: { clientId: soon.id, staffId: leaver.id } });
    expect(term.endsOn).not.toBeNull();
    expect(await db.clientJointManager.count({ where: { staffId: leaver.id, OR: [{ endsOn: null }, { endsOn: { gt: new Date(`${todayInMyt()}T00:00:00Z`) } }] } })).toBe(0);
  });

  it("handles two people filling the last place at the same moment: one wins, nothing is half saved", async () => {
    const co = await company();
    await addJointManager(partner, co.id, joint.id, "First");
    const results = await Promise.all([addJointManager(partner, co.id, joint2.id, "Race A"), addJointManager(auditAdmin, co.id, spare.id, "Race B")]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toHaveLength(1);
    expect(await db.clientJointManager.count({ where: { clientId: co.id, endsOn: null } })).toBe(2);
  });

  it("shows reasons and who made the changes only to those who may change Managers", async () => {
    const co = await company();
    await addJointManager(partner, co.id, joint.id, "Confidential: dispute with the primary");
    await endJointManager(partner, co.id, joint.id, "Confidential: complaint");
    const loaded = await db.client.findUniqueOrThrow({ where: { id: co.id }, select: { id: true, managerId: true, manager: { select: { name: true } } } });
    const asPartner = await loadManagerCard(partner, loaded);
    expect(asPartner.canManage).toBe(true);
    expect(asPartner.terms[0]).toMatchObject({ state: "ended", reason: "Confidential: dispute with the primary", endReason: "Confidential: complaint" });
    for (const viewer of [primary, joint, senior, junior, { id: "x", role: "ADMIN" as Role }]) {
      const card = await loadManagerCard(viewer, loaded);
      expect(card.canManage).toBe(false);
      expect(JSON.stringify(card)).not.toContain("Confidential");
      expect(card.candidates).toEqual([]);
      expect(card.terms[0]).toMatchObject({ name: "JD Joint", state: "ended", reason: null, endReason: null, addedBy: null });
    }
  });

  it("needs a reason to change the primary Manager, and keeps who, when, why and the team at the time", async () => {
    const co = await company();
    await db.clientAssignedStaff.create({ data: { clientId: co.id, staffId: junior.id, allocatedById: partner.id } });
    await addJointManager(partner, co.id, joint.id, "Cover");
    expect(await bulkAssignClients(partner, { clientIds: [co.id], managerId: spare.id })).toMatchObject({ ok: false, error: expect.stringContaining("reason") });
    expect(await bulkAssignClients(partner, { clientIds: [co.id], managerId: spare.id, managerChangeReason: "ab" })).toMatchObject({ ok: false });
    expect((await db.client.findUniqueOrThrow({ where: { id: co.id } })).managerId).toBe(primary.id);
    expect(await bulkAssignClients(partner, { clientIds: [co.id], managerId: spare.id, managerChangeReason: "Primary resigned" })).toMatchObject({ ok: true });

    const row = await db.clientManagerChange.findFirstOrThrow({ where: { clientId: co.id } });
    expect(row).toMatchObject({ fromId: primary.id, toId: spare.id, changedById: partner.id, reason: "Primary resigned" });
    expect(row.effectiveOn.toISOString().slice(0, 10)).toBe(todayInMyt());
    expect(row.team).toMatchObject({ personInCharge: "JD Senior", assignedStaff: ["JD Junior"], jointManagers: ["JD Joint"] });
    expect(JSON.stringify((await db.auditLog.findFirstOrThrow({ where: { entityId: co.id, action: "CLIENT_UPDATED" }, orderBy: { at: "desc" } })).changes)).toContain("Primary resigned");

    const card = await loadManagerCard(partner, { id: co.id, managerId: spare.id, manager: { name: "JD Spare" } });
    expect(card.primaryChanges).toHaveLength(1);
    expect(card.primaryChanges[0]).toMatchObject({ from: "JD Primary", to: "JD Spare", by: "JD Partner", reason: "Primary resigned", recorded: true });
    for (const viewer of [primary, joint, senior, { id: "x", role: "ADMIN" as Role }]) {
      const view = await loadManagerCard(viewer, { id: co.id, managerId: spare.id, manager: { name: "JD Spare" } });
      expect(JSON.stringify(view)).not.toContain("Primary resigned");
      expect(view.primaryChanges[0]).toMatchObject({ from: "JD Primary", to: "JD Spare", reason: null, by: null, team: null });
    }
  });

  it("shows older changes without inventing a reason", async () => {
    const co = await company();
    await db.auditLog.create({ data: { action: "CLIENT_UPDATED", actorId: partner.id, entityType: "Client", entityId: co.id, changes: { manager: { from: "Old Manager", to: "JD Primary" } } } });
    const card = await loadManagerCard(partner, { id: co.id, managerId: primary.id, manager: { name: "JD Primary" } });
    expect(card.primaryChanges[0]).toMatchObject({ from: "Old Manager", to: "JD Primary", reason: null, recorded: false });
  });
});

describe("Master Admin stage-move rescue needs a reason (database)", () => {
  it("refuses an audit move without a reason, then records it in the job and the audit log", async () => {
    const co = await company();
    const job = await db.auditJob.create({ data: { clientId: co.id, year: 2026, stage: "IN_PROGRESS", createdById: primary.id } });
    expect(await moveAuditStage(master, job.id, { fromStage: "IN_PROGRESS" })).toMatchObject({ ok: false, fieldErrors: { rescueReason: expect.any(Array) } });
    expect(await moveAuditStage(master, job.id, { fromStage: "IN_PROGRESS", rescueReason: "ab" })).toMatchObject({ ok: false });
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: job.id } })).stage).toBe("IN_PROGRESS");
    expect(await moveAuditStage(master, job.id, { fromStage: "IN_PROGRESS", rescueReason: "Senior is on long leave" })).toMatchObject({ ok: true });
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: job.id, action: "AUDIT_STAGE_CHANGED" } });
    expect(JSON.stringify(log.changes)).toContain("Senior is on long leave");
    expect((await db.auditStageChange.findFirstOrThrow({ where: { jobId: job.id } })).progressNote).toContain("Senior is on long leave");
  });

  it("does not ask the team's own people for a reason", async () => {
    const co = await company();
    const job = await db.auditJob.create({ data: { clientId: co.id, year: 2026, stage: "IN_PROGRESS", createdById: primary.id } });
    expect(await moveAuditStage(senior, job.id, { fromStage: "IN_PROGRESS" })).toMatchObject({ ok: true });
  });

  it("asks for a reason on a tax move too", async () => {
    const co = await company();
    const made = await createTaxJob(primary, co.id, { form: "CP204", year: 2026 });
    expect(made).toMatchObject({ ok: true });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: co.id } });
    expect(await moveTaxStage(master, job.id, { fromStage: job.stage })).toMatchObject({ ok: false, fieldErrors: { rescueReason: expect.any(Array) } });
    expect(await moveTaxStage(master, job.id, { fromStage: job.stage, rescueReason: "Staff locked out" })).toMatchObject({ ok: true });
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: job.id, action: "TAX_STAGE_CHANGED" } });
    expect(JSON.stringify(log.changes)).toContain("Staff locked out");
  });
});
