// Fictional sandbox firm for functional testing. Synthetic names and numbers only. Never run against a real database.
// Accounts: <role>@walk.test, password Walkthru123.
import bcrypt from "bcryptjs";
import { describe, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";

const url = process.env.SEED_DATABASE_URL;
if (!url) throw new Error("Set SEED_DATABASE_URL to the empty sandbox database.");
process.env.DATABASE_URL = url;
if (/prod|live/i.test(url)) throw new Error("Refusing to seed a database whose name looks live.");

const NOW = new Date("2026-12-21T04:00:00Z");

describe("seed sandbox firm", () => {
  it("creates staff, companies, jobs and time", async () => {
    const { db } = await import("@/lib/db");
    const { createClient } = await import("@/lib/clients/service");
    const { createAuditJob } = await import("@/lib/jobs/service");
    const { createTaxJob } = await import("@/lib/tax/service");
    const hash = await bcrypt.hash("Walkthru123", 10);

    const staffRows: [string, Role, string, Record<string, unknown>?][] = [
      ["master_admin", "MASTER_ADMIN", "Madam Master Admin"],
      ["partner", "PARTNER", "Partner One"],
      ["partner2", "PARTNER", "Partner Two"],
      ["manager", "MANAGER", "Manager One"],
      ["manager2", "MANAGER", "Manager Two"],
      ["senior_manager", "SENIOR_MANAGER", "Senior Manager"],
      ["assistant_manager", "ASSISTANT_MANAGER", "Assistant Manager"],
      ["senior_1", "SENIOR_1", "Senior A"],
      ["senior_2", "SENIOR_2", "Senior B"],
      ["junior_1", "JUNIOR_1", "Junior A"],
      ["junior_2", "JUNIOR_2", "Junior B"],
      ["account_assistant", "ACCOUNT_ASSISTANT", "Account Assistant"],
      ["admin", "ADMIN", "Admin One"],
      ["audit_administrative", "AUDIT_ADMINISTRATIVE", "Audit Administrative"],
      ["audit_admin_assistant", "AUDIT_ADMIN_ASSISTANT", "Audit Admin Assistant"],
      ["secretarial", "SECRETARIAL", "Secretarial One"],
      ["secretarial_assistant", "SECRETARIAL_ASSISTANT", "Secretarial Assistant"],
      ["leaver_senior", "SENIOR_1", "Senior Leaving", { lastDay: new Date("2027-01-31T00:00:00Z") }],
      ["away_junior", "JUNIOR_1", "Junior Away", { unavailableFrom: new Date("2026-12-28T00:00:00Z"), unavailableTo: new Date("2027-01-05T00:00:00Z"), unavailableReason: "Annual leave" }],
      ["inactive_junior", "JUNIOR_1", "Junior Gone", { active: false }],
    ];
    const S: Record<string, string> = {};
    for (const [key, role, name, extra] of staffRows) {
      const row = await db.staff.create({ data: { staffId: key.toUpperCase().slice(0, 20), name, email: `${key}@walk.test`, role, passwordHash: hash, hourlyRate: role.startsWith("JUNIOR") ? 18 : role.startsWith("SENIOR") ? 30 : null, ...extra } });
      S[key] = row.id;
    }
    const intake = { id: S.audit_administrative, role: "AUDIT_ADMINISTRATIVE" as Role };

    let n = 0;
    const mk = async (over: Record<string, unknown> = {}) => {
      n += 1;
      const res = await createClient(intake, {
        name: `Sandbox ${String(n).padStart(3, "0")} ${["Trading", "Holdings", "Logistics", "Foods", "Timber", "Builders", "Digital", "Marine"][n % 8]} Sdn Bhd`,
        entityType: "SDN_BHD", regNo: `SBX${String(n).padStart(6, "0")}`, tin: "", fyeDay: "31", fyeMonth: "12",
        ownerId: S.manager, managerId: n % 2 ? S.manager : S.manager2, partnerId: S.partner, seniorId: n % 3 ? S.senior_1 : S.senior_2,
        assignedStaffIds: [n % 2 ? S.junior_1 : S.junior_2], services: ["AUDIT", "TAX"], dormant: false, status: "ACTIVE", prepareFormEA: false,
        auditFirmId: "audit_firm_internal", signingPartnerIds: [S.partner], ...over,
      });
      if (!res.ok) throw new Error(`createClient failed: ${JSON.stringify(res)}`);
      return res.clientId!;
    };
    const managerOf = async (id: string) => {
      const c = await db.client.findUniqueOrThrow({ where: { id }, select: { managerId: true } });
      return { id: c.managerId!, role: "MANAGER" as Role };
    };
    const STAGES = ["DOCUMENTS_RECEIVED", "PRE_AUDIT", "READY", "IN_PROGRESS", "MANAGER_REVIEW", "PARTNER_REVIEW", "CLEAR_REVIEW", "FINAL_REVIEW", "FINALISATION", "PRINTING", "BILL", "DESPATCH"] as const;
    const audit = async (id: string, year: number, stage: (typeof STAGES)[number] | null, extra: Record<string, unknown> = {}) => {
      const r = await createAuditJob(await managerOf(id), id, { year, ...extra });
      if (!r.ok) throw new Error(`audit ${year} failed ${JSON.stringify(r)}`);
      if (stage) await db.auditJob.updateMany({ where: { clientId: id, year }, data: { stage } });
    };

    // A. 40 ordinary December audit clients, FY2025 at every stage, FY2026 not yet opened.
    for (let i = 0; i < 40; i++) {
      const id = await mk();
      await audit(id, 2025, STAGES[i % STAGES.length]);
    }
    // B. 8 with 2024 and 2025 both unfinished under the old PIC, 2026 opened with a new PIC.
    for (let i = 0; i < 8; i++) {
      const id = await mk({ seniorId: S.senior_1 });
      await audit(id, 2024, "IN_PROGRESS", { team: { seniorId: S.senior_1, assignedStaffIds: [S.junior_1] } });
      await audit(id, 2025, "READY", { team: { seniorId: S.senior_1, assignedStaffIds: [S.junior_1] } });
      await audit(id, 2026, "DOCUMENTS_RECEIVED", { team: { seniorId: S.senior_2, assignedStaffIds: [S.junior_2] } });
    }
    // C. 6 changed year end: June then December.
    for (let i = 0; i < 6; i++) {
      const id = await mk({ fyeMonth: "6", fyeDay: "30" });
      await audit(id, 2025, "IN_PROGRESS", { periodEnd: "2025-06-30" });
      await db.client.update({ where: { id }, data: { fyeMonth: 12, fyeDay: 31 } });
      await audit(id, 2025, "READY", { periodEnd: "2025-12-31" }).catch(() => undefined);
    }
    // D. 15 tax-only Sdn Bhd with Form C opened, and 6 with other fiscal year ends.
    for (let i = 0; i < 15; i++) {
      const id = await mk({ services: ["TAX"], fyeMonth: String([12, 3, 6, 9][i % 4]), fyeDay: ["31", "31", "30", "30"][i % 4] });
      const c = await db.client.findUniqueOrThrow({ where: { id }, select: { fyeMonth: true } });
      const year = c.fyeMonth === 12 ? 2025 : 2026;
      await createTaxJob(await managerOf(id), id, { form: "FORM_C", year }).catch(() => undefined);
    }
    // E. 12 Enterprises / sole proprietors with Form B.
    for (let i = 0; i < 12; i++) {
      const id = await mk({ entityType: i % 2 ? "ENTERPRISE" : "INDIVIDUAL", services: ["TAX"], regNo: `ENT${String(n).padStart(6, "0")}` });
      await createTaxJob(await managerOf(id), id, { form: "FORM_B", year: 2025 }).catch(() => undefined);
    }
    // F. 10 dormant or investment holding, 6 PLT, 4 bookkeeping and secretarial only.
    for (let i = 0; i < 10; i++) await mk({ dormant: i % 2 === 0, investmentHolding: i % 3 === 0 ? "yes" : "no", services: ["TAX", "SECRETARIAL"] });
    for (let i = 0; i < 6; i++) await mk({ entityType: "PLT", services: ["TAX"] });
    for (let i = 0; i < 4; i++) await mk({ services: ["BOOKKEEPING", "SECRETARIAL"] });
    // G. 6 whose PIC is leaving, 4 whose assistant is away, 3 inactive companies.
    for (let i = 0; i < 6; i++) { const id = await mk({ seniorId: S.leaver_senior }); if (i < 3) await audit(id, 2025, "IN_PROGRESS"); }
    for (let i = 0; i < 4; i++) await mk({ assignedStaffIds: [S.away_junior] });
    for (let i = 0; i < 3; i++) await mk({ status: "INACTIVE" });
    // H. 6 with joint Managers.
    for (let i = 0; i < 6; i++) {
      const id = await mk();
      await db.clientJointManager.create({ data: { clientId: id, staffId: S.manager2 === (await db.client.findUniqueOrThrow({ where: { id }, select: { managerId: true } })).managerId ? S.senior_manager : S.manager2, addedById: S.master_admin, startsOn: new Date("2026-01-01T00:00:00Z"), reason: "Sandbox joint Manager" } }).catch(() => undefined);
    }
    // I. Some saved plans for next year, one draft.
    const planned = await db.client.findMany({ where: { name: { startsWith: "Sandbox 00" } }, select: { id: true, managerId: true }, take: 6 });
    for (const [i, c] of planned.entries()) {
      await db.jobPlan.create({ data: { clientId: c.id, periodEnd: new Date("2026-12-31T00:00:00Z"), seniorId: S.senior_2, assignedStaffIds: [S.junior_2], authorisedById: c.managerId!, status: i === 0 ? "DRAFT" : "READY" } });
    }
    // J. Time on opened audit jobs.
    const jobs = await db.auditJob.findMany({ take: 40, include: { client: { select: { seniorId: true } } } });
    for (const [i, job] of jobs.entries()) {
      if (!job.client.seniorId) continue;
      await db.timesheetEntry.create({ data: { staffId: job.client.seniorId, jobId: job.id, date: new Date(`2026-12-${String(1 + (i % 18)).padStart(2, "0")}T00:00:00Z`), hours: 2 + (i % 5), category: "WORK", note: "Sandbox work" } });
    }
    void NOW;
  });
});
