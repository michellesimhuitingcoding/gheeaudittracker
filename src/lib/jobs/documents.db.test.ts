import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { addAuditDocument, addAuditDocuments, removeAuditDocument } from "@/lib/jobs/documents";

const tag = () => randomUUID().slice(0, 8);

async function staff(role: Role, name: string) {
  const id = tag();
  return db.staff.create({ data: { staffId: id, name, email: `${id}@ghee.test`, role, passwordHash: "x" } });
}

describe("documents received (database)", () => {
  it("lets Admin, Audit Admin and the job's own staff add and remove lines, and keeps removed ones", async () => {
    const manager = await staff("MANAGER", "Doc Manager");
    const admin = await staff("ADMIN", "Doc Admin");
    const auditAdmin = await staff("AUDIT_ADMIN_ASSISTANT", "Doc Audit Admin");
    const senior = await staff("SENIOR_1", "Doc Senior");
    const client = await db.client.create({
      data: { name: `Doc Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, seniorId: senior.id, services: ["AUDIT"] },
    });
    const job = await db.auditJob.create({ data: { clientId: client.id, year: 2026, createdById: manager.id } });
    const input = { name: " Bank statements ", receivedOn: "2026-12-01", isAccounts: false };

    const outsider = await staff("SENIOR_1", "Doc Outsider");
    const assigned = await staff("JUNIOR_1", "Doc Assigned");
    await db.clientAssignedStaff.create({ data: { clientId: client.id, staffId: assigned.id } });
    expect(await addAuditDocument(outsider, job.id, input)).toMatchObject({ ok: false });
    expect(await addAuditDocument(manager, job.id, input)).toMatchObject({ ok: false });
    expect(await addAuditDocument(admin, job.id, { ...input, name: "  " })).toMatchObject({ ok: false, fieldErrors: { name: expect.any(Array) } });
    expect(await addAuditDocument(admin, job.id, { ...input, receivedOn: "2999-01-01" })).toMatchObject({ ok: false, fieldErrors: { receivedOn: expect.any(Array) } });
    expect(await addAuditDocument(admin, job.id, input)).toMatchObject({ ok: true });
    // Several ticked together with one reference: all or nothing, one entry each, same permission.
    const many = { names: ["Bank statements", "Stock list", "Stock list", ""], receivedOn: "2026-12-01", isAccounts: false, reference: "ABOT-9" };
    expect(await addAuditDocuments(outsider, job.id, many)).toMatchObject({ ok: false });
    expect(await addAuditDocuments(admin, job.id, { ...many, names: [""] })).toMatchObject({ ok: false, fieldErrors: { name: expect.any(Array) } });
    expect(await addAuditDocuments(admin, job.id, { ...many, isAccounts: true })).toMatchObject({ ok: false });
    expect(await addAuditDocuments(admin, job.id, many)).toMatchObject({ ok: true, message: "2 documents recorded." });
    expect((await db.auditDocument.findMany({ where: { jobId: job.id, name: { contains: "ABOT-9" } } })).map((row) => row.name).sort()).toEqual(["Bank statements (Ref ABOT-9)", "Stock list (Ref ABOT-9)"]);
    await db.auditDocument.deleteMany({ where: { jobId: job.id, name: { contains: "ABOT-9" } } });
    expect(await addAuditDocument(auditAdmin, job.id, { name: "Accounts", receivedOn: "2026-12-02", isAccounts: true })).toMatchObject({ ok: true });

    const [first] = await db.auditDocument.findMany({ where: { jobId: job.id }, orderBy: { receivedOn: "asc" } });
    expect([first.name, first.receivedById]).toEqual(["Bank statements", admin.id]);
    expect(await removeAuditDocument(outsider, first.id)).toMatchObject({ ok: false });
    for (const person of [senior, assigned]) {
      expect(await addAuditDocument(person, job.id, { ...input, name: "Payroll records" })).toMatchObject({ ok: true });
      const mine = await db.auditDocument.findFirstOrThrow({ where: { jobId: job.id, receivedById: person.id } });
      expect(await removeAuditDocument(person, mine.id)).toMatchObject({ ok: true });
    }
    expect(await removeAuditDocument(auditAdmin, first.id)).toMatchObject({ ok: true });
    expect(await removeAuditDocument(auditAdmin, first.id)).toMatchObject({ ok: false });
    expect(await db.auditDocument.count({ where: { jobId: job.id } })).toBe(4);
    expect(await db.auditDocument.count({ where: { jobId: job.id, removedAt: null } })).toBe(1);
  });
});
