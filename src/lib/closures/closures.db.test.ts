import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { closureBadges, createClosureCase, moveClosureStage, updateClosureDetails, withdrawClosure } from "@/lib/closures/service";
import { openDueFormEJobs, raiseRevisionReminders } from "@/lib/tax/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let secretarial: Person, partner: Person, senior: Person, manager: Person;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({ data: { staffId: `X-${id}`, name, email: `x-${id}@example.com`, role, passwordHash: "x" } });
  return { id: member.id, role };
}

const client = (extra: Record<string, unknown> = {}) =>
  db.client.create({
    data: { name: `Closing Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: partner.id, services: ["TAX"], paymentStatus: "PAID", ...extra },
  });

const details = (extra: Record<string, unknown> = {}) => ({
  applicationDate: "2026-12-01",
  cessationDate: "",
  ssmReference: "",
  lhdnClearanceRef: "",
  gazetteDate: "",
  liquidatorName: "",
  notes: "",
  ...extra,
});

beforeAll(async () => {
  secretarial = await staff("SECRETARIAL", "Closure Secretarial");
  partner = await staff("PARTNER", "Closure Partner");
  manager = await staff("MANAGER", "Closure Manager");
  senior = await staff("SENIOR_1", "Closure Senior");
});

describe("strike off and winding up cases", () => {
  it("opens one case per client and only for roles that may", async () => {
    const co = await client();
    const input = { clientId: co.id, type: "STRIKE_OFF", applicationDate: "2026-12-01", cessationDate: "2026-11-30", notes: "" };
    expect(await createClosureCase(senior, input)).toMatchObject({ ok: false });
    expect(await createClosureCase(partner, input)).toMatchObject({ ok: false });
    expect(await createClosureCase(secretarial, { ...input, applicationDate: "" })).toMatchObject({ ok: false });
    expect(await createClosureCase(secretarial, input)).toMatchObject({ ok: true });
    expect(await createClosureCase(manager, { ...input, type: "WINDING_UP" })).toMatchObject({ ok: false });

    const made = await db.closureCase.findUniqueOrThrow({ where: { clientId: co.id }, include: { updates: true } });
    expect(made).toMatchObject({ type: "STRIKE_OFF", stage: "RESOLUTION_CESSATION", initiatedById: secretarial.id });
    expect(made.updates).toHaveLength(1);
    expect(await db.auditLog.count({ where: { action: "CLOSURE_OPENED", entityId: made.id } })).toBe(1);
  });

  it("saves details, keeps the liquidator to winding up, and logs what changed", async () => {
    const strike = await client();
    const winding = await client();
    await createClosureCase(manager, { clientId: strike.id, type: "STRIKE_OFF", applicationDate: "2026-12-01" });
    await createClosureCase(manager, { clientId: winding.id, type: "WINDING_UP", applicationDate: "2026-12-01" });
    const a = await db.closureCase.findUniqueOrThrow({ where: { clientId: strike.id } });
    const b = await db.closureCase.findUniqueOrThrow({ where: { clientId: winding.id } });

    const input = details({ ssmReference: "S550-123", lhdnClearanceRef: "CP21-9", gazetteDate: "2027-02-01", liquidatorName: "A Liquidator" });
    expect(await updateClosureDetails(senior, a.id, input)).toMatchObject({ ok: false });
    expect(await updateClosureDetails(manager, a.id, input)).toMatchObject({ ok: true });
    expect(await updateClosureDetails(manager, b.id, input)).toMatchObject({ ok: true });
    expect(await updateClosureDetails(manager, b.id, input)).toMatchObject({ ok: true, message: "Nothing changed." });
    expect(await updateClosureDetails(manager, a.id, details({ gazetteDate: "not a date" }))).toMatchObject({ ok: false });

    const after = await db.closureCase.findUniqueOrThrow({ where: { id: a.id } });
    expect(after).toMatchObject({ ssmReference: "S550-123", lhdnClearanceRef: "CP21-9", liquidatorName: null, updatedById: manager.id });
    expect(after.gazetteDate?.toISOString().slice(0, 10)).toBe("2027-02-01");
    expect((await db.closureCase.findUniqueOrThrow({ where: { id: b.id } })).liquidatorName).toBe("A Liquidator");
    expect(await db.closureUpdate.count({ where: { caseId: a.id } })).toBe(2);
  });

  it("moves one stage at a time, and refuses a stale move", async () => {
    const co = await client();
    await createClosureCase(secretarial, { clientId: co.id, type: "WINDING_UP", applicationDate: "2026-12-01" });
    const made = await db.closureCase.findUniqueOrThrow({ where: { clientId: co.id } });

    expect(await moveClosureStage(senior, made.id, { fromStage: "RESOLUTION_CESSATION" })).toMatchObject({ ok: false });
    expect(await moveClosureStage(secretarial, made.id, { fromStage: "FINAL_ACCOUNTS_TAX_CLEARANCE" })).toMatchObject({ ok: false });
    // Final accounts and tax clearance are not Secretarial's part.
    expect(await moveClosureStage(secretarial, made.id, { fromStage: "RESOLUTION_CESSATION" })).toMatchObject({ ok: false });
    expect(await moveClosureStage(manager, made.id, { fromStage: "RESOLUTION_CESSATION", note: "Resolutions signed" })).toMatchObject({ ok: true });
    expect(await moveClosureStage(manager, made.id, { fromStage: "RESOLUTION_CESSATION" })).toMatchObject({ ok: false });
    for (const from of ["FINAL_ACCOUNTS_TAX_CLEARANCE", "SSM_LODGEMENT_OR_LIQUIDATOR", "GAZETTE_OR_ASSET_REALISATION"]) {
      expect(await moveClosureStage(manager, made.id, { fromStage: from })).toMatchObject({ ok: true });
    }
    expect((await db.closureCase.findUniqueOrThrow({ where: { id: made.id } })).stage).toBe("DISSOLVED_STRUCK_OFF");
    expect(await moveClosureStage(manager, made.id, { fromStage: "DISSOLVED_STRUCK_OFF" })).toMatchObject({ ok: false });
    expect(await db.closureUpdate.count({ where: { caseId: made.id } })).toBe(5);
  });

  it("gives the badge", async () => {
    const strike = await client();
    const plain = await client();
    await createClosureCase(manager, { clientId: strike.id, type: "STRIKE_OFF", applicationDate: "2026-12-01" });
    const badges = await closureBadges([strike.id, plain.id]);
    expect(badges.get(strike.id)).toEqual({ type: "STRIKE_OFF", stage: "RESOLUTION_CESSATION" });
    expect(badges.has(plain.id)).toBe(false);
  });

  it("withdraws a case before the company is gone, and can open it again", async () => {
    const co = await client();
    const never = await client();
    const input = { clientId: co.id, type: "STRIKE_OFF", applicationDate: "2026-12-01" };
    await createClosureCase(manager, input);
    const made = await db.closureCase.findUniqueOrThrow({ where: { clientId: co.id } });
    const active = () =>
      db.client.findMany({ where: { id: { in: [co.id, never.id] }, closureCase: { isNot: { withdrawnAt: null } } }, select: { id: true } });
    expect(await active()).toEqual([{ id: never.id }]);

    expect(await withdrawClosure(secretarial, made.id, "Client changed their mind")).toMatchObject({ ok: false });
    expect(await withdrawClosure(manager, made.id, " ")).toMatchObject({ ok: false });
    expect(await withdrawClosure(manager, made.id, "Client changed their mind")).toMatchObject({ ok: true });
    expect(await active()).toHaveLength(2);
    expect(await closureBadges([co.id])).toEqual(new Map());
    expect(await moveClosureStage(manager, made.id, { fromStage: "RESOLUTION_CESSATION" })).toMatchObject({ ok: false });

    expect(await createClosureCase(manager, input)).toMatchObject({ ok: true });
    expect(await db.closureCase.findUniqueOrThrow({ where: { clientId: co.id } })).toMatchObject({ id: made.id, withdrawnAt: null });
    await db.closureCase.update({ where: { id: made.id }, data: { stage: "DISSOLVED_STRUCK_OFF" } });
    expect(await withdrawClosure(manager, made.id, "Too late")).toMatchObject({ ok: false });
  });

  it("stops Form E jobs and CP204 reminders opening on their own", async () => {
    const closing = await client({ hasEmployees: "YES", formEService: "OURS" });
    const open = await client({ hasEmployees: "YES", formEService: "OURS" });
    await createClosureCase(manager, { clientId: closing.id, type: "STRIKE_OFF", applicationDate: "2026-12-01" });
    await openDueFormEJobs("2027-03-02");
    expect(await db.taxJob.count({ where: { clientId: closing.id, form: "FORM_E" } })).toBe(0);
    expect(await db.taxJob.count({ where: { clientId: open.id, form: "FORM_E" } })).toBe(1);

    const job = await db.taxJob.create({
      data: { clientId: closing.id, form: "CP204", periodEnd: new Date("2097-12-31T00:00:00Z"), createdById: partner.id },
    });
    await raiseRevisionReminders("2097-01-01");
    expect(await db.taxRevisionReminder.count({ where: { taxJobId: job.id } })).toBe(0);
  });

  it("asks for a tick when a bill is outstanding, then tells the Manager", async () => {
    const owing = await client({ paymentStatus: "UNPAID", managerId: manager.id });
    const input = { clientId: owing.id, type: "STRIKE_OFF", applicationDate: "2026-12-01" };
    expect(await createClosureCase(secretarial, input)).toMatchObject({ ok: false, fieldErrors: { confirmOutstanding: [expect.stringContaining("Unpaid")] } });
    expect(await db.closureCase.count({ where: { clientId: owing.id } })).toBe(0);
    expect(await createClosureCase(secretarial, input, { confirmOutstanding: true })).toMatchObject({ ok: true });
    const notices = await db.notification.findMany({ where: { clientId: owing.id, kind: "OUTSTANDING_BILL" } });
    expect(notices.map((row) => row.recipientId)).toEqual([manager.id]);
  });
});
