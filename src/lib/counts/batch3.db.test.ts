import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { recordCount, setJobCounts } from "@/lib/counts/service";
import { db } from "@/lib/db";
import { extensionRequestsFor } from "@/lib/home/extensions";
import { dayPlanFor } from "@/lib/home/plan-service";
import { decideExtension, requestExtension } from "@/lib/jobs/extension";
import { removeSsmExtension, saveSsmExtension } from "@/lib/ssm/service";

type Person = { id: string; role: Role };
let manager: Person, partner: Person, junior: Person, outsider: Person;
let clientId: string, jobId: string;

async function staff(role: Role): Promise<Person> {
  const id = randomUUID().slice(0, 8);
  const row = await db.staff.create({ data: { staffId: `B3-${id}`, name: `B3 ${id}`, email: `b3-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}

beforeAll(async () => {
  manager = await staff("MANAGER");
  partner = await staff("PARTNER");
  junior = await staff("JUNIOR_1");
  outsider = await staff("JUNIOR_1");
  const client = await db.client.create({
    data: {
      name: `Count Co ${randomUUID().slice(0, 8)}`,
      entityType: "SDN_BHD",
      fyeDay: 31,
      fyeMonth: 12,
      services: ["AUDIT"],
      ownerId: manager.id,
      managerId: manager.id,
      partnerId: partner.id,
      seniorId: junior.id,
    },
  });
  clientId = client.id;
  jobId = (await db.auditJob.create({ data: { clientId, year: 2025, stage: "PRE_AUDIT", createdById: manager.id, preAuditDeadline: new Date("2026-12-20T00:00:00Z") } })).id;
});

describe("counts (database)", () => {
  it("records only the counts the job needs, by the team", async () => {
    expect(await recordCount(junior, jobId, "STOCK", "2026-01-05")).toMatchObject({ ok: false });
    expect(await setJobCounts(outsider, jobId, ["STOCK"])).toMatchObject({ ok: false });
    expect(await setJobCounts(partner, jobId, ["STOCK"])).toMatchObject({ ok: false });
    expect(await setJobCounts(manager, jobId, ["STOCK"])).toMatchObject({ ok: true });
    expect(await setJobCounts(manager, jobId, ["STOCK"])).toEqual({ ok: true, message: "Nothing changed." });
    expect(await recordCount(outsider, jobId, "STOCK", "2026-01-05")).toMatchObject({ ok: false });
    expect(await recordCount(junior, jobId, "CASH", "2026-01-05")).toMatchObject({ ok: false });
    expect(await recordCount(junior, jobId, "STOCK", "2099-01-05")).toMatchObject({ ok: false });
    expect(await recordCount(junior, jobId, "STOCK", "2026-01-05")).toMatchObject({ ok: true });
    expect(await recordCount(junior, jobId, "STOCK", "2026-01-06")).toMatchObject({ ok: true });
    expect(await db.auditCount.count({ where: { jobId } })).toBe(1);
  });

  it("lets the person in charge add the PPE tick later, and logs it", async () => {
    const started = new Date();
    expect(await setJobCounts(junior, jobId, ["STOCK", "PPE"])).toMatchObject({ ok: true });
    const job = await db.auditJob.findUniqueOrThrow({ where: { id: jobId } });
    expect([job.needsStockCount, job.needsCashCount, job.needsPpeSighting]).toEqual([true, false, true]);
    const entry = await db.auditLog.findFirstOrThrow({ where: { action: "AUDIT_JOB_COUNTS_CHANGED", entityId: jobId, at: { gte: started } } });
    expect(entry.actorId).toBe(junior.id);
  });
});

describe("pre-audit extension (database)", () => {
  const input = { preAuditDeadline: "2027-01-15", reason: "Accounts came late" };

  it("is asked for by the team and decided by the Partner", async () => {
    expect(await requestExtension(outsider, jobId, input)).toMatchObject({ ok: false });
    expect(await requestExtension(junior, jobId, { ...input, preAuditDeadline: "2026-12-01" })).toMatchObject({ ok: false });
    expect(await requestExtension(junior, jobId, input)).toMatchObject({ ok: true });
    expect(await requestExtension(manager, jobId, input)).toMatchObject({ ok: false });
    expect(await db.notification.count({ where: { jobId, kind: "EXTENSION_REQUESTED", recipientId: partner.id, closedAt: null } })).toBe(1);

    // Listed under its own heading for the client's Partner only, and not repeated as ordinary waiting work.
    expect(await extensionRequestsFor(partner)).toMatchObject([{ jobId, times: 1, alsoApproval: false }]);
    expect(await extensionRequestsFor(manager)).toEqual([]);
    const plan = await dayPlanFor(partner);
    expect(plan.extensions.map((item) => item.jobId)).toEqual([jobId]);
    expect(plan.waiting.map((item) => item.key)).not.toContain(`a-${jobId}`);

    const { id } = await db.preAuditExtension.findFirstOrThrow({ where: { jobId } });
    expect(await decideExtension(manager, id, true)).toMatchObject({ ok: false });
    expect(await decideExtension(partner, id, false, " ")).toMatchObject({ ok: false });
    expect(await decideExtension(partner, id, true)).toMatchObject({ ok: true });
    expect(await decideExtension(partner, id, true)).toMatchObject({ ok: false });
    const job = await db.auditJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.preAuditDeadline?.toISOString().slice(0, 10)).toBe("2027-01-15");
    expect(await db.notification.count({ where: { jobId, kind: "EXTENSION_REQUESTED", closedAt: null } })).toBe(0);
    expect(await db.notification.count({ where: { jobId, kind: "EXTENSION_DECIDED" } })).toBe(2);
  });
});

describe("SSM extension (database)", () => {
  const input = { filing: "FINANCIAL_STATEMENTS:2025-12-31", newDue: "2026-09-30", reason: "SSM letter" };

  it("is recorded with a later date, replaced, and removed", async () => {
    expect(await saveSsmExtension(junior, clientId, input)).toMatchObject({ ok: false });
    expect(await saveSsmExtension(manager, clientId, { ...input, newDue: "2026-07-30" })).toMatchObject({ ok: false });
    expect(await saveSsmExtension(manager, clientId, input)).toMatchObject({ ok: true });
    expect(await saveSsmExtension(manager, clientId, { ...input, newDue: "2026-10-31" })).toMatchObject({ ok: true });
    const rows = await db.ssmExtension.findMany({ where: { clientId } });
    expect(rows).toHaveLength(1);
    expect(await removeSsmExtension(manager, rows[0].id)).toMatchObject({ ok: true });
    expect(await db.ssmExtension.count({ where: { clientId } })).toBe(0);
  });
});
