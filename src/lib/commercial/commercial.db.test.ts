import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { sendCompanyBill } from "@/lib/timesheet/billing";
import { recordSales, reviseFee, type FeeInput, type SalesInput } from "@/lib/commercial/service";
import { baselineRows } from "@/lib/commercial/planning";
import { summarise } from "@/lib/commercial/rules";
import { addJointManager } from "@/lib/clients/managers";
import { commercialOverview } from "@/lib/commercial/portfolio";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, joint: Person, otherManager: Person, partner: Person, master: Person, senior: Person, junior: Person, stranger: Person, admin: Person, auditAdmin: Person;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({ data: { staffId: `CM-${id}`, name, email: `cm-${id}@example.com`, role, passwordHash: "x" } });
  return { id: member.id, role };
}
const company = async (extra: Record<string, unknown> = {}) => {
  const co = await db.client.create({
    data: { name: `CM Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id, services: ["AUDIT", "TAX"], ...extra },
  });
  await db.clientAssignedStaff.create({ data: { clientId: co.id, staffId: junior.id, allocatedById: partner.id } });
  await addJointManager(partner, co.id, joint.id, "Shared");
  return co;
};
const sales = (over: Partial<SalesInput> = {}): SalesInput => ({ periodStart: "2026-01-01", periodEnd: "2026-12-31", amount: "2400000", status: "PRELIMINARY", source: "CLIENT_PROVIDED", expectedRevisionNo: 0, ...over });
const fee = (over: Partial<FeeInput> = {}): FeeInput => ({ service: "AUDIT", periodEnd: "2026-12-31", amount: "3000", status: "CONFIRMED", source: "ENGAGEMENT_LETTER", reason: "Engagement letter 2026", expectedRevisionNo: 0, ...over });

beforeAll(async () => {
  manager = await staff("MANAGER", "CM Manager");
  joint = await staff("SENIOR_MANAGER", "CM Joint");
  otherManager = await staff("MANAGER", "CM Other Manager");
  partner = await staff("PARTNER", "CM Partner");
  master = await staff("MASTER_ADMIN", "CM Master");
  senior = await staff("SENIOR_1", "CM Senior");
  junior = await staff("JUNIOR_1", "CM Junior");
  stranger = await staff("SENIOR_2", "CM Stranger");
  admin = await staff("ADMIN", "CM Admin");
  auditAdmin = await staff("AUDIT_ADMINISTRATIVE", "CM Audit Admin");
});

describe("annual sales (database)", () => {
  it("lets the job team enter a Preliminary figure, once per version, and nobody outside the team", async () => {
    const co = await company();
    expect(await recordSales(stranger, co.id, sales())).toMatchObject({ ok: false });
    expect(await recordSales(admin, co.id, sales())).toMatchObject({ ok: false });
    expect(await recordSales(senior, co.id, sales())).toMatchObject({ ok: true });
    expect(await recordSales(junior, co.id, sales({ amount: "2500000", expectedRevisionNo: 1 }))).toMatchObject({ ok: true });
    expect(await db.clientSalesRevision.count({ where: { clientId: co.id } })).toBe(2);
    // Staff cannot confirm or finalise.
    expect(await recordSales(senior, co.id, sales({ status: "MANAGER_CONFIRMED", expectedRevisionNo: 2 }))).toMatchObject({ ok: false, fieldErrors: { status: expect.any(Array) } });
  });

  it("does not let staff overwrite a confirmed or finalised figure; an authorised person corrects it with a reason", async () => {
    const co = await company();
    await recordSales(senior, co.id, sales());
    expect(await recordSales(joint, co.id, sales({ status: "MANAGER_CONFIRMED", source: "MANAGEMENT_ACCOUNTS", expectedRevisionNo: 1 }))).toMatchObject({ ok: true });
    expect(await recordSales(senior, co.id, sales({ amount: "1", expectedRevisionNo: 2 }))).toMatchObject({ ok: false, error: expect.stringContaining("already confirmed") });
    expect(await recordSales(auditAdmin, co.id, sales({ amount: "1", expectedRevisionNo: 2 }))).toMatchObject({ ok: false });
    // A correction needs a reason, even from Master Admin.
    expect(await recordSales(master, co.id, sales({ amount: "2450000", status: "MANAGER_CONFIRMED", source: "MANAGEMENT_ACCOUNTS", expectedRevisionNo: 2 }))).toMatchObject({ ok: false, fieldErrors: { reason: expect.any(Array) } });
    expect(await recordSales(master, co.id, sales({ amount: "2450000", status: "MANAGER_CONFIRMED", source: "MANAGEMENT_ACCOUNTS", expectedRevisionNo: 2, reason: "Typing error" }))).toMatchObject({ ok: true });
    // Finalising needs a financial statement as the source.
    expect(await recordSales(manager, co.id, sales({ amount: "2450000", status: "FINALISED", source: "MANAGEMENT_ACCOUNTS", expectedRevisionNo: 3, reason: "Final" }))).toMatchObject({ ok: false, fieldErrors: { source: expect.any(Array) } });
    expect(await recordSales(manager, co.id, sales({ amount: "2450000", status: "FINALISED", source: "AUDITED_FS", expectedRevisionNo: 3, reason: "Audited accounts signed" }))).toMatchObject({ ok: true });
    // No step back.
    expect(await recordSales(partner, co.id, sales({ amount: "2450000", status: "PRELIMINARY", expectedRevisionNo: 4, reason: "Back" }))).toMatchObject({ ok: false });
    // History is complete.
    const history = await db.clientSalesRevision.findMany({ where: { clientId: co.id }, orderBy: { revisionNo: "asc" } });
    expect(history.map((row) => [row.revisionNo, row.status, row.amount.toFixed(2)])).toEqual([
      [1, "PRELIMINARY", "2400000.00"],
      [2, "MANAGER_CONFIRMED", "2400000.00"],
      [3, "MANAGER_CONFIRMED", "2450000.00"],
      [4, "FINALISED", "2450000.00"],
    ]);
  });

  it("checks the period, the amount and the source, and keeps zero distinct from missing", async () => {
    const co = await company();
    expect(await recordSales(senior, co.id, sales({ periodStart: "2025-01-01" }))).toMatchObject({ ok: false, fieldErrors: { periodEnd: expect.any(Array) } });
    expect(await recordSales(senior, co.id, sales({ amount: "-5" }))).toMatchObject({ ok: false, fieldErrors: { amount: expect.any(Array) } });
    expect(await recordSales(senior, co.id, sales({ amount: "" }))).toMatchObject({ ok: false, fieldErrors: { amount: expect.any(Array) } });
    expect(await recordSales(senior, co.id, sales({ source: "OTHER" }))).toMatchObject({ ok: false, fieldErrors: { sourceNote: expect.any(Array) } });
    expect(await recordSales(senior, co.id, sales({ amount: "0", periodStart: "2026-07-01" }))).toMatchObject({ ok: true });
    expect((await db.clientSalesRevision.findFirstOrThrow({ where: { clientId: co.id } })).amount.toFixed(2)).toBe("0.00");
    expect(await recordSales(senior, co.id, sales({ amount: "0", periodStart: "2026-07-01", expectedRevisionNo: 1 }))).toMatchObject({ ok: true, message: "No changes to save." });
  });

  it("warns two Managers who save at the same moment, and keeps only one revision per number", async () => {
    const co = await company();
    await recordSales(senior, co.id, sales());
    const results = await Promise.all([
      recordSales(manager, co.id, sales({ amount: "2500000", expectedRevisionNo: 1 })),
      recordSales(joint, co.id, sales({ amount: "2600000", expectedRevisionNo: 1 })),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toMatchObject({ error: expect.stringContaining("Refresh") });
    expect(await db.clientSalesRevision.count({ where: { clientId: co.id } })).toBe(2);
    // A stale form is refused with who changed it.
    expect(await recordSales(joint, co.id, sales({ amount: "2700000", expectedRevisionNo: 1 }))).toMatchObject({ ok: false, error: expect.stringContaining("saved a newer version") });
  });

  it("keeps amounts out of the audit log", async () => {
    const co = await company();
    await recordSales(senior, co.id, sales({ amount: "1234567.89" }));
    const entries = await db.auditLog.findMany({ where: { entityId: co.id, action: "SALES_RECORDED" } });
    expect(entries).toHaveLength(1);
    expect(JSON.stringify(entries[0].changes)).not.toContain("1234567");
  });
});

describe("agreed annual fees (database)", () => {
  it("is for Managers, Partner and Master Admin only; the job team cannot", async () => {
    const co = await company();
    for (const person of [senior, junior, stranger, otherManager, admin, auditAdmin]) expect(await reviseFee(person, co.id, fee())).toMatchObject({ ok: false });
    expect(await reviseFee(manager, co.id, fee())).toMatchObject({ ok: true });
    expect(await reviseFee(joint, co.id, fee({ service: "TAX", amount: "1000", reason: "Tax fee 2026" }))).toMatchObject({ ok: true });
    expect(await reviseFee(master, co.id, fee({ service: "TAX", amount: "1100", expectedRevisionNo: 1, reason: "Corrected" }))).toMatchObject({ ok: true });
  });

  it("keeps every revision with the earlier amount, effective date, reason, who and Managing Partner approval", async () => {
    const co = await company();
    await reviseFee(manager, co.id, fee());
    expect(await reviseFee(manager, co.id, fee({ amount: "3500", expectedRevisionNo: 1, reason: "" }))).toMatchObject({ ok: false, fieldErrors: { reason: expect.any(Array) } });
    expect(await reviseFee(manager, co.id, fee({ amount: "3500", expectedRevisionNo: 1, reason: "Scope grew", effectiveFrom: todayInMyt(), mpApprovedBy: "Managing Partner", mpApprovedOn: todayInMyt() }))).toMatchObject({ ok: true });
    const history = await db.clientFeeRevision.findMany({ where: { clientId: co.id }, orderBy: { revisionNo: "asc" } });
    expect(history).toHaveLength(2);
    expect(history[1]).toMatchObject({ revisionNo: 2, reason: "Scope grew", revisedById: manager.id, revisedByRole: "Manager", mpApprovedBy: "Managing Partner" });
    expect(history[1].previousAmount?.toFixed(2)).toBe("3000.00");
    expect(history[0].amount?.toFixed(2)).toBe("3000.00");
  });

  it("warns when two Managers revise at the same moment, so revisions never conflict", async () => {
    const co = await company();
    await reviseFee(manager, co.id, fee());
    const results = await Promise.all([
      reviseFee(manager, co.id, fee({ amount: "3200", expectedRevisionNo: 1, reason: "Manager one" })),
      reviseFee(joint, co.id, fee({ amount: "3300", expectedRevisionNo: 1, reason: "Manager two" })),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toMatchObject({ ok: false, error: expect.stringContaining("Refresh") });
    expect(await db.clientFeeRevision.count({ where: { clientId: co.id, service: "AUDIT" } })).toBe(2);
    expect(await reviseFee(joint, co.id, fee({ amount: "3400", expectedRevisionNo: 1, reason: "Stale" }))).toMatchObject({ ok: false, error: expect.stringContaining("saved a newer version") });
  });

  it("is not changed by a discount on a bill, and a bill is not changed by the fee", async () => {
    const co = await company();
    await reviseFee(manager, co.id, fee());
    await db.auditJob.create({ data: { clientId: co.id, year: 2026, stage: "PRINTING", createdById: manager.id } });
    // The bill is lower than the agreed fee: a discretionary reduction on this bill only.
    expect(await sendCompanyBill(manager, co.id, 2026, { audit: "2700" })).toMatchObject({ ok: true });
    const history = await db.clientFeeRevision.findMany({ where: { clientId: co.id } });
    expect(history).toHaveLength(1);
    expect(history[0].amount?.toFixed(2)).toBe("3000.00");
    expect((await db.timeBilling.findFirstOrThrow({ where: { job: { clientId: co.id } } })).amount.toFixed(2)).toBe("2700.00");
  });

  it("records Not applicable apart from zero, and keeps amounts out of the audit log", async () => {
    const co = await company();
    expect(await reviseFee(manager, co.id, fee({ service: "TAX", amount: "", notApplicable: true, reason: "No tax service" }))).toMatchObject({ ok: true });
    expect(await db.clientFeeRevision.findFirstOrThrow({ where: { clientId: co.id } })).toMatchObject({ notApplicable: true, amount: null });
    expect(await reviseFee(manager, co.id, fee({ amount: "0", reason: "No charge this year" }))).toMatchObject({ ok: true });
    const logs = await db.auditLog.findMany({ where: { entityId: co.id, action: "FEE_REVISED" } });
    expect(logs).toHaveLength(2);
    expect(JSON.stringify(logs.map((log) => log.changes))).not.toMatch(/3000|"amount"/);
  });
});

describe("planning baseline and totals (database)", () => {
  it("separates Confirmed, Preliminary, Carried forward and Not recorded for sales and each fee", async () => {
    const co = await company();
    await recordSales(manager, co.id, sales({ periodStart: "2025-01-01", periodEnd: "2025-12-31", status: "FINALISED", source: "AUDITED_FS", amount: "2000000" }));
    await recordSales(senior, co.id, sales());
    await reviseFee(manager, co.id, fee({ periodEnd: "2025-12-31", amount: "2800" }));
    const view = async (viewer: Person, year: number) => (await baselineRows(viewer, [{ id: co.id, fyeDay: 31, fyeMonth: 12, team: { managerId: manager.id, jointManagerIds: [joint.id], seniorId: senior.id, assignedStaffIds: [junior.id] } }], year))[0];
    // 2026: sales preliminary, audit fee carried forward, tax not recorded.
    expect(await view(manager, 2026)).toMatchObject({ sales: { state: "PRELIMINARY", cents: 240000000 }, audit: { state: "CARRIED_FORWARD", cents: 280000 }, tax: { state: "NOT_RECORDED" } });
    // 2027: sales carried forward from the finalised 2025 figure.
    expect(await view(manager, 2027)).toMatchObject({ sales: { state: "CARRIED_FORWARD", cents: 200000000, periodEnd: "2025-12-31" } });
    expect(await view(manager, 2025)).toMatchObject({ sales: { state: "CONFIRMED" }, audit: { state: "CONFIRMED" } });
    // The job team sees sales and never the fees.
    expect(await view(senior, 2026)).toMatchObject({ sales: { state: "PRELIMINARY" }, audit: null, tax: null });
    expect(await view(stranger, 2026)).toMatchObject({ sales: null, audit: null, tax: null });
  });

  it("counts a company once whoever it is listed under, and a person's totals do not add up to the firm's", async () => {
    const a = await company();
    const b = await company({ seniorId: junior.id });
    await recordSales(manager, a.id, sales({ status: "MANAGER_CONFIRMED", source: "MANAGEMENT_ACCOUNTS", amount: "1000" }));
    await recordSales(manager, b.id, sales({ status: "MANAGER_CONFIRMED", source: "MANAGEMENT_ACCOUNTS", amount: "500" }));
    const team = (seniorId: string) => ({ managerId: manager.id, jointManagerIds: [joint.id], seniorId, assignedStaffIds: [junior.id] });
    const rowsFor = async (viewer: Person, list: { id: string; seniorId: string }[]) => baselineRows(viewer, list.map((client) => ({ id: client.id, fyeDay: 31, fyeMonth: 12, team: team(client.seniorId) })), 2026);
    // Firm-wide: the Partner, with each company listed under several people (PIC, assistant, Manager, joint Manager).
    const listed = [{ id: a.id, seniorId: senior.id }, { id: b.id, seniorId: junior.id }, { id: a.id, seniorId: senior.id }, { id: b.id, seniorId: junior.id }];
    const firm = summarise(await rowsFor(partner, listed));
    expect(firm.companies).toBe(2);
    expect(firm.sales.confirmed).toBe(150000);
    // The primary and the joint Manager see the same two companies; neither doubles the firm total.
    const mine = summarise(await rowsFor(manager, listed));
    const theirs = summarise(await rowsFor(joint, listed));
    expect(mine.sales.confirmed).toBe(150000);
    expect(theirs.sales.confirmed).toBe(150000);
    expect(mine.sales.confirmed + theirs.sales.confirmed).not.toBe(firm.sales.confirmed);
  });
});

describe("portfolio overview (database)", () => {
  it("counts each company once in the firm, separately as PIC, assistant and Manager, and keeps other years apart", async () => {
    const lead = await staff("PARTNER", "CM Overview Partner");
    const pic = await staff("SENIOR_1", "CM Overview PIC");
    const helper = await staff("JUNIOR_1", "CM Overview Helper");
    const mgr = await staff("MANAGER", "CM Overview Manager");
    const jointMgr = await staff("SENIOR_MANAGER", "CM Overview Joint");
    const make = async (dormant: boolean) => {
      const co = await db.client.create({ data: { name: `CM OV ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: mgr.id, managerId: mgr.id, partnerId: lead.id, seniorId: pic.id, dormant, services: ["AUDIT", "TAX"] } });
      await db.clientAssignedStaff.create({ data: { clientId: co.id, staffId: helper.id, allocatedById: lead.id } });
      await addJointManager(partner, co.id, jointMgr.id, "Shared");
      return co;
    };
    const one = await make(false);
    const two = await make(true);
    for (const [co, amount] of [[one, "1000"], [two, "500"]] as const) {
      await recordSales(mgr, co.id, sales({ status: "MANAGER_CONFIRMED", source: "MANAGEMENT_ACCOUNTS", amount }));
      await reviseFee(mgr, co.id, fee({ amount: "300" }));
    }
    // An older year must not be added into the selected year's confirmed total.
    await recordSales(mgr, one.id, sales({ periodStart: "2025-01-01", periodEnd: "2025-12-31", status: "MANAGER_CONFIRMED", source: "MANAGEMENT_ACCOUNTS", amount: "9999" }));
    const view = await commercialOverview(lead, 2026);
    const mine = [one.id, two.id];
    expect(mine.every((id) => view.byClient.has(id))).toBe(true);
    const person = view.byPerson.get(pic.id)!;
    expect(person.pic.companies).toBe(2);
    expect(person.assisting.companies).toBe(0);
    expect(view.byPerson.get(helper.id)!.assisting.companies).toBe(2);
    expect(view.byPerson.get(helper.id)!.pic.companies).toBe(0);
    expect(person.pic.dormant).toBe(1);
    expect(person.pic.summary.sales.confirmed).toBe(150000);
    // Primary and joint Manager both manage both companies, and the totals match.
    expect(view.byPerson.get(mgr.id)!.managing.summary.sales.confirmed).toBe(150000);
    expect(view.byPerson.get(jointMgr.id)!.managing.summary.sales.confirmed).toBe(150000);
    // The firm total counts the two companies once even though four people hold them.
    const firmMine = summarise(mine.map((id) => view.byClient.get(id)!));
    expect(firmMine.companies).toBe(2);
    expect(firmMine.sales.confirmed).toBe(150000);
    expect(firmMine.audit.confirmed).toBe(60000);
    // Another Manager sees the whole workload of these people, but no sales or fee figures of companies that are not theirs.
    const outsider = await commercialOverview(otherManager, 2026);
    expect(outsider.byPerson.get(pic.id)!.pic.companies).toBe(2);
    expect(outsider.byPerson.get(pic.id)!.pic.withFigures).toBe(0);
    expect(outsider.byPerson.get(pic.id)!.pic.summary.sales.companies).toBe(0);
    expect(outsider.byClient.has(one.id)).toBe(false);
    // A Senior is told nothing about fees through the overview.
    const asSenior = await commercialOverview(pic, 2026);
    expect(asSenior.byClient.get(one.id)).toMatchObject({ audit: null, tax: null });
  }, 30000);
});
