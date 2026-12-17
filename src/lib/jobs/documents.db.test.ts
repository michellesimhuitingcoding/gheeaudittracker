import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { addAuditDocument, removeAuditDocument } from "@/lib/jobs/documents";

const tag = () => randomUUID().slice(0, 8);

async function staff(role: Role, name: string) {
  const id = tag();
  return db.staff.create({ data: { staffId: id, name, email: `${id}@ghee.test`, role, passwordHash: "x" } });
}

describe("documents received (database)", () => {
  it("lets Admin and Audit Admin add and remove lines, and keeps removed ones", async () => {
    const manager = await staff("MANAGER", "Doc Manager");
    const admin = await staff("ADMIN", "Doc Admin");
    const auditAdmin = await staff("AUDIT_ADMIN_ASSISTANT", "Doc Audit Admin");
    const senior = await staff("SENIOR_1", "Doc Senior");
    const client = await db.client.create({
      data: { name: `Doc Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, seniorId: senior.id, services: ["AUDIT"] },
    });
    const job = await db.auditJob.create({ data: { clientId: client.id, year: 2026, createdById: manager.id } });
    const input = { name: " Bank statements ", receivedOn: "2026-12-01", isAccounts: false };

    expect(await addAuditDocument(senior, job.id, input)).toMatchObject({ ok: false });
    expect(await addAuditDocument(manager, job.id, input)).toMatchObject({ ok: false });
    expect(await addAuditDocument(admin, job.id, { ...input, name: "  " })).toMatchObject({ ok: false, fieldErrors: { name: expect.any(Array) } });
    expect(await addAuditDocument(admin, job.id, { ...input, receivedOn: "2999-01-01" })).toMatchObject({ ok: false, fieldErrors: { receivedOn: expect.any(Array) } });
    expect(await addAuditDocument(admin, job.id, input)).toMatchObject({ ok: true });
    expect(await addAuditDocument(auditAdmin, job.id, { name: "Accounts", receivedOn: "2026-12-02", isAccounts: true })).toMatchObject({ ok: true });

    const [first] = await db.auditDocument.findMany({ where: { jobId: job.id }, orderBy: { receivedOn: "asc" } });
    expect([first.name, first.receivedById]).toEqual(["Bank statements", admin.id]);
    expect(await removeAuditDocument(senior, first.id)).toMatchObject({ ok: false });
    expect(await removeAuditDocument(auditAdmin, first.id)).toMatchObject({ ok: true });
    expect(await removeAuditDocument(auditAdmin, first.id)).toMatchObject({ ok: false });
    expect(await db.auditDocument.count({ where: { jobId: job.id } })).toBe(2);
    expect(await db.auditDocument.count({ where: { jobId: job.id, removedAt: null } })).toBe(1);
  });
});
