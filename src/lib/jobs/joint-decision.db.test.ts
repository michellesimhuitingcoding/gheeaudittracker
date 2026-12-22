import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { addJointManager } from "@/lib/clients/managers";
import { declineJointOpening, isJointOnly, recordJointAccepted } from "@/lib/jobs/joint-decision";
import { openJobs } from "@/lib/jobs/open";
import { openGroup } from "@/lib/jobs/group-open";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let primary: Person, joint: Person, partner: Person, senior: Person, junior: Person, otherPartner: Person;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({ data: { staffId: `JD-${id}`, name, email: `jd-${id}@example.com`, role, passwordHash: "x" } });
  return { id: member.id, role };
}
const company = (partnerId: string | null = partner.id) =>
  db.client.create({
    data: { name: `JD Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: primary.id, managerId: primary.id, partnerId, seniorId: senior.id, services: ["AUDIT", "TAX"] },
  });

beforeAll(async () => {
  primary = await staff("MANAGER", "JD Primary");
  joint = await staff("SENIOR_MANAGER", "JD Joint");
  partner = await staff("PARTNER", "JD Partner");
  otherPartner = await staff("PARTNER", "JD Other Partner");
  senior = await staff("SENIOR_1", "JD Senior");
  junior = await staff("JUNIOR_1", "JD Junior");
});

describe("joint Manager accepts or declines the year (database)", () => {
  it("knows who is a joint Manager only, from the database", async () => {
    const co = await company();
    await addJointManager(partner, co.id, joint.id, "Cover during leave");
    expect(await isJointOnly(joint, co.id)).toBe(true);
    expect(await isJointOnly(primary, co.id)).toBe(false);
    expect(await isJointOnly(senior, co.id)).toBe(false);
    expect(await isJointOnly({ id: joint.id, role: "JUNIOR_1" }, co.id)).toBe(false);
  });

  it("declines with a reason: tells the Partner and the Manager, writes the audit entry, and changes nothing else", async () => {
    const co = await company();
    await addJointManager(partner, co.id, joint.id, "Cover during leave");
    await db.clientAssignedStaff.create({ data: { clientId: co.id, staffId: junior.id } }).catch(() => undefined);
    const before = {
      jobs: await db.auditJob.count({ where: { clientId: co.id } }),
      tax: await db.taxJob.count({ where: { clientId: co.id } }),
      periods: await db.financialPeriod.count({ where: { clientId: co.id } }),
      joints: await db.clientJointManager.count({ where: { clientId: co.id } }),
      team: await db.client.findUniqueOrThrow({ where: { id: co.id }, select: { managerId: true, seniorId: true, partnerId: true, assignedStaff: { select: { staffId: true } } } }),
      plans: await db.jobPlan.count({ where: { clientId: co.id } }),
    };
    expect(await declineJointOpening(joint, co.id, { year: 2025, yearEnd: "2025-12-31", reason: "short" })).toMatchObject({ ok: false, fieldErrors: { reason: expect.any(Array) } });
    expect(await declineJointOpening(joint, co.id, { year: 2025, reason: "  " })).toMatchObject({ ok: false });
    expect(await declineJointOpening(primary, co.id, { year: 2025, reason: "I am the primary Manager here" })).toMatchObject({ ok: false });
    expect(await db.notification.count({ where: { clientId: co.id, kind: "JOINT_MANAGER_DECLINED" } })).toBe(0);

    const result = await declineJointOpening(joint, co.id, { year: 2025, yearEnd: "2025-12-31", reason: "Two audits already open in January" });
    expect(result).toMatchObject({ ok: true });
    const notes = await db.notification.findMany({ where: { clientId: co.id, kind: "JOINT_MANAGER_DECLINED" } });
    expect(notes.map((row) => row.recipientId).sort()).toEqual([partner.id, primary.id].sort());
    expect(notes[0].message).toContain("FY 2025 (year end 31/12/2025)");
    expect(notes[0].message).toContain("Two audits already open in January");
    expect(await db.notification.count({ where: { recipientId: otherPartner.id, clientId: co.id } })).toBe(0);
    const log = await db.auditLog.findFirst({ where: { action: "JOINT_MANAGER_DECLINED", entityId: co.id } });
    expect(log).toMatchObject({ actorId: joint.id, changes: { year: 2025, yearEnd: "2025-12-31", reason: "Two audits already open in January" } });

    const after = {
      jobs: await db.auditJob.count({ where: { clientId: co.id } }),
      tax: await db.taxJob.count({ where: { clientId: co.id } }),
      periods: await db.financialPeriod.count({ where: { clientId: co.id } }),
      joints: await db.clientJointManager.count({ where: { clientId: co.id } }),
      team: await db.client.findUniqueOrThrow({ where: { id: co.id }, select: { managerId: true, seniorId: true, partnerId: true, assignedStaff: { select: { staffId: true } } } }),
      plans: await db.jobPlan.count({ where: { clientId: co.id } }),
    };
    expect(after).toEqual(before);
    expect(await isJointOnly(joint, co.id)).toBe(true);
  });

  it("with no Partner on the company, tells every active Partner", async () => {
    const co = await company(null);
    await addJointManager(partner, co.id, joint.id, "Cover during leave");
    await declineJointOpening(joint, co.id, { year: 2025, reason: "Cannot take this one this year" });
    const to = (await db.notification.findMany({ where: { clientId: co.id, kind: "JOINT_MANAGER_DECLINED" } })).map((row) => row.recipientId);
    expect(to).toEqual(expect.arrayContaining([partner.id, otherPartner.id, primary.id]));
  });

  it("accepting opens the year once and records who accepted; the second Manager acting at the same moment gets no duplicate job", async () => {
    const co = await company();
    await addJointManager(partner, co.id, joint.id, "Cover during leave");
    const input = { year: 2025, audit: true, forms: [] as string[] };
    const [a, b] = await Promise.all([openJobs(joint, co.id, input), openJobs(primary, co.id, input)]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect(await db.auditJob.count({ where: { clientId: co.id, year: 2025 } })).toBe(1);
    await recordJointAccepted(joint, co.id, { year: 2025, yearEnd: "2025-12-31", opened: "Audit job created." });
    expect(await db.auditLog.count({ where: { action: "JOINT_MANAGER_ACCEPTED", entityId: co.id, actorId: joint.id } })).toBe(1);
    // The team the company already had is untouched by the joint Manager accepting.
    expect(await db.client.findUniqueOrThrow({ where: { id: co.id }, select: { managerId: true, seniorId: true } })).toEqual({ managerId: primary.id, seniorId: senior.id });
  });

  it("a group opening skips a company where the person is only a joint Manager, and still opens the primary Manager's own", async () => {
    const mine = await company();
    const shared = await company();
    await addJointManager(partner, shared.id, joint.id, "Cover during leave");
    await db.client.update({ where: { id: mine.id }, data: { managerId: joint.id } });
    const result = await openGroup(joint, {
      items: [
        { clientId: mine.id, year: 2025, form: null, seniorId: "" },
        { clientId: shared.id, year: 2025, form: null, seniorId: "" },
      ],
      assignedStaffIds: [],
      counts: [],
    });
    expect(result).toMatchObject({ ok: true });
    expect(await db.auditJob.count({ where: { clientId: mine.id } })).toBe(1);
    expect(await db.auditJob.count({ where: { clientId: shared.id } })).toBe(0);
  });
});
