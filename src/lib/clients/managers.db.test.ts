import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { clientListFilter } from "@/lib/clients/permissions";
import { addJointManager, currentJointManagerIds, endJointManager, isManagerOf, MAX_JOINT_MANAGERS } from "@/lib/clients/managers";
import { bulkAssignClients } from "@/lib/clients/bulk";
import { createAuditJob, moveAuditStage } from "@/lib/jobs/service";
import { sendCompanyBill, setTimeLock } from "@/lib/timesheet/billing";
import { createTaxJob } from "@/lib/tax/service";
import { companiesToOpenFor } from "@/lib/jobs/to-open-service";
import { addTimesheetEntry } from "@/lib/timesheet/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let primary: Person, joint: Person, other: Person, partner: Person, auditAdmin: Person, master: Person, senior: Person, junior: Person;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({ data: { staffId: `JM-${id}`, name, email: `jm-${id}@example.com`, role, passwordHash: "x" } });
  return { id: member.id, role };
}
const company = () =>
  db.client.create({
    data: { name: `JM Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: primary.id, managerId: primary.id, partnerId: partner.id, seniorId: senior.id, services: ["AUDIT", "TAX"] },
  });

beforeAll(async () => {
  primary = await staff("MANAGER", "JM Primary");
  joint = await staff("SENIOR_MANAGER", "JM Joint");
  other = await staff("MANAGER", "JM Other");
  partner = await staff("PARTNER", "JM Partner");
  auditAdmin = await staff("AUDIT_ADMINISTRATIVE", "JM Audit Admin");
  master = await staff("MASTER_ADMIN", "JM Master");
  senior = await staff("SENIOR_1", "JM Senior");
  junior = await staff("JUNIOR_1", "JM Junior");
});

describe("joint Managers (database)", () => {
  it("lets only the people who change a client's leads appoint and end one, with a reason, and keeps the term", async () => {
    const co = await company();
    for (const actor of [primary, joint, other, senior]) expect(await addJointManager(actor, co.id, joint.id, "Busy season")).toMatchObject({ ok: false });
    expect(await addJointManager(partner, co.id, joint.id, "")).toMatchObject({ ok: false, fieldErrors: { reason: expect.any(Array) } });
    expect(await addJointManager(partner, co.id, joint.id, "Shared portfolio")).toMatchObject({ ok: true });
    expect(await currentJointManagerIds(db, co.id)).toEqual([joint.id]);
    expect(await db.notification.count({ where: { recipientId: joint.id, clientId: co.id } })).toBe(1);

    expect(await addJointManager(partner, co.id, joint.id, "Again")).toMatchObject({ ok: false, error: expect.stringContaining("already") });
    expect(await addJointManager(partner, co.id, primary.id, "Is primary")).toMatchObject({ ok: false, error: expect.stringContaining("primary") });
    expect(await addJointManager(partner, co.id, senior.id, "Not a Manager")).toMatchObject({ ok: false, error: expect.stringContaining("Manager") });

    expect(await endJointManager(primary, co.id, joint.id, "x y z")).toMatchObject({ ok: false });
    expect(await endJointManager(auditAdmin, co.id, joint.id, "Handed back")).toMatchObject({ ok: true });
    expect(await currentJointManagerIds(db, co.id)).toEqual([]);
    // The term is kept, with its end date and reason.
    expect(await db.clientJointManager.findFirstOrThrow({ where: { clientId: co.id, staffId: joint.id } })).toMatchObject({ endReason: "Handed back", endedById: auditAdmin.id });
    expect(await db.auditLog.count({ where: { entityId: co.id, action: { in: ["JOINT_MANAGER_ADDED", "JOINT_MANAGER_ENDED"] } } })).toBe(2);
    // Appointed again later: a new term.
    expect(await addJointManager(master, co.id, joint.id, "Back again")).toMatchObject({ ok: true });
  });

  it("caps the number of joint Managers and needs a primary Manager first", async () => {
    const co = await company();
    for (let n = 0; n < MAX_JOINT_MANAGERS; n++) expect(await addJointManager(partner, co.id, (await staff("MANAGER", `JM Extra ${n}`)).id, "Extra")).toMatchObject({ ok: true });
    expect(await addJointManager(partner, co.id, joint.id, "One too many")).toMatchObject({ ok: false, error: expect.stringContaining("up to") });
    const none = await db.client.create({ data: { name: `JM None ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: primary.id, services: ["AUDIT"] } });
    expect(await addJointManager(partner, none.id, joint.id, "No primary")).toMatchObject({ ok: false, error: expect.stringContaining("primary Manager first") });
  });

  it("gives a joint Manager the Manager's rights on the company's work, and nobody else", async () => {
    const co = await company();
    expect(await createAuditJob(joint, co.id, { year: 2026 })).toMatchObject({ ok: false });
    await addJointManager(partner, co.id, joint.id, "Shared");
    expect(await createAuditJob(other, co.id, { year: 2026 })).toMatchObject({ ok: false });
    expect(await createAuditJob(joint, co.id, { year: 2026 })).toMatchObject({ ok: true });
    expect(await createTaxJob(joint, co.id, { form: "CP204", year: 2026 })).toMatchObject({ ok: true });

    // Manager review is done by the primary or the joint Manager, not another Manager.
    const job = await db.auditJob.findFirstOrThrow({ where: { clientId: co.id } });
    await db.auditJob.update({ where: { id: job.id }, data: { stage: "MANAGER_REVIEW" } });
    const move = { fromStage: "MANAGER_REVIEW", reviewNote: "Reviewed", hours: "0", progressNote: "ok", nextAction: "Partner" };
    expect(await moveAuditStage(other, job.id, move)).toMatchObject({ ok: false });
    expect(await moveAuditStage(joint, job.id, move)).toMatchObject({ ok: true });

    // Bills and the time lock.
    expect(await sendCompanyBill(other, co.id, 2026, { audit: "100" })).toMatchObject({ ok: false });
    expect(await sendCompanyBill(joint, co.id, 2026, { audit: "100" })).toMatchObject({ ok: true });
    expect(await setTimeLock(joint, { jobId: job.id }, true)).toMatchObject({ ok: true });
  });

  it("lists the company for the joint Manager, and counts it once in the firm", async () => {
    const co = await company();
    await addJointManager(partner, co.id, joint.id, "Shared");
    const mine = await db.client.findMany({ where: { AND: [clientListFilter(joint) ?? {}] }, select: { id: true } });
    expect(mine.map((row) => row.id)).toContain(co.id);
    expect((await companiesToOpenFor(joint)).map((row) => row.id)).toContain(co.id);
    expect((await companiesToOpenFor(other)).map((row) => row.id)).not.toContain(co.id);
    // One company row, however many Managers.
    expect(await db.client.count({ where: { id: co.id } })).toBe(1);
  });

  it("ends the joint term when that person becomes the primary Manager", async () => {
    const co = await company();
    await addJointManager(partner, co.id, joint.id, "Shared");
    expect(await bulkAssignClients(partner, { clientIds: [co.id], managerId: joint.id, managerChangeReason: "Handover" })).toMatchObject({ ok: true });
    expect(await currentJointManagerIds(db, co.id)).toEqual([]);
    expect((await db.client.findUniqueOrThrow({ where: { id: co.id } })).managerId).toBe(joint.id);
    expect(await db.clientJointManager.findFirstOrThrow({ where: { clientId: co.id, staffId: joint.id } })).toMatchObject({ endReason: "Became the primary Manager" });
  });

  it("lets a joint Manager log time to the company's job only when assigned like any other Manager (covering)", async () => {
    const co = await company();
    const job = await db.auditJob.create({ data: { clientId: co.id, year: 2015, createdById: primary.id } });
    await addJointManager(partner, co.id, joint.id, "Shared");
    expect(await addTimesheetEntry(joint, { date: "2026-12-01", category: "WORK", jobId: job.id, hours: "1", note: "Review" })).toMatchObject({ ok: true });
    expect(await addTimesheetEntry(junior, { date: "2026-12-01", category: "WORK", jobId: job.id, hours: "1", note: "x" })).toMatchObject({ ok: false });
  });

  it("isManagerOf covers the primary, a joint Manager and nobody else", () => {
    expect(isManagerOf("a", { managerId: "a" })).toBe(true);
    expect(isManagerOf("b", { managerId: "a", jointManagerIds: ["b"] })).toBe(true);
    expect(isManagerOf("c", { managerId: "a", jointManagerIds: ["b"] })).toBe(false);
    expect(isManagerOf("b", { managerId: "a" })).toBe(false);
  });
});
