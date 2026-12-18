import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { waitingOnMe } from "@/lib/home/waiting";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, partner: Person, senior: Person, junior: Person, outsider: Person, printer: Person, biller: Person;
const run = tag(); // this run's clients only, so rows left by earlier runs do not count

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({ data: { staffId: `W-${id}`, name, email: `w-${id}@example.com`, role, passwordHash: "x" } });
  return { id: member.id, role };
}

beforeAll(async () => {
  manager = await staff("MANAGER", "Wait Manager");
  partner = await staff("PARTNER", "Wait Partner");
  senior = await staff("SENIOR_1", "Wait Senior");
  junior = await staff("JUNIOR_1", "Wait Junior");
  outsider = await staff("SENIOR_1", "Wait Outsider");
  printer = await staff("AUDIT_ADMIN_ASSISTANT", "Wait Printer");
  biller = await staff("ADMIN", "Wait Biller");
  const client = await db.client.create({
    data: { name: `Wait Co ${run}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id, services: ["AUDIT", "TAX"], assignedStaff: { create: [{ staffId: junior.id }] } },
  });
  await db.auditJob.create({ data: { clientId: client.id, year: 2025, stage: "IN_PROGRESS", createdById: manager.id } });
  await db.auditJob.create({ data: { clientId: client.id, year: 2026, stage: "MANAGER_REVIEW", createdById: manager.id } });
  await db.taxJob.create({ data: { clientId: client.id, form: "FORM_C", periodEnd: new Date("2026-12-31"), stage: "PARTNER_REVIEW", createdById: manager.id } });
  const ent = await db.client.create({
    data: { name: `Wait Ent ${run}`, entityType: "ENTERPRISE", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id, services: ["TAX"] },
  });
  await db.taxJob.create({ data: { clientId: ent.id, form: "FORM_B", periodEnd: new Date("2026-12-31"), stage: "PRINTING", createdById: manager.id } });
});

const mine = async (person: Person) => (await waitingOnMe(person)).filter((item) => item.clientName.endsWith(run));

describe("waitingOnMe (Home page list)", () => {
  it("lists a job only for the person whose turn it is", async () => {
    expect((await mine(manager)).map((item) => item.what)).toEqual(["Audit FY 2026"]);
    expect((await mine(partner)).map((item) => item.what)).toEqual(["Form C 2026"]);
    expect(await mine(outsider)).toEqual([]);
  });

  it("gives work at a staff stage to the person in charge and to the assigned Junior, not to others", async () => {
    expect((await mine(senior)).map((item) => item.what)).toEqual(["Audit FY 2025"]);
    expect((await mine(junior)).map((item) => item.what)).toEqual(["Audit FY 2025"]);
  });

  it("gives printing to Audit Admin and billing to Admin at the same time, whichever client", async () => {
    expect((await mine(printer)).map((item) => item.stage)).toEqual(["Printing and billing"]);
    expect((await mine(biller)).map((item) => item.stage)).toEqual(["Printing and billing"]);
    expect(await mine(senior)).not.toContainEqual(expect.objectContaining({ stage: "Printing and billing" }));
  });

  it("drops a job from the list of the person whose closing step is already done", async () => {
    const done = await db.client.create({
      data: { name: `Wait Done ${run}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id, services: ["AUDIT"] },
    });
    await db.auditJob.create({ data: { clientId: done.id, year: 2026, stage: "PRINTING", printedAt: new Date("2026-12-10"), xbrlGeneratedAt: new Date("2026-12-10"), createdById: manager.id } });
    expect((await mine(printer)).filter((item) => item.clientName.startsWith("Wait Done"))).toEqual([]);
    expect((await mine(biller)).filter((item) => item.clientName.startsWith("Wait Done")).map((item) => item.what)).toEqual(["Audit FY 2026"]);
  });

  it("gives Secretarial the printed reports still to acknowledge or submit for MBRS, even after the audit is complete", async () => {
    const secretary = await staff("SECRETARIAL", "Wait Secretarial");
    const co = await db.client.create({
      data: { name: `Wait Sec ${run}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id, services: ["AUDIT", "SECRETARIAL"] },
    });
    const printed = new Date("2026-12-01");
    // Not printed yet: not Secretarial's turn.
    await db.auditJob.create({ data: { clientId: co.id, year: 2022, stage: "PRINTING", createdById: manager.id } });
    // Printed, nothing recorded; printed and complete with only the MBRS to do; fully recorded.
    await db.auditJob.create({ data: { clientId: co.id, year: 2023, stage: "PRINTING", printedAt: printed, xbrlGeneratedAt: printed, createdById: manager.id } });
    await db.auditJob.create({ data: { clientId: co.id, year: 2024, stage: "DESPATCH", printedAt: printed, xbrlGeneratedAt: printed, billedAt: printed, reportAcknowledgedAt: printed, createdById: manager.id } });
    await db.auditJob.create({ data: { clientId: co.id, year: 2025, stage: "DESPATCH", printedAt: printed, xbrlGeneratedAt: printed, billedAt: printed, reportAcknowledgedAt: printed, mbrsSubmittedAt: printed, createdById: manager.id } });
    const list = (await mine(secretary)).filter((item) => item.clientName.startsWith("Wait Sec")).map((item) => [item.what, item.stage]).sort();
    expect(list).toEqual([
      ["Audit FY 2023", "Acknowledge the report and XBRL; Submit the MBRS"],
      ["Audit FY 2024", "Submit the MBRS"],
    ]);
    // A company whose secretarial work is with another firm is not Secretarial's to do.
    const other = await db.client.create({
      data: { name: `Wait Sec Other ${run}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id, services: ["AUDIT"] },
    });
    await db.auditJob.create({ data: { clientId: other.id, year: 2023, stage: "PRINTING", printedAt: printed, xbrlGeneratedAt: printed, createdById: manager.id } });
    expect((await mine(secretary)).filter((item) => item.clientName.startsWith("Wait Sec Other"))).toEqual([]);
    // Others never get these.
    expect((await mine(manager)).filter((item) => item.what === "Audit FY 2024")).toEqual([]);
    expect((await mine(biller)).filter((item) => item.what === "Audit FY 2024")).toEqual([]);
  });
});
