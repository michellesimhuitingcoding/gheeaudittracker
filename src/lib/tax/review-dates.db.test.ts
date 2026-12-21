import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { canConfirmPeriod, confirmPeriod } from "@/lib/periods/service";
import { cp204DatesToReview } from "@/lib/tax/review-dates";
import { confirmBasisPeriod, createTaxJob } from "@/lib/tax/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, ownPartner: Person, signing: Person, otherPartner: Person, senior: Person, masterAdmin: Person;
async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `RD-${id}`, name, email: `rd-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
const company = async () => {
  const client = await db.client.create({ data: { name: `RD Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, partnerId: ownPartner.id, seniorId: senior.id, services: ["TAX"] } });
  await db.clientSigningPartner.create({ data: { clientId: client.id, partnerId: signing.id } });
  return client;
};
beforeAll(async () => {
  manager = await staff("MANAGER", "RD Manager");
  ownPartner = await staff("PARTNER", "RD Own Partner");
  signing = await staff("PARTNER", "RD Signing Partner");
  otherPartner = await staff("PARTNER", "RD Watching Partner");
  senior = await staff("SENIOR_1", "RD Senior");
  masterAdmin = await staff("MASTER_ADMIN", "RD Master");
});

describe("financial-period and basis permissions (database)", () => {
  it("lets only the company's own people confirm a period or a basis period; a Partner who only watches the firm cannot", async () => {
    const co = await company();
    expect(await createTaxJob(manager, co.id, { form: "CP204", year: 2026, periodEnd: "2026-12-31" })).toMatchObject({ ok: true });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: co.id, form: "CP204" } });
    const periodId = job.periodId!;
    for (const who of [manager, ownPartner, signing, masterAdmin]) expect(await canConfirmPeriod(who, co.id), who.role).toBe(true);
    for (const who of [otherPartner, senior]) expect(await canConfirmPeriod(who, co.id)).toBe(false);
    expect(await confirmPeriod(otherPartner, periodId)).toMatchObject({ ok: false });
    expect(await confirmBasisPeriod(otherPartner, job.id, { note: "Watching only", start: "2026-03-01", end: "2026-12-31" })).toMatchObject({ ok: false });
    expect(await confirmBasisPeriod(signing, job.id, { note: "Signing partner checked", start: "2026-03-01", end: "2026-12-31" })).toMatchObject({ ok: true });
  });
});

describe("CP204 dates to review (database)", () => {
  it("lists jobs stored with the earlier calculation, says whether a date was set by hand, and changes nothing", async () => {
    const co = await company();
    expect(await createTaxJob(manager, co.id, { form: "CP204", year: 2026, periodEnd: "2026-12-31" })).toMatchObject({ ok: true });
    expect(await createTaxJob(manager, co.id, { form: "CP204B", year: 2026, periodEnd: "2026-09-30" })).toMatchObject({ ok: true });
    const mine = async () => (await cp204DatesToReview()).filter((row) => row.clientId === co.id);
    const fresh = await mine();
    expect(fresh, JSON.stringify(fresh)).toEqual([]);
    // A job stored before the correction: the old date was one day later.
    const cp = await db.taxJob.findFirstOrThrow({ where: { clientId: co.id, form: "CP204" } });
    await db.taxJob.update({ where: { id: cp.id }, data: { calculatedDueDate: new Date("2025-12-02T00:00:00Z"), dueDate: new Date("2025-12-02T00:00:00Z") } });
    const cpb = await db.taxJob.findFirstOrThrow({ where: { clientId: co.id, form: "CP204B" } });
    await db.taxJob.update({ where: { id: cpb.id }, data: { calculatedDueDate: new Date("2026-08-31T00:00:00Z"), dueDateEditedAt: new Date() } });
    const rows = await mine();
    expect(rows.sort((x, y) => x.form.localeCompare(y.form)).map((row) => [row.form, row.stored, row.expected, row.setByHand])).toEqual([
      ["CP204", "2025-12-02", "2025-12-01", false],
      ["CP204B", "2026-08-31", "2026-08-30", true],
    ]);
    // Listing is read-only.
    const after = await db.taxJob.findUniqueOrThrow({ where: { id: cp.id } });
    expect(after.calculatedDueDate?.toISOString().slice(0, 10)).toBe("2025-12-02");
  });
});

describe("a departed person in charge (database)", () => {
  it("is listed in the data check so the job is handed over", async () => {
    const { dataQualityReport } = await import("@/lib/data-quality/service");
    const leaver = await staff("SENIOR_2", "RD Leaver");
    const client = await db.client.create({ data: { name: `RD Leaver Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, partnerId: ownPartner.id, seniorId: leaver.id, services: ["AUDIT"] } });
    await db.auditJob.create({ data: { clientId: client.id, year: 2026, stage: "IN_PROGRESS", createdById: manager.id } });
    expect((await dataQualityReport()).openNoPic.some((row) => row.client.id === client.id)).toBe(false);
    await db.staff.update({ where: { id: leaver.id }, data: { active: false } });
    expect((await dataQualityReport()).openNoPic.some((row) => row.client.id === client.id)).toBe(true);
  });
});
