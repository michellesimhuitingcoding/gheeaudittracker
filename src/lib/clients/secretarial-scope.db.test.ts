import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { clientListFilter } from "@/lib/clients/permissions";
import { completeSecretarialStep } from "@/lib/jobs/secretarial";

const tag = () => randomUUID().slice(0, 8);

async function staff(role: "MANAGER" | "SECRETARIAL") {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `SC-${id}`, name: `SC ${id}`, email: `sc-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}

const company = (managerId: string, extra: Record<string, unknown> = {}) =>
  db.client.create({
    data: { name: `Scope Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: managerId, managerId, services: ["AUDIT"], ...extra },
  });

describe("what Secretarial can reach (database)", () => {
  it("lists only companies with a job from final review onwards, or a live closure case", async () => {
    const manager = await staff("MANAGER");
    const secretary = await staff("SECRETARIAL");
    const early = await company(manager.id);
    await db.auditJob.create({ data: { clientId: early.id, year: 2026, stage: "IN_PROGRESS", createdById: manager.id } });
    const ready = await company(manager.id);
    await db.auditJob.create({ data: { clientId: ready.id, year: 2026, stage: "FINAL_REVIEW", createdById: manager.id } });
    const closing = await company(manager.id);
    await db.closureCase.create({ data:  { clientId: closing.id, type: "STRIKE_OFF", applicationDate: new Date("2026-12-01T00:00:00Z"), initiatedById: manager.id, updatedById: manager.id } });
    const withdrawn = await company(manager.id);
    await db.closureCase.create({ data:  { clientId: withdrawn.id, type: "STRIKE_OFF", applicationDate: new Date("2026-12-01T00:00:00Z"), withdrawnAt: new Date(), initiatedById: manager.id, updatedById: manager.id } });

    const filter = clientListFilter(secretary);
    const found = await db.client.findMany({ where: { AND: [{ id: { in: [early.id, ready.id, closing.id, withdrawn.id] } }, filter ?? { id: "none" }] }, select: { id: true } });
    expect(found.map((row) => row.id).sort()).toEqual([ready.id, closing.id].sort());
  });

  it("refuses to record MBRS on a job that has not reached final review", async () => {
    const manager = await staff("MANAGER");
    const secretary = await staff("SECRETARIAL");
    const client = await company(manager.id);
    const job = await db.auditJob.create({ data: { clientId: client.id, year: 2026, stage: "IN_PROGRESS", createdById: manager.id } });
    expect(await completeSecretarialStep(secretary, job.id, "MBRS", "2026-12-01")).toMatchObject({ ok: false });
  });
});
