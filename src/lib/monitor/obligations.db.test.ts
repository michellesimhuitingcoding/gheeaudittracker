import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { EntityType, Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { engagementsFor } from "@/lib/monitor/engagement-service";
import { jobsToOpen } from "@/lib/jobs/to-open";
import { companiesToOpenFor } from "@/lib/jobs/to-open-service";
import { DEFAULT_SSM_RULES } from "@/lib/ssm/dates";

// The specific Monitor and Open Jobs scenarios from the independent review, built as real records.
const TODAY = "2026-12-21";
const tag = () => randomUUID().slice(0, 8);
let manager: { id: string; role: Role };
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

async function company(entityType: EntityType, services: ("AUDIT" | "TAX" | "SECRETARIAL")[], fye = { day: 31, month: 12 }) {
  return db.client.create({ data: { name: `OB Co ${tag()}`, entityType, fyeDay: fye.day, fyeMonth: fye.month, ownerId: manager.id, managerId: manager.id, services } });
}
async function period(clientId: string, end: string, start: string) {
  return db.financialPeriod.create({ data: { clientId, endsOn: d(end), startsOn: d(start), basis: "CREATED" } });
}
const item = async (client: { id: string; entityType: EntityType; services: string[]; fyeDay: number; fyeMonth: number }, key: string) =>
  (await engagementsFor([client], TODAY)).get(client.id)!.items.find((i) => i.key === key);

beforeAll(async () => {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `OB-${id}`, name: "OB Manager", email: `ob-${id}@example.com`, role: "MANAGER", passwordHash: "x" } });
  manager = { id: row.id, role: row.role };
});

