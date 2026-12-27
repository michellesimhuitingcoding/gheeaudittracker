import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { saveLodgement } from "@/lib/lodgement/service";
import { statutoryOverdue } from "@/lib/home/statutory";

const tag = () => Math.random().toString(36).slice(2, 8);
const person = (role: "SENIOR_1" | "JUNIOR_1" | "SECRETARIAL" | "PARTNER") =>
  db.staff.create({ data: { staffId: `L-${tag()}`, name: `Lodge ${role} ${tag()}`, email: `l-${tag()}@test.local`, role, passwordHash: "x" } });

afterAll(() => db.$disconnect());

describe("historical lodgement (database)", () => {
  it("is recorded by the MBRS people only, once per period, with a correction log, and changes nothing on the job", async () => {
    const [senior, outsider, secretary] = [await person("SENIOR_1"), await person("JUNIOR_1"), await person("SECRETARIAL")];
    const client = await db.client.create({ data: { name: `Lodge Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, seniorId: senior.id, services: ["AUDIT"] } });
    const period = await db.financialPeriod.create({ data: { clientId: client.id, endsOn: new Date("2023-12-31T00:00:00Z"), basis: "DERIVED" } });
    const job = await db.auditJob.create({ data: { clientId: client.id, year: 2023, periodId: period.id, stage: "DESPATCH", createdById: senior.id } });
    const input = { mode: "record", periodId: period.id, lodgedOn: "2024-07-15", ssmReference: "SSM-001", evidence: "Client file A" };
    const mine = () => statutoryOverdue(senior).then((rows) => rows.filter((row) => row.client === client.name));

    // A completed audit does not hide the lodgement: it is listed to be checked.
    expect(await mine()).toMatchObject([{ verify: true }]);
    // Secretarial is with another firm here, so the client's team records it, as for the MBRS date.
    expect((await saveLodgement(secretary, client.id, input)).ok).toBe(false);
    expect((await saveLodgement(outsider, client.id, input)).ok).toBe(false);
    expect((await saveLodgement(senior, client.id, { ...input, lodgedOn: "2023-01-01" })).ok).toBe(false);
    expect((await saveLodgement(senior, client.id, { ...input, evidence: "" })).ok).toBe(false);
    expect((await saveLodgement(senior, client.id, input)).ok).toBe(true);
    expect((await saveLodgement(senior, client.id, input)).ok).toBe(false);
    expect(await mine()).toEqual([]);

    const after = await db.auditJob.findUniqueOrThrow({ where: { id: job.id } });
    expect([after.stage, after.mbrsSubmittedAt, after.reportAcknowledgedAt, after.xbrlGeneratedAt, after.billedAt]).toEqual(["DESPATCH", null, null, null, null]);

    expect((await saveLodgement(senior, client.id, { ...input, mode: "correct", ssmReference: "SSM-002" })).ok).toBe(false);
    expect((await saveLodgement(senior, client.id, { ...input, mode: "correct", ssmReference: "SSM-002", reason: "Typing error" })).ok).toBe(true);
    expect((await saveLodgement(senior, client.id, { ...input, mode: "withdraw", reason: "Wrong year" })).ok).toBe(true);
    expect(await mine()).toHaveLength(1);
    const record = await db.historicalLodgement.findUniqueOrThrow({ where: { periodId: period.id } });
    const log = await db.auditLog.findMany({ where: { entityId: record.id }, orderBy: { at: "asc" } });
    expect(log.map((row) => row.action)).toEqual(["LODGEMENT_RECORDED", "LODGEMENT_CORRECTED", "LODGEMENT_WITHDRAWN"]);
    expect(JSON.stringify(log[1].changes)).toContain("SSM-001");
  });
});
