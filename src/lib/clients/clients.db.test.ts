import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import {
  addExternalAuditor,
  changePaymentStatus,
  createClient,
  removeExternalAuditor,
  updateClient,
  updateExternalAuditor,
} from "@/lib/clients/service";
import { bulkAssignClients } from "@/lib/clients/bulk";
import { db } from "@/lib/db";

const tag = () => randomUUID().slice(0, 8);
let admin: { id: string; role: Role };
let payer: { id: string; role: Role };
let intake: { id: string; role: Role };
let manager: { id: string; role: Role };
let otherManager: { id: string; role: Role };
let partner: { id: string; role: Role };
let partner2: { id: string; role: Role };
let junior: { id: string; role: Role };

async function staff(role: Role, name: string) {
  const id = tag();
  const member = await db.staff.create({
    data: { staffId: `C-${id}`, name, email: `c-${id}@example.com`, role, passwordHash: "x" },
  });
  return { id: member.id, role: member.role };
}

function clientInput(overrides: Record<string, unknown> = {}) {
  return {
    name: `Client ${tag()}`,
    entityType: "SDN_BHD",
    regNo: `REG${tag()}`,
    tin: "",
    fyeDay: "31",
    fyeMonth: "12",
    ownerId: manager.id,
    managerId: manager.id,
    partnerId: partner.id,
    services: ["AUDIT"],
    dormant: false,
    status: "ACTIVE",
    prepareFormEA: false,
    auditFirmId: "audit_firm_internal",
    signingPartnerIds: [partner.id],
    ...overrides,
  };
}

async function newClient(overrides: Record<string, unknown> = {}) {
  const input = clientInput(overrides);
  const result = await createClient(intake, input);
  expect(result).toMatchObject({ ok: true });
  return { id: result.clientId!, input };
}

const lastEntry = (entityId: string) =>
  db.auditLog.findFirstOrThrow({ where: { entityId }, orderBy: [{ at: "desc" }, { id: "desc" }] });

beforeAll(async () => {
  admin = await staff("MASTER_ADMIN", "Alice Admin");
  payer = await staff("ADMIN", "Pat Payer");
  intake = await staff("AUDIT_ADMIN_ASSISTANT", "Ivy Intake");
  manager = await staff("MANAGER", "Mark Manager");
  otherManager = await staff("MANAGER", "Olive Manager");
  partner = await staff("PARTNER", "Peter Partner");
  partner2 = await staff("PARTNER", "Paula Partner");
  junior = await staff("JUNIOR_1", "Jim Junior");
});

