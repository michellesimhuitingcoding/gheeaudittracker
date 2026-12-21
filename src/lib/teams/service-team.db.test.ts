import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { createClient } from "@/lib/clients/service";
import { clientListFilter } from "@/lib/clients/permissions";
import { createAuditJob } from "@/lib/jobs/service";
import { scopeJob } from "@/lib/periods/on-job";
import { createTaxJob } from "@/lib/tax/service";
import { loadCapacity } from "@/lib/planning/capacity-service";
import { applyServiceTeamToPage, returnToSharedTeam, serviceTeamInForce, serviceTeamsOverview, setServiceTeam } from "@/lib/teams/service-team";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let partner: Person, partner2: Person, mgr: Person, mgr2: Person, mgr3: Person, picA: Person, picT: Person, jr: Person, intake: Person, admin: Person;
async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `ST-${id}`, name: `${name} ${id}`, email: `st-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
const input = (clientId: string, over: Record<string, unknown> = {}) => ({ clientId, service: "TAX" as const, effectiveFrom: "2025-01-01", reason: "Client request", partnerId: partner2.id, managerId: mgr2.id, jointManagerIds: [] as string[], seniorId: picT.id, assignedStaffIds: [] as string[], includesOpenJobs: false, ...over });
async function company() {
  const made = await createClient(intake, { name: `ST Co ${tag()}`, entityType: "SDN_BHD", regNo: `ST${tag()}`, tin: "", fyeDay: "31", fyeMonth: "12", ownerId: mgr.id, managerId: mgr.id, partnerId: partner.id, seniorId: picA.id, assignedStaffIds: [jr.id], services: ["AUDIT", "TAX"], dormant: false, status: "ACTIVE", prepareFormEA: false, auditFirmId: "audit_firm_internal", signingPartnerIds: [partner.id] });
  expect(made).toMatchObject({ ok: true });
  return made.clientId!;
}
const load = (where: object) => ({ include: { client: { include: { assignedStaff: true, jointManagers: true } } }, where } as const);

beforeAll(async () => {
  partner = await staff("PARTNER", "ST Partner"); partner2 = await staff("PARTNER", "ST Tax Partner");
  mgr = await staff("MANAGER", "ST Manager"); mgr2 = await staff("MANAGER", "ST Tax Manager"); mgr3 = await staff("SENIOR_MANAGER", "ST Joint");
  picA = await staff("SENIOR_1", "ST Audit PIC"); picT = await staff("SENIOR_2", "ST Tax PIC"); jr = await staff("JUNIOR_1", "ST Junior");
  intake = await staff("AUDIT_ADMIN_ASSISTANT", "ST Intake"); admin = await staff("MASTER_ADMIN", "ST Master");
});

describe("optional separate Audit and Tax teams (PL-06, database)", { timeout: 60000 }, () => {
  it("shared team is the default: no record, no overlay, no change", async () => {
    const id = await company();
    expect(await createAuditJob(mgr, id, { year: 2025 })).toMatchObject({ ok: true });
    const job = await db.auditJob.findFirstOrThrow(load({ clientId: id }));
    await scopeJob(db as never, job);
    expect(job.client.seniorId).toBe(picA.id);
    expect((await serviceTeamsOverview(id)).per).toEqual({ AUDIT: null, TAX: null });
  });

  it("only a Partner or Master Admin can set it; Managers, admin staff and others are refused and nothing is written", async () => {
    const id = await company();
    for (const who of [mgr, intake, picA, jr]) expect(await setServiceTeam(who, input(id))).toMatchObject({ ok: false });
    expect(await db.serviceTeam.count({ where: { clientId: id } })).toBe(0);
    expect(await db.auditLog.count({ where: { entityId: id, action: "SERVICE_TEAM_SET" } })).toBe(0);
  });

  it("validates people and limits: reason, active staff, Manager roles, one primary plus two joint, no overlap", async () => {
    const id = await company();
    expect(await setServiceTeam(partner, input(id, { reason: " " }))).toMatchObject({ ok: false });
    expect(await setServiceTeam(partner, input(id, { managerId: picA.id }))).toMatchObject({ ok: false });
    expect(await setServiceTeam(partner, input(id, { jointManagerIds: [mgr.id, mgr3.id, mgr2.id] }))).toMatchObject({ ok: false });
    expect(await setServiceTeam(partner, input(id, { jointManagerIds: [mgr2.id] }))).toMatchObject({ ok: false });
    expect(await setServiceTeam(partner, input(id, { partnerId: mgr.id }))).toMatchObject({ ok: false });
    expect(await setServiceTeam(partner, input(id, { effectiveFrom: "x" }))).toMatchObject({ ok: false });
    expect(await db.serviceTeam.count({ where: { clientId: id } })).toBe(0);
  });

  it("separate Tax team: Tax job reads the Tax team, Audit job keeps the shared team, history and audit are written", async () => {
    const id = await company();
    expect(await createTaxJob(mgr, id, { form: "FORM_C", year: 2025 })).toMatchObject({ ok: true });
    expect(await createAuditJob(mgr, id, { year: 2025 })).toMatchObject({ ok: true });
    expect(await setServiceTeam(admin, input(id, { assignedStaffIds: [jr.id] }))).toMatchObject({ ok: true });
    const audit = await db.auditJob.findFirstOrThrow(load({ clientId: id })); await scopeJob(db as never, audit);
    const tax = await db.taxJob.findFirstOrThrow(load({ clientId: id })); await scopeJob(db as never, tax);
    expect(audit.client.seniorId).toBe(picA.id);
    expect(audit.client.managerId).toBe(mgr.id);
    expect(tax.client.seniorId).toBe(picT.id);
    expect(tax.client.managerId).toBe(mgr2.id);
    expect(tax.client.assignedStaff.map((r) => r.staffId)).toEqual([jr.id]);
    expect(await db.auditLog.count({ where: { entityId: id, action: "SERVICE_TEAM_SET" } })).toBe(1);
    const o = await serviceTeamsOverview(id);
    expect(o.per.AUDIT).toBeNull(); expect(o.per.TAX?.manager).toContain("ST Tax Manager");
    // The client's standing (shared) team is untouched.
    expect((await db.client.findUniqueOrThrow({ where: { id } })).seniorId).toBe(picA.id);
  });

  it("a separate-team Manager and PIC can see the company; a shared-team member keeps seeing it; nobody else does", async () => {
    const id = await company();
    await setServiceTeam(partner, input(id));
    const sees = async (p: Person) => (await db.client.count({ where: { AND: [{ id }, clientListFilter({ id: p.id, role: p.role } as never)!] } })) === 1;
    expect(await sees(mgr2)).toBe(true);
    expect(await sees(picT)).toBe(true);
    expect(await sees(mgr)).toBe(true);
    expect(await sees(picA)).toBe(true);
    expect(await sees(mgr3)).toBe(false);
  });

  it("a team dated in the future does not touch jobs of earlier periods; one covering open jobs does; returning to shared works and is kept as history", async () => {
    const id = await company();
    expect(await createTaxJob(mgr, id, { form: "FORM_C", year: 2025 })).toMatchObject({ ok: true });
    await setServiceTeam(partner, input(id, { effectiveFrom: "2027-01-01" }));
    const period = (await db.financialPeriod.findFirstOrThrow({ where: { clientId: id } }));
    expect(await serviceTeamInForce(db, id, "TAX", new Date("2025-01-01T00:00:00Z"), new Date("2026-12-21T00:00:00Z"))).toBeNull();
    expect(await serviceTeamInForce(db, id, "TAX", new Date("2027-01-01T00:00:00Z"))).not.toBeNull();
    const tax = await db.taxJob.findFirstOrThrow(load({ clientId: id })); await scopeJob(db as never, tax);
    expect(tax.client.seniorId).toBe(picA.id);
    expect(period.endsOn.toISOString().slice(0, 10)).toBe("2025-12-31");
    await setServiceTeam(partner, input(id, { effectiveFrom: "2026-06-01", includesOpenJobs: true, seniorId: picT.id }));
    const tax2 = await db.taxJob.findFirstOrThrow(load({ clientId: id })); await scopeJob(db as never, tax2);
    expect(tax2.client.seniorId).toBe(picT.id);
    expect(await returnToSharedTeam(mgr, id, "TAX", "2026-12-01", "Back")).toMatchObject({ ok: false });
    expect(await returnToSharedTeam(partner, id, "TAX", "2026-12-21", "Back to shared")).toMatchObject({ ok: true });
    const tax3 = await db.taxJob.findFirstOrThrow(load({ clientId: id })); await scopeJob(db as never, tax3);
    expect(tax3.client.seniorId).toBe(picA.id);
    expect((await serviceTeamsOverview(id)).history).toHaveLength(3);
  });

  it("capacity: the Tax job counts for the Tax team's people, the Audit job for the shared team's", async () => {
    const sharedPic = await staff("SENIOR_1", "ST Cap Shared"); const taxPic = await staff("SENIOR_2", "ST Cap Tax");
    const made = await createClient(intake, { name: `ST Cap ${tag()}`, entityType: "SDN_BHD", regNo: `SC${tag()}`, tin: "", fyeDay: "31", fyeMonth: "12", ownerId: mgr.id, managerId: mgr.id, partnerId: partner.id, seniorId: sharedPic.id, assignedStaffIds: [], services: ["AUDIT", "TAX"], dormant: false, status: "ACTIVE", prepareFormEA: false, auditFirmId: "audit_firm_internal", signingPartnerIds: [partner.id] });
    const id = made.clientId!;
    expect(await createTaxJob(mgr, id, { form: "FORM_C", year: 2025 })).toMatchObject({ ok: true });
    expect(await createAuditJob(mgr, id, { year: 2025 })).toMatchObject({ ok: true });
    await setServiceTeam(partner, input(id, { seniorId: taxPic.id }));
    const cap = await loadCapacity();
    const row = (pid: string) => cap.rows.find((r) => r.id === pid)!;
    expect([row(taxPic.id).taxJobs, row(taxPic.id).auditJobs]).toEqual([1, 0]);
    expect([row(sharedPic.id).auditJobs, row(sharedPic.id).taxJobs]).toEqual([1, 0]);
  });

  it("job pages read the same service team as the actions, names included (MITRS button shown to the Tax PIC, not the Audit PIC)", async () => {
    const id = await company();
    expect(await createTaxJob(mgr, id, { form: "FORM_C", year: 2025 })).toMatchObject({ ok: true });
    expect(await setServiceTeam(admin, input(id, { assignedStaffIds: [jr.id] }))).toMatchObject({ ok: true });
    const page = { include: { client: { include: { assignedStaff: { include: { staff: { select: { name: true } } } }, jointManagers: { include: { staff: { select: { name: true } } } }, manager: { select: { name: true } }, senior: { select: { name: true } } } } }, where: { clientId: id } } as const;
    const tax = await db.taxJob.findFirstOrThrow(page);
    await applyServiceTeamToPage(tax as never, "TAX");
    expect(tax.client.seniorId).toBe(picT.id);
    expect(tax.client.managerId).toBe(mgr2.id);
    expect(tax.client.senior?.name).toContain("ST Tax PIC");
    expect(tax.client.manager?.name).toContain("ST Tax Manager");
    expect(tax.client.assignedStaff.map((a) => a.staffId)).toEqual([jr.id]);
    expect(tax.client.assignedStaff[0].staff.name).toContain("ST Junior");
    const { canRecordMitrs } = await import("@/lib/jobs/completion");
    expect(canRecordMitrs(picT, tax.client as never)).toBe(true);
    expect(canRecordMitrs(picA, tax.client as never)).toBe(false);
  });
});
