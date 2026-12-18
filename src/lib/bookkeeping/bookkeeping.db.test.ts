import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { visibleChanges } from "@/lib/audit-visibility";
import { addBookkeepingBill, canEditBookkeeping, canSeeBookkeepingBills, removeBookkeepingBill, saveBookkeeper, updateBookkeepingBill } from "./service";

type Person = { id: string; role: Role };
let manager: Person, otherManager: Person, partner: Person, adminStaff: Person, auditAdmin: Person, assistant: Person, senior: Person, master: Person;
let clientId: string;

async function staff(role: Role): Promise<Person> {
  const id = randomUUID().slice(0, 8);
  const row = await db.staff.create({ data: { staffId: `BK-${id}`, name: `BK ${role} ${id}`, email: `bk-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}

beforeAll(async () => {
  [manager, otherManager, partner, adminStaff, auditAdmin, assistant, senior, master] = await Promise.all(
    (["MANAGER", "SENIOR_MANAGER", "PARTNER", "ADMIN", "AUDIT_ADMINISTRATIVE", "AUDIT_ADMIN_ASSISTANT", "SENIOR_1", "MASTER_ADMIN"] as Role[]).map(staff),
  );
  const client = await db.client.create({
    data: { name: `BK Co ${randomUUID().slice(0, 6)}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, services: ["AUDIT"], ownerId: manager.id, managerId: manager.id, partnerId: partner.id },
  });
  clientId = client.id;
});

const bill = (extra: Record<string, unknown> = {}) => ({ billedOn: "2026-03-01", amount: "1500", invoiceNo: "BC-001", note: "Quotation Q-1", ...extra });

describe("bookkeeping (database)", () => {
  it("lets the office roles and the company's Manager name the bookkeeper, and nobody else", async () => {
    expect(await saveBookkeeper(senior, clientId, { name: "Aminah", phone: "012-345 6789" })).toMatchObject({ ok: false });
    expect(await saveBookkeeper(otherManager, clientId, { name: "Aminah" })).toMatchObject({ ok: false });
    expect(await saveBookkeeper(partner, clientId, { name: "Aminah" })).toMatchObject({ ok: false });
    expect(await saveBookkeeper(manager, clientId, { name: "", phone: "012-345 6789" })).toMatchObject({ ok: false, fieldErrors: { name: expect.any(Array) } });
    expect(await saveBookkeeper(manager, clientId, { name: "Aminah", phone: "abc" })).toMatchObject({ ok: false, fieldErrors: { phone: expect.any(Array) } });
    for (const who of [manager, adminStaff, auditAdmin, assistant]) {
      expect(await saveBookkeeper(who, clientId, { name: "Aminah", phone: "012-345 6789" })).toMatchObject({ ok: true });
    }
    expect(await db.client.findUniqueOrThrow({ where: { id: clientId } })).toMatchObject({ bookkeeperName: "Aminah", bookkeeperPhone: "012-345 6789" });
    // Clearing both says nobody does it.
    expect(await saveBookkeeper(adminStaff, clientId, { name: "", phone: "" })).toMatchObject({ ok: true });
    expect(await db.client.findUniqueOrThrow({ where: { id: clientId } })).toMatchObject({ bookkeeperName: null });
    const log = await db.auditLog.findFirst({ where: { entityId: clientId, action: "BOOKKEEPER_CHANGED" }, orderBy: { at: "desc" } });
    expect(log?.changes).toMatchObject({ bookkeeperName: { from: "Aminah", to: null } });
  });

  it("records, changes and removes a bill, with an audit trail", async () => {
    expect(await addBookkeepingBill(senior, clientId, bill())).toMatchObject({ ok: false });
    expect(await addBookkeepingBill(auditAdmin, clientId, bill({ amount: "0" }))).toMatchObject({ ok: false, fieldErrors: { amount: expect.any(Array) } });
    expect(await addBookkeepingBill(auditAdmin, clientId, bill({ invoiceNo: "" }))).toMatchObject({ ok: false, fieldErrors: { invoiceNo: expect.any(Array) } });
    expect(await addBookkeepingBill(auditAdmin, clientId, bill({ invoiceNo: "bad;drop" }))).toMatchObject({ ok: false });
    expect(await addBookkeepingBill(auditAdmin, clientId, bill({ billedOn: "2026-02-31" }))).toMatchObject({ ok: false });
    expect(await addBookkeepingBill(auditAdmin, clientId, bill({ category: "OTHERS", note: "" }))).toMatchObject({ ok: false, fieldErrors: { note: ["Say what the bill is for."] } });
    expect(await addBookkeepingBill(auditAdmin, clientId, bill({ category: "SOMETHING" }))).toMatchObject({ ok: false, fieldErrors: { category: expect.any(Array) } });
    expect(await addBookkeepingBill(auditAdmin, clientId, bill())).toMatchObject({ ok: true });
    expect((await db.bookkeepingBill.findFirstOrThrow({ where: { clientId } })).category).toBe("BOOKKEEPING");
    const row = await db.bookkeepingBill.findFirstOrThrow({ where: { clientId } });
    expect(Number(row.amount)).toBe(1500);

    expect(await updateBookkeepingBill(senior, row.id, bill({ amount: "1600" }))).toMatchObject({ ok: false });
    expect(await updateBookkeepingBill(otherManager, row.id, bill({ amount: "1600" }))).toMatchObject({ ok: false });
    expect(await updateBookkeepingBill(manager, row.id, bill({ amount: "1600", invoiceNo: "BC-002" }))).toMatchObject({ ok: true });
    expect(await updateBookkeepingBill(manager, row.id, bill({ amount: "1600", invoiceNo: "BC-002" }))).toMatchObject({ ok: true, message: "No changes to save." });
    const changed = await db.auditLog.findFirstOrThrow({ where: { entityId: row.id, action: "BOOKKEEPING_BILL_UPDATED" } });
    expect(changed.changes).toMatchObject({ bookkeepingAmount: { from: "1500.00", to: "1600.00" }, invoiceNo: { from: "BC-001", to: "BC-002" } });

    expect(await removeBookkeepingBill(senior, row.id)).toMatchObject({ ok: false });
    expect(await removeBookkeepingBill(adminStaff, row.id)).toMatchObject({ ok: true });
    expect(await db.bookkeepingBill.count({ where: { clientId } })).toBe(0);
    expect(await db.auditLog.count({ where: { entityId: row.id, action: "BOOKKEEPING_BILL_REMOVED" } })).toBe(1);
  });

  it("shows amounts only to those who handle or oversee them", () => {
    const company = { managerId: manager.id, partnerId: partner.id };
    expect([manager, otherManager, partner, adminStaff, auditAdmin, assistant, senior, master].map((who) => canSeeBookkeepingBills(who, company))).toEqual([true, false, true, true, true, true, false, true]);
    expect([manager, partner, master, senior].map((who) => canEditBookkeeping(who, company))).toEqual([true, false, false, false]);
    // The audit log hides the amount from a Senior but not from the Admin.
    const changes = { invoiceNo: "BC-1", bookkeepingAmount: "1500.00" };
    expect(visibleChanges(senior, changes)).toEqual({ invoiceNo: "BC-1" });
    expect(visibleChanges(adminStaff, changes)).toEqual(changes);
  });
});
