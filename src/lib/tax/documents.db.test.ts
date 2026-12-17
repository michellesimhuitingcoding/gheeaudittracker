import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { addTaxDocument, removeTaxDocument } from "@/lib/tax/documents";

type Person = { id: string; role: Role };
let admin: Person, outsider: Person;
let taxJobId: string;

async function staff(role: Role): Promise<Person> {
  const id = randomUUID().slice(0, 8);
  const row = await db.staff.create({ data: { staffId: `TD-${id}`, name: `TD ${id}`, email: `td-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}

beforeAll(async () => {
  admin = await staff("ADMIN");
  outsider = await staff("JUNIOR_1");
  const manager = await staff("MANAGER");
  const client = await db.client.create({
    data: { name: `Docs Co ${randomUUID().slice(0, 8)}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, services: ["TAX"], ownerId: manager.id, managerId: manager.id },
  });
  taxJobId = (await db.taxJob.create({ data: { clientId: client.id, form: "FORM_C", periodEnd: new Date("2025-12-31T00:00:00Z"), createdById: manager.id } })).id;
});

describe("tax documents received (database)", () => {
  const input = { name: "EA forms", receivedOn: "2026-01-05" };
  const mark = async () => (await db.taxJob.findUniqueOrThrow({ where: { id: taxJobId } })).docsReceivedAt;

  it("lists what came in and marks the job received", async () => {
    expect(await addTaxDocument(outsider, taxJobId, input)).toMatchObject({ ok: false });
    expect(await addTaxDocument(admin, taxJobId, { ...input, name: " " })).toMatchObject({ ok: false });
    expect(await addTaxDocument(admin, taxJobId, input)).toMatchObject({ ok: true });
    expect(await mark()).not.toBeNull();
    const row = await db.taxDocument.findFirstOrThrow({ where: { taxJobId } });
    expect(await removeTaxDocument(outsider, row.id)).toMatchObject({ ok: false });
    expect(await removeTaxDocument(admin, row.id)).toMatchObject({ ok: true });
    expect(await mark()).toBeNull();
    expect((await db.taxDocument.findUniqueOrThrow({ where: { id: row.id } })).removedById).toBe(admin.id);
  });
});