describe("clients (database)", () => {
  it("adds a client and logs it with names, not IDs", async () => {
    const { id } = await newClient();
    const entry = await lastEntry(id);
    expect(entry).toMatchObject({ action: "CLIENT_CREATED", actorId: intake.id, entityType: "Client" });
    expect(entry.changes).toMatchObject({
      owner: "Mark Manager",
      partner: "Peter Partner",
      signingPartners: "Peter Partner",
      fye: "31 Dec",
      paymentStatus: "Not invoiced",
      auditBy: "G.H. Ee & Rakan-Rakan",
    });
  });

  it("requires the right roles for owner, manager, partner and signing partners", async () => {
    const result = await createClient(
      intake,
      clientInput({ ownerId: "nobody", managerId: partner.id, partnerId: manager.id, signingPartnerIds: [manager.id] }),
    );
    expect(result).toMatchObject({ ok: false });
    expect(Object.keys((result as { fieldErrors: object }).fieldErrors).sort()).toEqual([
      "managerId",
      "ownerId",
      "partnerId",
      "signingPartnerIds",
    ]);
  });

  it("asks for a tick before change of auditor when a bill is outstanding, then tells the Manager", async () => {
    const { id, input } = await newClient();
    await db.client.update({ where: { id }, data: { paymentStatus: "UNPAID" } });
    expect(await updateClient(admin, id, { ...input, status: "INACTIVE" })).toMatchObject({ ok: false, fieldErrors: { confirmOutstanding: [expect.stringContaining("outstanding bill")] } });
    expect((await db.client.findUniqueOrThrow({ where: { id } })).status).toBe("ACTIVE");
    expect(await updateClient(admin, id, { ...input, status: "INACTIVE" }, { confirmOutstanding: true })).toMatchObject({ ok: true });
    expect(await db.notification.count({ where: { clientId: id, kind: "OUTSTANDING_BILL", recipientId: manager.id } })).toBe(1);
    const paid = await newClient();
    await db.client.update({ where: { id: paid.id }, data: { paymentStatus: "PAID" } });
    expect(await updateClient(admin, paid.id, { ...paid.input, status: "INACTIVE" })).toMatchObject({ ok: true });
  });

  it("records investment holding separately from dormant, and leaves it alone when the field is not sent", async () => {
    const { id, input } = await newClient({ investmentHolding: "yes", dormant: true });
    let row = await db.client.findUniqueOrThrow({ where: { id } });
    expect([row.investmentHolding, row.dormant]).toEqual([true, true]);
    // Not sent: unchanged. Empty: back to not recorded. "no": recorded as no.
    const without = { ...input } as Record<string, unknown>;
    delete without.investmentHolding;
    expect(await updateClient(manager, id, { ...without, dormant: false })).toMatchObject({ ok: true });
    row = await db.client.findUniqueOrThrow({ where: { id } });
    expect([row.investmentHolding, row.dormant]).toEqual([true, false]);
    expect(await updateClient(manager, id, { ...without, investmentHolding: "no" })).toMatchObject({ ok: true });
    expect((await db.client.findUniqueOrThrow({ where: { id } })).investmentHolding).toBe(false);
    expect(await updateClient(manager, id, { ...without, investmentHolding: "" })).toMatchObject({ ok: true });
    expect((await db.client.findUniqueOrThrow({ where: { id } })).investmentHolding).toBeNull();
  });

  it("accepts an unknown source without inventing one, and only the usual roles may fill it in later", async () => {
    const { id, input } = await newClient({ ownerId: "" });
    expect((await db.client.findUniqueOrThrow({ where: { id } })).ownerId).toBeNull();
    expect(await updateClient(manager, id, { ...input, ownerId: manager.id })).toMatchObject({ ok: false, fieldErrors: { ownerId: [expect.stringContaining("locked")] } });
    expect((await db.client.findUniqueOrThrow({ where: { id } })).ownerId).toBeNull();
    expect(await updateClient(admin, id, { ...input, ownerId: junior.id })).toMatchObject({ ok: true });
    expect((await db.client.findUniqueOrThrow({ where: { id } })).ownerId).toBe(junior.id);
  });

  it("lets a Junior be recorded as the source", async () => {
    expect(await createClient(intake, clientInput({ ownerId: junior.id }))).toMatchObject({ ok: true });
  });

  it("keeps the identity as it is when saved by someone who may not change it", async () => {
    const { id, input } = await newClient();
    expect(await updateClient(manager, id, { ...input, name: "Renamed", contactPhone: "082-999000" })).toMatchObject({ ok: true });
    const row = await db.client.findUniqueOrThrow({ where: { id } });
    expect([row.name, row.contactPhone]).not.toContain("Renamed");
    expect(row.contactPhone).not.toBe("082-999000");
  });

  it("rejects a duplicate registration no. and logs nothing", async () => {
    const { input } = await newClient();
    const before = await db.auditLog.count();
    const result = await createClient(intake, clientInput({ regNo: input.regNo }));
    expect(result).toEqual({
      ok: false,
      fieldErrors: { regNo: ["This registration no. is already used by another client."] },
    });
    expect(await db.auditLog.count()).toBe(before);
  });

  it("lets only the people who keep the client data change who sourced it", async () => {
    const { id, input } = await newClient();
    expect(await updateClient(manager, id, { ...input, ownerId: partner.id })).toMatchObject({
      ok: false,
      fieldErrors: { ownerId: ["Sourced by is locked after intake. Ask Audit Administrative to change it."] },
    });
    expect(await updateClient(intake, id, { ...input, ownerId: partner.id })).toMatchObject({ ok: true });
    expect((await lastEntry(id)).changes).toEqual({ owner: { from: "Mark Manager", to: "Peter Partner" } });
    expect(await updateClient(admin, id, { ...input, ownerId: manager.id })).toMatchObject({ ok: true });
  });

  it("lets only Admin and Master Admin change the payment status, and Admin nothing else", async () => {
    const { id, input } = await newClient();
    expect(await updateClient(intake, id, { ...input, paymentStatus: "PAID" })).toMatchObject({
      ok: false,
      fieldErrors: { paymentStatus: ["Only Admin or Master Admin can change the payment status."] },
    });
    expect(await createClient(intake, clientInput({ paymentStatus: "PAID" }))).toMatchObject({ ok: false });
    expect(await updateClient(admin, id, { ...input, paymentStatus: "PARTIAL" })).toMatchObject({ ok: true });
    expect((await lastEntry(id)).changes).toEqual({ paymentStatus: { from: "Not invoiced", to: "Partial" } });
    // Admin changes the payment status on its own, and the change shows in the payment history.
    expect(await changePaymentStatus(payer, id, "PAID")).toMatchObject({ ok: true, message: "Payment status saved." });
    expect((await lastEntry(id)).changes).toEqual({ paymentStatus: { from: "Partial", to: "Paid" } });
    expect(await changePaymentStatus(payer, id, "PAID")).toMatchObject({ ok: true, message: "No changes to save." });
    expect(await changePaymentStatus(payer, id, "NOPE")).toMatchObject({ ok: false });
    expect(await changePaymentStatus(intake, id, "UNPAID")).toMatchObject({ ok: false });
    // Admin cannot edit anything else about the client.
    expect(await updateClient(payer, id, { ...input, name: "Changed" })).toEqual({ ok: false, error: "You do not have permission to edit this client." });
  });

  it("lets the client's own Manager edit, but not another Manager", async () => {
    const { id, input } = await newClient();
    expect(await updateClient(otherManager, id, { ...input, name: "Hijack" })).toMatchObject({ ok: false });
    expect(await updateClient(manager, id, { ...input, contactPhone: "082-111222" })).toMatchObject({ ok: true });
  });

  it("lets a Manager assign staff on clients they sourced, and any Partner on any client", async () => {
    const { id, input } = await newClient({ ownerId: otherManager.id, managerId: manager.id });
    const assign = { ...input, assignedStaffIds: [junior.id] };
    expect(await updateClient(otherManager, id, assign)).toMatchObject({ ok: true });
    expect(await updateClient(partner2, id, { ...assign, assignedStaffIds: [] })).toMatchObject({ ok: true });
    const { id: other, input: otherInput } = await newClient();
    expect(await updateClient(otherManager, other, { ...otherInput, assignedStaffIds: [junior.id] })).toEqual({
      ok: false,
      error: "You do not have permission to edit this client.",
    });
  });

  it("lets only Audit Administrative, its assistant, a Partner or Master Admin move a client to another Manager", async () => {
    const { id, input } = await newClient();
    const toOther = { ...input, managerId: otherManager.id };
    expect(await updateClient(manager, id, toOther)).toEqual({
      ok: false,
      fieldErrors: { managerId: ["Only Audit Administrative, its assistant, a Partner or Master Admin can change the Manager or Partner."] },
    });
    expect(await updateClient(manager, id, { ...input, partnerId: partner2.id })).toMatchObject({
      ok: false,
      fieldErrors: { partnerId: [expect.any(String)] },
    });
    // The change needs a reason, which is kept with who made it.
    expect(await updateClient(partner2, id, toOther)).toMatchObject({ ok: false, fieldErrors: { managerChangeReason: [expect.any(String)] } });
    expect(await updateClient(partner2, id, toOther, { managerChangeReason: "ab" })).toMatchObject({ ok: false });
    expect(await updateClient(partner2, id, toOther, { managerChangeReason: "Handover" })).toMatchObject({ ok: true });
    expect(await db.clientManagerChange.findFirstOrThrow({ where: { clientId: id } })).toMatchObject({ reason: "Handover", changedById: partner2.id, toId: otherManager.id });
    expect(await updateClient(admin, id, { ...input, managerId: manager.id }, { managerChangeReason: "Handover back" })).toMatchObject({ ok: true });
    // Saving with the Manager unchanged is still fine.
    expect(await updateClient(manager, id, { ...input, contactPhone: "082-333444" })).toMatchObject({ ok: true });
  });

  it("logs signing partner changes", async () => {
    const { id, input } = await newClient();
    await updateClient(intake, id, { ...input, signingPartnerIds: [partner.id, partner2.id] });
    expect((await lastEntry(id)).changes).toEqual({
      signingPartners: { from: "Peter Partner", to: "Paula Partner, Peter Partner" },
    });
    const rows = await db.clientSigningPartner.findMany({ where: { clientId: id } });
    expect(rows).toHaveLength(2);
  });

  it("still saves edits when an assigned Manager has since been deactivated", async () => {
    const leaving = await staff("MANAGER", "Leaving Manager");
    const { id, input } = await newClient({ managerId: leaving.id });
    await db.staff.update({ where: { id: leaving.id }, data: { active: false } });
    expect(await updateClient(intake, id, { ...input, managerId: leaving.id, contactName: "Ah Seng" }, { managerChangeReason: "Handover" })).toMatchObject({
      ok: true,
      message: "Changes saved.",
    });
  });

  it("adds, changes and removes external auditors with audit entries", async () => {
    const { id } = await newClient({ auditFirmId: "audit_firm_wong_joo_hua" });
    expect(await addExternalAuditor(intake, id, { firmName: "ABC & Co", auditDeadline: "2026-12-31" })).toMatchObject({
      ok: true,
    });
    expect(await addExternalAuditor(intake, id, { firmName: "XYZ PLT" })).toMatchObject({ ok: true });
    const auditors = await db.externalAuditor.findMany({ where: { clientId: id }, orderBy: { createdAt: "asc" } });
    expect(auditors.map((auditor) => auditor.firmName)).toEqual(["ABC & Co", "XYZ PLT"]);

    await updateExternalAuditor(intake, auditors[0].id, { firmName: "ABC & Co", status: "Fieldwork" });
    expect((await lastEntry(id)).changes).toEqual({
      status: { from: null, to: "Fieldwork" },
      auditDeadline: { from: "2026-12-31", to: null },
    });

    await removeExternalAuditor(intake, auditors[1].id);
    expect(await lastEntry(id)).toMatchObject({ action: "EXTERNAL_AUDITOR_REMOVED" });
    expect(await db.externalAuditor.count({ where: { clientId: id } })).toBe(1);
  });

  it("blocks external auditor changes by people who cannot edit the client", async () => {
    const { id } = await newClient();
    expect(await addExternalAuditor(otherManager, id, { firmName: "Nope" })).toMatchObject({ ok: false });
    expect(await addExternalAuditor(junior, id, { firmName: "Nope" })).toMatchObject({ ok: false });
  });
});

