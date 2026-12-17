import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { answerQuery, closeQuery, raiseQuery } from "@/lib/jobs/queries";

const tag = () => randomUUID().slice(0, 8);

async function staff(role: Role, name: string) {
  const id = tag();
  return db.staff.create({ data: { staffId: id, name, email: `${id}@ghee.test`, role, passwordHash: "x" } });
}

describe("Partner queries (database)", () => {
  it("lets the Partner raise and close, and the team answer, with notices", async () => {
    const manager = await staff("MANAGER", "Query Manager");
    const partner = await staff("PARTNER", "Query Partner");
    const otherPartner = await staff("PARTNER", "Query Other");
    const senior = await staff("SENIOR_1", "Query Senior");
    const client = await db.client.create({
      data: { name: `Query Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id, services: ["AUDIT"] },
    });
    const job = await db.auditJob.create({ data: { clientId: client.id, year: 2026, stage: "MANAGER_REVIEW", createdById: manager.id } });
    const open = (recipientId: string, kind: "PARTNER_QUERY" | "QUERY_ANSWERED") =>
      db.notification.count({ where: { jobId: job.id, recipientId, kind, closedAt: null } });

    expect(await raiseQuery(partner, job.id, { question: "Why?" })).toMatchObject({ ok: false });
    await db.auditJob.update({ where: { id: job.id }, data: { stage: "PARTNER_REVIEW" } });
    for (const person of [otherPartner, manager, senior]) {
      expect(await raiseQuery(person, job.id, { question: "Why?" })).toMatchObject({ ok: false });
    }
    expect(await raiseQuery(partner, job.id, { question: " " })).toMatchObject({ ok: false, fieldErrors: { question: expect.any(Array) } });
    expect(await raiseQuery(partner, job.id, { question: "Why did stock rise?" })).toMatchObject({ ok: true });
    expect([await open(senior.id, "PARTNER_QUERY"), await open(manager.id, "PARTNER_QUERY")]).toEqual([1, 1]);
    const { id } = await db.auditQuery.findFirstOrThrow({ where: { jobId: job.id } });

    expect(await answerQuery(partner, id, { answer: "x" })).toMatchObject({ ok: false });
    expect(await answerQuery(otherPartner, id, { answer: "x" })).toMatchObject({ ok: false });
    expect(await answerQuery(senior, id, { answer: "Year-end delivery." })).toMatchObject({ ok: true });
    expect([await open(senior.id, "PARTNER_QUERY"), await open(partner.id, "QUERY_ANSWERED")]).toEqual([0, 1]);

    expect(await closeQuery(manager, id)).toMatchObject({ ok: false });
    expect(await closeQuery(partner, id)).toMatchObject({ ok: true });
    expect(await open(partner.id, "QUERY_ANSWERED")).toBe(0);
    expect(await answerQuery(senior, id, { answer: "Again" })).toMatchObject({ ok: false, error: "This query is closed." });
    expect(await closeQuery(partner, id)).toMatchObject({ ok: false });
  });
});
