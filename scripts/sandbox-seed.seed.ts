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
      ["spare_junior", "JUNIOR_1", "Junior Spare", {}],
      ["locked_junior", "JUNIOR_2", "Junior Locked", { failedLogins: 5, lockedAt: new Date("2026-12-20T04:00:00Z") }],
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
    // K. CP204 jobs (current and next year) on tax-only companies, so the CP204 page, reminders and revisions have data.
    const taxOnly = await db.client.findMany({ where: { services: { equals: ["TAX"] }, entityType: "SDN_BHD", status: "ACTIVE" }, select: { id: true }, take: 8, orderBy: { name: "asc" } });
    for (const [i, c] of taxOnly.entries()) {
      await createTaxJob(await managerOf(c.id), c.id, { form: "CP204", year: i % 2 ? 2026 : 2027, periodEnd: i % 2 ? "2026-12-31" : "2027-12-31" }).catch(() => undefined);
    }
    // L. Secretarial companies with the audit at the stages that hand work to Secretarial, some acknowledged, some not.
    for (let i = 0; i < 6; i++) {
      const id = await mk({ services: ["AUDIT", "TAX", "SECRETARIAL"], secretarialId: S.secretarial });
      await audit(id, 2025, (["FINAL_REVIEW", "FINALISATION", "PRINTING", "BILL", "DESPATCH", "DESPATCH"] as const)[i]);
      if (i >= 3) await db.auditJob.updateMany({ where: { clientId: id, year: 2025 }, data: { xbrlGeneratedAt: new Date("2026-11-20T04:00:00Z"), reportAcknowledgedAt: i === 5 ? new Date("2026-11-25T04:00:00Z") : null, reportAcknowledgedById: i === 5 ? S.secretarial : null } });
    }
    // M. Billing instructions: three waiting (one over 30 days), one already billed.
    const billable = await db.auditJob.findMany({ where: { stage: { in: ["BILL", "DESPATCH", "PRINTING"] } }, take: 4, select: { id: true, clientId: true, client: { select: { managerId: true } } } });
    for (const [i, j] of billable.entries()) {
      await db.timeBilling.create({ data: { jobId: j.id, upTo: new Date("2026-11-30T00:00:00Z"), hours: 12 + i, amount: 3000 + i * 500, sentById: j.client.managerId!, sentAt: new Date(i === 0 ? "2026-10-15T04:00:00Z" : "2026-12-10T04:00:00Z"), ...(i === 3 ? { billedAt: new Date("2026-12-14T04:00:00Z"), billedById: S.admin, invoiceNo: "SBX-INV-0001" } : {}) } });
    }
    // N. Closure cases at different stages.
    const closing = await db.client.findMany({ where: { name: { startsWith: "Sandbox 04" }, status: "ACTIVE" }, select: { id: true }, take: 3 });
    for (const [i, c] of closing.entries()) {
      await db.closureCase.create({ data: { clientId: c.id, type: i === 1 ? "WINDING_UP" : "STRIKE_OFF", stage: (["RESOLUTION_CESSATION", "FINAL_ACCOUNTS_TAX_CLEARANCE", "SSM_LODGEMENT_OR_LIQUIDATOR"] as const)[i], applicationDate: new Date("2026-11-01T00:00:00Z"), initiatedById: S.manager, updatedById: S.manager, notes: "Sandbox closure" } });
    }
    // O. Optional separate teams: Tax Partner, Manager and PIC differ from Audit for four companies (set by a Partner, as in life).
    const { setServiceTeam } = await import("@/lib/teams/service-team");
    // Companies with a calendar-year tax job (Form C), so the Tax team shows on the Tax filter of the Partner Monitor.
    const sep = await db.client.findMany({ where: { status: "ACTIVE", taxJobs: { some: { form: "FORM_C" } } }, select: { id: true }, take: 4, orderBy: { name: "asc" } });
    for (const c of sep) {
      const r = await setServiceTeam({ id: S.partner, role: "PARTNER" }, { clientId: c.id, service: "TAX", effectiveFrom: "2026-01-01", reason: "Sandbox: Tax handled by a different team", partnerId: S.partner2, managerId: S.manager2, jointManagerIds: [], seniorId: S.senior_2, assignedStaffIds: [S.junior_2], includesOpenJobs: true });
      if (!r.ok) throw new Error(`service team failed ${JSON.stringify(r)}`);
    }
    // P. Future plans naming the person who is leaving, for the selective handover.
    const leaverClients = await db.client.findMany({ where: { seniorId: S.leaver_senior, status: "ACTIVE" }, select: { id: true, managerId: true }, take: 3 });
    for (const c of leaverClients) await db.jobPlan.create({ data: { clientId: c.id, periodEnd: new Date("2027-12-31T00:00:00Z"), seniorId: S.leaver_senior, assignedStaffIds: [], authorisedById: c.managerId!, status: "READY" } });
    // Q. Overtime: audit and tax overtime, one administrative overtime entry, and one claim check with a revision.
    const otJob = await db.auditJob.findFirstOrThrow({ where: { client: { seniorId: S.junior_1 } } }).catch(() => db.auditJob.findFirstOrThrow({}));
    await db.timesheetEntry.createMany({ data: [
      { staffId: S.junior_1, jobId: otJob.id, date: new Date("2026-11-10T00:00:00Z"), hours: 2.5, category: "OT", note: "Sandbox overtime" },
      { staffId: S.junior_1, date: new Date("2026-11-12T00:00:00Z"), hours: 1, category: "ADMIN_OT", note: "Sandbox administrative overtime" },
    ] });
    const { overtimeSummary, recordOtClaimCheck } = await import("@/lib/timesheet/overtime");
    const sum = (await overtimeSummary({ id: S.manager, role: "MANAGER" }, S.junior_1, "2026-11"))!;
    await recordOtClaimCheck({ id: S.manager, role: "MANAGER" }, S.junior_1, "2026-11", { claimedHours: "3", claimRef: "SBX-CL-1", fingerprint: sum.fingerprint });
    await recordOtClaimCheck({ id: S.manager, role: "MANAGER" }, S.junior_1, "2026-11", { claimedHours: "3.5", claimRef: "SBX-CL-1", fingerprint: sum.fingerprint, revisionReason: "Sandbox: claim form corrected" });
    // R. States that only show on some screens: unread notifications, a notice, a password-reset request, an open query, a pending
    // extension request, an open CP204 revision reminder, a firm deadline and a client who is on notice (see the control tests).
    const ownedJob = await db.auditJob.findFirstOrThrow({ where: { stage: "IN_PROGRESS", client: { managerId: S.manager } }, select: { id: true, clientId: true } });
    for (const who of [S.manager, S.junior_1, S.senior_1, S.partner]) {
      await db.notification.create({ data: { recipientId: who, clientId: ownedJob.clientId, jobId: ownedJob.id, kind: "YOUR_TURN", message: "Sandbox: it is your turn on this job." } });
    }
    await db.notice.create({ data: { text: "Sandbox notice: office closes early on 24/12/2026.", endsOn: new Date("2026-12-31T00:00:00Z"), postedById: S.master_admin } });
    await db.passwordResetRequest.create({ data: { staffId: S.senior_2 } });
    await db.auditQuery.create({ data: { jobId: ownedJob.id, question: "Sandbox: please confirm the bank balance.", raisedById: S.manager } });
    const preJob = await db.auditJob.findFirst({ where: { stage: "PRE_AUDIT" }, select: { id: true, client: { select: { seniorId: true } } } });
    if (preJob) await db.preAuditExtension.create({ data: { jobId: preJob.id, requestedDate: new Date("2027-01-15T00:00:00Z"), reason: "Sandbox: client documents late", requestedById: preJob.client.seniorId ?? S.senior_1 } });
    const cp = await db.taxJob.findFirst({ where: { form: "CP204" }, select: { id: true } });
    if (cp) await db.taxRevisionReminder.updateMany({ where: { taxJobId: cp.id, month: 6 }, data: { status: "OPEN", opensOn: new Date("2026-12-01T00:00:00Z") } });
    await db.firmDeadline.create({ data: { date: new Date("2027-01-10T00:00:00Z"), title: "Sandbox firm deadline", createdById: S.master_admin } });
    // S. Portfolio for performance testing (SEED_EXTRA, default 480; the pilot trial database uses 0): 480 more fictional companies (about 606 in all) in a realistic mix.
    const NAMES = ["Trading", "Holdings", "Logistics", "Foods", "Timber", "Builders", "Digital", "Marine"];
    for (let i = 0; i < Number(process.env.SEED_EXTRA ?? 480); i++) {
      const kind = i % 10;
      const fye = [12, 12, 12, 12, 3, 6, 9, 12, 12, 12][kind];
      const fyeDay = fye === 12 || fye === 3 ? "31" : "30";
      if (kind === 9) {
        const id = await mk({ entityType: "ENTERPRISE", services: ["TAX"], regNo: `ENT${String(n).padStart(6, "0")}` });
        await createTaxJob(await managerOf(id), id, { form: "FORM_B", year: 2025 }).catch(() => undefined);
      } else if (kind === 8) {
        const id = await mk({ services: ["TAX", "SECRETARIAL"], fyeMonth: String(fye), fyeDay });
        await createTaxJob(await managerOf(id), id, { form: "FORM_C", year: 2025 }).catch(() => undefined);
      } else {
        const id = await mk({ fyeMonth: String(fye), fyeDay });
        await audit(id, 2025, STAGES[(i * 7) % STAGES.length], fye === 12 ? {} : { periodEnd: `${fye === 3 ? 2026 : 2026}-${String(fye).padStart(2, "0")}-${fyeDay}` }).catch(() => undefined);
      }
    }
    // T. Audited companies whose Form C job for the same year end was opened first (shows the "Open the Form C job" link on the audit job).
    for (let i = 0; i < 4; i++) {
      const id = await mk();
      await createTaxJob(await managerOf(id), id, { form: "FORM_C", year: 2025 }).catch(() => undefined);
      await audit(id, 2025, STAGES[3 + i]).catch(() => undefined);
    }
    // U. States for dashboard and link tests: a job over its budget, a Form C filed but not yet MITRS, a tax job waiting to be despatched.
    const budgetJob = await db.auditJob.findFirstOrThrow({ where: { client: { managerId: S.manager, closureCase: null, status: "ACTIVE" }, stage: "IN_PROGRESS" }, select: { id: true } });
    await db.auditJob.update({ where: { id: budgetJob.id }, data: { budgetHours: 1 } });
    await db.timesheetEntry.create({ data: { staffId: S.junior_1, jobId: budgetJob.id, date: new Date("2026-12-15T00:00:00Z"), hours: 5, category: "WORK", note: "Sandbox hours over budget" } });
    const fc = await db.taxJob.findMany({ where: { form: "FORM_C", client: { managerId: S.manager } }, select: { id: true }, take: 2, orderBy: { id: "asc" } });
    if (fc[0]) await db.taxJob.update({ where: { id: fc[0].id }, data: { stage: "FILED" } });
    if (fc[1]) await db.taxJob.update({ where: { id: fc[1].id }, data: { stage: "DESPATCH" } });
    void NAMES;
    void NOW;
  });
});