describe("client visibility (database)", () => {
  it("lists only assigned clients for Juniors and Seniors, and own clients for Partners when asked", async () => {
    const { clientListFilter } = await import("@/lib/clients/permissions");
    const senior = await staff("SENIOR_1", "Sam Senior");
    const jr = await staff("JUNIOR_1", "Jo Junior");
    const assigned = await newClient({ seniorId: senior.id, assignedStaffIds: [jr.id], partnerId: partner2.id });
    const notAssigned = await newClient();

    const visibleTo = async (viewer: { id: string; role: Role }, mine = false) => {
      const where = clientListFilter(viewer, { mine })!;
      const rows = await db.client.findMany({
        where: { AND: [where, { id: { in: [assigned.id, notAssigned.id] } }] },
        select: { id: true },
      });
      return rows.map((row) => row.id).sort();
    };

    expect(await visibleTo(senior)).toEqual([assigned.id]);
    expect(await visibleTo(jr)).toEqual([assigned.id]);
    expect(await visibleTo(partner2, true)).toEqual([assigned.id]);
    expect(await visibleTo(partner2)).toEqual([assigned.id, notAssigned.id].sort());
  });

  it("requires a Junior or Senior in charge and Juniors/Seniors as assigned staff", async () => {
    const result = await createClient(intake, clientInput({ seniorId: manager.id, assignedStaffIds: [manager.id] }));
    expect(result).toMatchObject({
      ok: false,
      fieldErrors: {
        seniorId: ["The person in charge must be an active Junior or Senior."],
        assignedStaffIds: ["Assigned staff must be active Juniors, Seniors or Audit Administrative staff."],
      },
    });
  });
});

