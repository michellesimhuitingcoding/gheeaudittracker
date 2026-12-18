import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { dataQualityReport } from "./service";

describe("data check report (database)", () => {
  it("lists staff with no rate, companies with no TIN, open jobs with no PIC and duplicate names", async () => {
    const tag = randomUUID().slice(0, 6);
    const mgr = await db.staff.create({ data: { staffId: `DQ-${tag}`, name: `DQ Manager ${tag}`, email: `dq-${tag}@example.com`, role: "MANAGER", passwordHash: "x" } });
    const make = (name: string) =>
      db.client.create({ data: { name, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, services: ["AUDIT"], ownerId: mgr.id, managerId: mgr.id } });
    const one = await make(`Zebra ${tag} Sdn Bhd`);
    const two = await make(`ZEBRA ${tag} SDN. BHD.`);
    await db.auditJob.create({ data: { clientId: one.id, year: 2026, stage: "IN_PROGRESS", createdById: mgr.id } });

    const report = await dataQualityReport();
    expect(report.noRate.map((row) => row.id)).toContain(mgr.id);
    expect(report.noTin.map((row) => row.id)).toEqual(expect.arrayContaining([one.id, two.id]));
    expect(report.openNoPic.map((row) => row.client.id)).toContain(one.id);
    // Audit only, with no secretarial firm named: Audit Administrative are asked to record it.
    expect(report.noSecretarialFirm.map((row) => row.id)).toEqual(expect.arrayContaining([one.id, two.id]));
    expect(report.duplicates.some((group) => group.map((row) => row.id).sort().join() === [one.id, two.id].sort().join())).toBe(true);

    await db.client.update({ where: { id: one.id }, data: { seniorId: mgr.id, tin: `TIN-${tag}` } });
    await db.staff.update({ where: { id: mgr.id }, data: { hourlyRate: 50 } });
    const after = await dataQualityReport();
    expect(after.noRate.map((row) => row.id)).not.toContain(mgr.id);
    expect(after.openNoPic.map((row) => row.client.id)).not.toContain(one.id);
    expect(after.noTin.map((row) => row.id)).not.toContain(one.id);
    await db.client.update({ where: { id: one.id }, data: { secretarialFirm: "Other Firm" } });
    expect((await dataQualityReport()).noSecretarialFirm.map((row) => row.id)).not.toContain(one.id);
  });
});