describe("Monitor obligations (database)", () => {
  it("MBRS: a finished audit with no MBRS recorded is outstanding, not completed", async () => {
    const c = await company("SDN_BHD", ["AUDIT", "SECRETARIAL"]);
    const p = await period(c.id, "2025-12-31", "2025-01-01");
    const job = await db.auditJob.create({ data: { clientId: c.id, year: 2025, periodId: p.id, stage: "DESPATCH", createdById: manager.id } });
    expect(await item(c, "AUDIT")).toMatchObject({ status: "COMPLETED" });
    expect(await item(c, "MBRS")).toMatchObject({ status: "OUTSTANDING" });
    await db.auditJob.update({ where: { id: job.id }, data: { mbrsSubmittedAt: d("2026-08-01") } });
    expect(await item(c, "MBRS")).toMatchObject({ status: "COMPLETED" });
  });

  it("Missing latest Form B: an Enterprise with only last year's Form B shows the latest as not recorded", async () => {
    const c = await company("ENTERPRISE", ["TAX"]);
    const p = await period(c.id, "2024-12-31", "2024-01-01");
    await db.taxJob.create({ data: { clientId: c.id, form: "FORM_B", periodEnd: d("2024-12-31"), periodId: p.id, stage: "DONE", submittedOn: d("2025-06-20"), createdById: manager.id } });
    const main = await item(c, "MAIN_RETURN");
    expect(main).toMatchObject({ status: "NOT_RECORDED", label: "Form B" });
    expect(main!.detail).toContain("31/12/2025");
    // It is no longer hidden under "Other tax: none open".
    expect(await item(c, "OTHER_TAX")).toBeUndefined();
    expect((await engagementsFor([c], TODAY)).get(c.id)!.overall).toBe("NOT_RECORDED");
  });

  it("Form C versus MITRS: a filed Form C is not an open return; MITRS is the outstanding step", async () => {
    const c = await company("SDN_BHD", ["TAX"]);
    const p = await period(c.id, "2025-12-31", "2025-01-01");
    const job = await db.taxJob.create({ data: { clientId: c.id, form: "FORM_C", periodEnd: d("2025-12-31"), periodId: p.id, stage: "FILED", submittedOn: d("2026-07-20"), createdById: manager.id } });
    expect(await item(c, "FORM_C")).toMatchObject({ status: "COMPLETED" });
    expect(await item(c, "MITRS")).toMatchObject({ status: "OUTSTANDING", detail: "1 submission to record" });
    await db.taxJob.update({ where: { id: job.id }, data: { stage: "PREPARING", submittedOn: null } });
    expect(await item(c, "FORM_C")).toMatchObject({ status: "OUTSTANDING", detail: "1 return not yet filed" });
    expect(await item(c, "MITRS")).toMatchObject({ status: "OUTSTANDING", detail: "1 waiting for the return to be filed" });
  });

  it("Same-year tax obligation: a second period ending in the same calendar year is still listed to open", async () => {
    // Year end changed from 30/06 to 31/12: the 30/06/2026 Form B exists, the 31/12/2026 one does not.
    const c = await company("ENTERPRISE", ["TAX"], { day: 31, month: 12 });
    const p = await period(c.id, "2026-06-30", "2025-07-01");
    await db.taxJob.create({ data: { clientId: c.id, form: "FORM_B", periodEnd: d("2026-06-30"), periodId: p.id, createdById: manager.id } });
    const companies = (await companiesToOpenFor({ id: manager.id, role: "MANAGER" })).filter((row) => row.id === c.id);
    const rows = jobsToOpen(companies.map((row) => ({ ...row, auditJobs: [] })), "2027-01-05", { ...DEFAULT_SSM_RULES, openJobsMonthsAhead: 6 });
    expect(rows.map((row) => row.yearEnd)).toContain("2026-12-31");
    expect(rows.filter((row) => row.form === "FORM_B").map((row) => row.yearEnd)).not.toContain("2026-06-30");
  });

  it("Urgency: an older open audit is counted even when a newer one exists, and past its date it is listed to verify", async () => {
    const c = await company("SDN_BHD", ["AUDIT", "TAX"]);
    const p24 = await period(c.id, "2024-12-31", "2024-01-01");
    const p25 = await period(c.id, "2025-12-31", "2025-01-01");
    await db.auditJob.create({ data: { clientId: c.id, year: 2024, periodId: p24.id, stage: "IN_PROGRESS", createdById: manager.id } });
    await db.auditJob.create({ data: { clientId: c.id, year: 2025, periodId: p25.id, stage: "IN_PROGRESS", createdById: manager.id } });
    const row = (await engagementsFor([c], TODAY)).get(c.id)!;
    // FY2024 accounts were due 30/07/2025 (6 months plus 30 days). An older year with no lodgement recorded is to be
    // verified, not assumed overdue. FY2025 is the latest ended period and still being audited: confirmed overdue.
    expect(row.backlog).toEqual([{ label: "Audit FYE 31/12/2024", overdue: false }]);
    expect(row.verify).toEqual(["Audit FYE 31/12/2024"]);
  });

  it("After filing: MBRS after a complete audit and MITRS after a filed Form C are listed separately", async () => {
    const c = await company("SDN_BHD", ["AUDIT", "TAX", "SECRETARIAL"]);
    const p = await period(c.id, "2025-12-31", "2025-01-01");
    await db.auditJob.create({ data: { clientId: c.id, year: 2025, periodId: p.id, stage: "DESPATCH", createdById: manager.id } });
    await db.taxJob.create({ data: { clientId: c.id, form: "FORM_C", periodEnd: d("2025-12-31"), periodId: p.id, stage: "FILED", submittedOn: d("2026-07-20"), createdById: manager.id } });
    const row = (await engagementsFor([c], TODAY)).get(c.id)!;
    expect(row.afterFiling).toEqual(["MBRS outstanding after audit completion (FYE 31/12/2025)", "MITRS outstanding after Form C filing (31/12/2025)"]);
    expect(row.backlog).toEqual([]);
  });

  it("Period facts: a finished period, an older unfinished one and an unopened 31/12/2026 stay separate and are not double counted", async () => {
    const c = await company("SDN_BHD", ["AUDIT", "TAX", "SECRETARIAL"], { day: 31, month: 12 });
    const p24 = await period(c.id, "2024-06-30", "2023-07-01");
    const p25 = await period(c.id, "2025-12-31", "2025-01-01");
    await period(c.id, "2026-12-31", "2026-01-01");
    await db.auditJob.create({ data: { clientId: c.id, year: 2024, periodId: p24.id, stage: "IN_PROGRESS", createdById: manager.id } });
    const done = await db.auditJob.create({ data: { clientId: c.id, year: 2025, periodId: p25.id, stage: "DESPATCH", archivedAt: d("2026-09-01"), reportAcknowledgedAt: d("2026-08-01"), createdById: manager.id } });
    await db.taxJob.create({ data: { clientId: c.id, form: "FORM_C", periodEnd: d("2025-12-31"), periodId: p25.id, stage: "FILED", submittedOn: d("2026-07-20"), createdById: manager.id } });
    const facts = (await engagementsFor([c], TODAY)).get(c.id)!.periodFacts;
    expect(facts.audits).toHaveLength(2);
    expect(facts.audits.find((a) => a.periodEnd === "2025-12-31")).toMatchObject({ open: false, archived: true, reportAcknowledged: true, mbrsDone: false });
    expect(facts.audits.find((a) => a.periodEnd === "2024-06-30")).toMatchObject({ open: true, archived: false });
    expect(facts.taxes).toEqual([{ form: "FORM_C", periodEnd: "2025-12-31", open: expect.any(Boolean), filed: true, mitrsDone: false }]);
    // 31/12/2026 has not ended yet, so it is not "not opened"; it is planned and listed only once it has ended.
    expect(facts.unopened.map((u) => u.end)).not.toContain("2026-12-31");
    expect(facts.unopened.map((u) => u.end)).not.toContain("2025-12-31");
    expect(done.id).toBeTruthy();
  });

  it("Period facts: a period that has ended with no job is listed as not opened for each applicable service", async () => {
    const c = await company("SDN_BHD", ["AUDIT", "TAX"]);
    const p = await period(c.id, "2025-12-31", "2025-01-01");
    await db.auditJob.create({ data: { clientId: c.id, year: 2025, periodId: p.id, stage: "IN_PROGRESS", createdById: manager.id } });
    await period(c.id, "2026-06-30", "2026-01-01");
    const facts = (await engagementsFor([c], TODAY)).get(c.id)!.periodFacts;
    // 2025 has an audit but no return opened (tax only); 2026-06-30 has neither.
    expect(facts.unopened).toEqual([{ end: "2025-12-31", audit: false, tax: true }, { end: "2026-06-30", audit: true, tax: true }]);
  });
});