describe("bulk assign (database)", () => {
  it("sets the PIC on several clients and records each change", async () => {
    const senior = await staff("SENIOR_1", "Sue Senior");
    const a = await newClient();
    const b = await newClient();
    const result = await bulkAssignClients(manager, { clientIds: [a.id, b.id], seniorId: senior.id });
    expect(result).toEqual({ ok: true, message: "Updated 2 clients." });
    const rows = await db.client.findMany({ where: { id: { in: [a.id, b.id] } }, select: { seniorId: true } });
    expect(rows.map((row) => row.seniorId)).toEqual([senior.id, senior.id]);
    expect((await lastEntry(a.id)).changes).toMatchObject({ senior: { from: null, to: "Sue Senior" } });
  });

  it("changes nothing when one client is not the Manager's", async () => {
    const senior = await staff("SENIOR_1", "Stan Senior");
    const mine = await newClient();
    const notMine = await newClient({ ownerId: otherManager.id, managerId: otherManager.id });
    const result = await bulkAssignClients(manager, { clientIds: [mine.id, notMine.id], seniorId: senior.id });
    expect(result).toMatchObject({ ok: false });
    expect((await db.client.findUniqueOrThrow({ where: { id: mine.id } })).seniorId).toBeNull();
  });

  it("lets only Audit Administrative, its assistant, a Partner or Master Admin move clients to another Manager", async () => {
    const a = await newClient();
    expect(await bulkAssignClients(manager, { clientIds: [a.id], managerId: otherManager.id })).toMatchObject({ ok: false });
    expect(await bulkAssignClients(partner, { clientIds: [a.id], managerId: otherManager.id, managerChangeReason: "Handover" })).toMatchObject({ ok: true });
    expect((await db.client.findUniqueOrThrow({ where: { id: a.id } })).managerId).toBe(otherManager.id);
    expect(await bulkAssignClients(admin, { clientIds: [a.id], managerId: manager.id, managerChangeReason: "Handover" })).toMatchObject({ ok: true });
  });

  it("refuses Juniors as the actor and people with the wrong role as PIC", async () => {
    const a = await newClient();
    expect(await bulkAssignClients(junior, { clientIds: [a.id], seniorId: null })).toMatchObject({ ok: false });
    expect(await bulkAssignClients(admin, { clientIds: [a.id], seniorId: manager.id })).toMatchObject({
      ok: false,
      error: "The PIC must be an active Junior or Senior.",
    });
    expect(await bulkAssignClients(admin, { clientIds: [a.id] })).toMatchObject({ ok: false });
    expect(await bulkAssignClients(admin, { clientIds: [], seniorId: null })).toMatchObject({ ok: false });
  });
});

