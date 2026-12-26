import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { requestPreAuditUpdate } from "@/lib/preaudit/service";

async function staff(role: Role) {
  const id = randomUUID().slice(0, 8);
  const row = await db.staff.create({ data: { staffId: `U-${id}`, name: `${role} ${id}`, email: `u-${id}@example.com`, role, passwordHash: "x" } });
  return row.id;
}

let partner: string, otherPartner: string, manager: string, junior: string, jobId: string;

beforeAll(async () => {
  [partner, otherPartner, manager, junior] = [await staff("PARTNER"), await staff("PARTNER"), await staff("MANAGER"), await staff("SENIOR_1")];
  const client = await db.client.create({
    data: { name: `Update Co ${randomUUID().slice(0, 8)}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, services: ["AUDIT"], managerId: manager, partnerId: partner, seniorId: junior },
  });
  jobId = (await db.auditJob.create({ data: { clientId: client.id, year: 2025, createdById: manager } })).id;
});

describe("asking for a Pre-Audit update (database)", () => {
  it("reaches the person in charge once a day, only from the client's Partner or Manager", async () => {
    expect(await requestPreAuditUpdate(junior, jobId, { question: "Why?" })).toMatchObject({ ok: false });
    expect(await requestPreAuditUpdate(otherPartner, jobId, { question: "Why?" })).toMatchObject({ ok: false });
    expect(await requestPreAuditUpdate(partner, jobId, { question: " " })).toMatchObject({ ok: false, fieldErrors: { question: expect.any(Array) } });
    expect(await requestPreAuditUpdate(partner, jobId, { question: "Why not started?" })).toMatchObject({ ok: true });
    expect(await requestPreAuditUpdate(manager, jobId, { question: "Again" })).toMatchObject({ ok: false, error: expect.stringContaining("today") });
    const sent = await db.notification.findMany({ where: { jobId } });
    expect(sent.map((row) => row.recipientId)).toEqual([junior]);
    expect(sent[0].message).toContain("asks for an update: Why not started?");
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: jobId } })).stage).toBeNull();
    await db.auditJob.update({ where: { id: jobId }, data: { stage: "READY" } });
    expect(await requestPreAuditUpdate(partner, jobId, { question: "Why?" })).toMatchObject({ ok: false });
  });
});
