import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { createClient } from "@/lib/clients/service";
import { createAuditJob } from "@/lib/jobs/service";
import { createTaxJob } from "@/lib/tax/service";
import { overtimeSummary, recordOtClaimCheck } from "@/lib/timesheet/overtime";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, partner: Person, intake: Person, junior: Person, junior2: Person, secretarial: Person;
async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `OT-${id}`, name: `${name} ${id}`, email: `ot-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
let auditJobId = "", taxJobId = "";
beforeAll(async () => {
  manager = await staff("MANAGER", "OT Manager");
  partner = await staff("PARTNER", "OT Partner");
  intake = await staff("AUDIT_ADMIN_ASSISTANT", "OT Intake");
  junior = await staff("JUNIOR_1", "OT Junior");
  junior2 = await staff("JUNIOR_1", "OT Junior Two");
  secretarial = await staff("SECRETARIAL", "OT Secretarial");
  const made = await createClient(intake, { name: `OT Co ${tag()}`, entityType: "SDN_BHD", regNo: `OT${tag()}`, tin: "", fyeDay: "31", fyeMonth: "12", ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: junior.id, assignedStaffIds: [], services: ["AUDIT", "TAX"], dormant: false, status: "ACTIVE", prepareFormEA: false, auditFirmId: "audit_firm_internal", signingPartnerIds: [partner.id] });
  const id = made.clientId!;
  await createAuditJob(manager, id, { year: 2026, team: { seniorId: junior.id, assignedStaffIds: [] } });
  await createTaxJob(manager, id, { form: "CP204", year: 2027, periodEnd: "2027-12-31" });
  auditJobId = (await db.auditJob.findFirstOrThrow({ where: { clientId: id } })).id;
  taxJobId = (await db.taxJob.findFirstOrThrow({ where: { clientId: id } })).id;
});
const entry = (jobId: string | null, taxId: string | null, date: string, hours: number) =>
  db.timesheetEntry.create({ data: { staffId: junior.id, jobId, taxJobId: taxId, date: new Date(`${date}T00:00:00Z`), hours, category: "OT", note: "OT work" } });

describe("monthly overtime check (database)", { timeout: 60000 }, () => {
  it("FI-04: Audit 2.5 h + Tax 1 h = 3.5 h; the Manager's check matches 3.5 and shows +0.5 for a claim of 4; nothing is changed", async () => {
    await entry(auditJobId, null, "2026-11-10", 2.5);
    const tax = await entry(null, taxJobId, "2026-11-12", 1);
    const s = (await overtimeSummary(manager, junior.id, "2026-11"))!;
    expect(s).toMatchObject({ audit: 2.5, tax: 1, admin: 0, total: 3.5, last: null, canCheck: true });
    expect(await recordOtClaimCheck(manager, junior.id, "2026-11", { claimedHours: "3.5", fingerprint: s.fingerprint, claimRef: "CL-1" })).toMatchObject({ ok: true, message: expect.stringContaining("They match") });
    expect(await recordOtClaimCheck(manager, junior.id, "2026-11", { claimedHours: "4", fingerprint: s.fingerprint })).toMatchObject({ ok: true, message: expect.stringContaining("Difference +0.5") });
    const after = (await overtimeSummary(manager, junior.id, "2026-11"))!;
    expect(after.last).toMatchObject({ status: "MISMATCH", claimed: 4, logged: 3.5, difference: 0.5, outOfDate: false });
    // Editing an entry afterwards makes the check out of date. The entry itself was never touched by the check.
    await db.timesheetEntry.update({ where: { id: tax.id }, data: { hours: 1.5 } });
    const edited = (await overtimeSummary(manager, junior.id, "2026-11"))!;
    expect(edited).toMatchObject({ total: 4, last: { outOfDate: true } });
    expect(await db.timesheetEntry.count({ where: { staffId: junior.id, category: "OT" } })).toBe(2);
    // A check made on a screen that is now stale is refused.
    expect(await recordOtClaimCheck(manager, junior.id, "2026-11", { claimedHours: "3.5", fingerprint: s.fingerprint })).toMatchObject({ ok: false, error: expect.stringContaining("changed since") });
    expect(await db.otClaimCheck.count({ where: { staffId: junior.id } })).toBe(2);
  });

  it("FI-04: another month is separate; hours are exact; time of other categories is not counted", async () => {
    await db.timesheetEntry.create({ data: { staffId: junior.id, jobId: auditJobId, date: new Date("2026-10-05T00:00:00Z"), hours: 6, category: "WORK", note: "normal work" } });
    expect((await overtimeSummary(manager, junior.id, "2026-10"))).toMatchObject({ total: 0, entries: [] });
    expect(await overtimeSummary(manager, junior.id, "not-a-month")).toBeNull();
  });

  it("who may read and who may check: own view, Manager and Partner read, only a Manager checks, never one's own, nobody sees what they may not", async () => {
    expect(await overtimeSummary(junior, junior.id, "2026-11")).toMatchObject({ canCheck: false });
    expect(await overtimeSummary(partner, junior.id, "2026-11")).toMatchObject({ canCheck: false });
    expect(await overtimeSummary(junior2, junior.id, "2026-11")).toBeNull();
    expect(await overtimeSummary(secretarial, junior.id, "2026-11")).toBeNull();
    for (const who of [junior, junior2, partner, secretarial, intake]) expect(await recordOtClaimCheck(who, junior.id, "2026-11", { claimedHours: "1" })).toMatchObject({ ok: false });
    expect(await recordOtClaimCheck(manager, manager.id, "2026-11", { claimedHours: "1" })).toMatchObject({ ok: false });
    for (const bad of ["", "abc", "-1", "800"]) expect(await recordOtClaimCheck(manager, junior.id, "2026-11", { claimedHours: bad })).toMatchObject({ ok: false });
    // A Manager demoted since the page loaded cannot record a check.
    const temp = await staff("MANAGER", "OT Temp");
    await db.staff.update({ where: { id: temp.id }, data: { role: "SENIOR_1" } });
    expect(await recordOtClaimCheck(temp, junior.id, "2026-11", { claimedHours: "1" })).toMatchObject({ ok: false });
  });
});