describe("turning audit off", () => {
  it("waits for the open audit job to be finalised, then lets audit be switched off and on", async () => {
    const { id, input } = await newClient({ services: ["AUDIT", "TAX"] });
    const job = await db.auditJob.create({ data: { clientId: id, year: 2026, createdById: manager.id } });

    // An open audit job blocks turning Audit off, or changing the entity type.
    expect(await updateClient(admin, id, { ...input, services: ["TAX"] })).toMatchObject({
      ok: false,
      fieldErrors: { services: ["Finalise the open audit job first, then turn audit off."] },
    });
    expect(await updateClient(intake, id, { ...input, entityType: "PLT" })).toMatchObject({
      ok: false,
      fieldErrors: { entityType: ["Finalise the open audit job first, then turn audit off."] },
    });
    // Other changes are fine, and so is keeping Audit ticked.
    expect(await updateClient(admin, id, { ...input, dormant: false, services: ["AUDIT"] })).toMatchObject({ ok: true });

    await db.auditJob.update({ where: { id: job.id }, data: { stage: "FINALISATION" } });
    expect(await updateClient(admin, id, { ...input, services: ["TAX"] })).toMatchObject({ ok: true });
    expect((await db.client.findUniqueOrThrow({ where: { id } })).services).toEqual(["TAX"]);
    expect(await db.auditJob.count({ where: { clientId: id } })).toBe(1); // history is kept
    expect(await updateClient(admin, id, { ...input, services: ["AUDIT", "TAX"] })).toMatchObject({ ok: true });
  });
  it("records the Secretarial in charge and the secretarial firm when it is not us", async () => {
    const secretary = await staff("SECRETARIAL", "Sec Person");
    const bad = await createClient(intake, clientInput({ secretarialId: junior.id }));
    expect(bad).toMatchObject({ ok: false, fieldErrors: { secretarialId: expect.any(Array) } });
    const made = await createClient(intake, clientInput({ services: ["AUDIT", "SECRETARIAL"], secretarialId: secretary.id }));
    expect(made).toMatchObject({ ok: true });
    const id = (made as { clientId: string }).clientId;
    expect(await db.client.findUniqueOrThrow({ where: { id } })).toMatchObject({ secretarialId: secretary.id, secretarialFirm: null });
    const updated = await updateClient(intake, id, clientInput({ services: ["AUDIT"], secretarialFirm: "Other Secretarial Firm" }));
    expect(updated).toMatchObject({ ok: true });
    expect(await db.client.findUniqueOrThrow({ where: { id } })).toMatchObject({ secretarialFirm: "Other Secretarial Firm" });
    const log = await db.auditLog.findFirst({ where: { entityId: id, action: "CLIENT_UPDATED" }, orderBy: { at: "desc" } });
    expect(JSON.stringify(log?.changes)).toContain("Other Secretarial Firm");
  });
});
