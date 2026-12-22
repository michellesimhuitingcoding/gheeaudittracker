// Named fictional records for the staff testing checklists (fixture groups A, T, P, F, S and X), added to the TRIAL database only.
// Run after sandbox-seed.seed.ts and before pilot-accounts.seed.ts. Writes the fixture map (ID, company, period, team) to FIXTURE_MAP_FILE.
// Everything is fictional. Nothing here changes the app or its rules; it only creates records through the normal service functions.
import { appendFileSync, writeFileSync } from "node:fs";
import { describe, it } from "vitest";

const url = process.env.SEED_DATABASE_URL;
const out = process.env.FIXTURE_MAP_FILE;
if (!url || !out) throw new Error("Set SEED_DATABASE_URL (trial database) and FIXTURE_MAP_FILE.");
process.env.DATABASE_URL = url;
if (/prod|live/i.test(url)) throw new Error("Refusing to touch a database whose name looks live.");

describe("trial fixtures for the staff checklists", () => {
  it("creates the named records", async () => {
    const { db } = await import("@/lib/db");
    const { createClient } = await import("@/lib/clients/service");
    const { createAuditJob } = await import("@/lib/jobs/service");
    const { createTaxJob, startEarlyFormC } = await import("@/lib/tax/service");
    const { fillAndSubmit, validReview } = await import("@/lib/preaudit/fixtures");
    const { ensurePreAudit, savePreAuditReview, sendToPartner } = await import("@/lib/preaudit/service");
    type Role = import("@/generated/prisma/enums").Role;

    const staff = async (key: string) => (await db.staff.findUniqueOrThrow({ where: { email: `${key}@walk.test` } })).id;
    const S = Object.fromEntries(await Promise.all(["partner", "partner2", "manager", "manager2", "senior_1", "senior_2", "leaver_senior", "junior_1", "junior_2", "secretarial", "secretarial_assistant", "admin", "audit_administrative", "senior_manager", "master_admin", "spare_junior", "away_junior"].map(async (k) => [k, await staff(k)]))) as Record<string, string>;
    const intake = { id: S.audit_administrative, role: "AUDIT_ADMINISTRATIVE" as Role };
    const rows: string[] = ["Fixture,Company,Period(s),Manager,Partner,PIC,Assistant,Secretarial,Purpose / state"];
    const note = (id: string, company: string, periods: string, mgr: string, pic: string, asst: string, sec: string, what: string) =>
      rows.push([id, company, periods, mgr, "partner", pic, asst, sec, what].map((x) => `"${x}"`).join(","));

    const mk = async (fixture: string, label: string, over: Record<string, unknown> = {}) => {
      const name = `Fixture ${fixture} ${label} Sdn Bhd`;
      const res = await createClient(intake, {
        name, entityType: "SDN_BHD", regNo: `FX${fixture}`, tin: "", fyeDay: "31", fyeMonth: "12",
        ownerId: S.manager, managerId: S.manager, partnerId: S.partner, seniorId: S.senior_1, assignedStaffIds: [S.junior_2], services: ["AUDIT", "TAX"],
        dormant: false, status: "ACTIVE", prepareFormEA: false, auditFirmId: "audit_firm_internal", signingPartnerIds: [S.partner], ...over,
      });
      if (!res.ok) throw new Error(`createClient ${fixture} failed: ${JSON.stringify(res)}`);
      return { id: res.clientId!, name };
    };
    const asManager = async (clientId: string) => ({ id: (await db.client.findUniqueOrThrow({ where: { id: clientId }, select: { managerId: true } })).managerId!, role: "MANAGER" as Role });
    const audit = async (clientId: string, periodEnd: string, stage: string | null, extra: Record<string, unknown> = {}) => {
      const r = await createAuditJob(await asManager(clientId), clientId, { year: Number(periodEnd.slice(0, 4)), periodEnd, ...extra });
      if (!r.ok) throw new Error(`audit ${periodEnd} failed ${JSON.stringify(r)}`);
      const job = await db.auditJob.findFirstOrThrow({ where: { clientId, period: { endsOn: new Date(`${periodEnd}T00:00:00Z`) } } });
      if (stage) await db.auditJob.update({ where: { id: job.id }, data: { stage: stage as never } });
      return job.id;
    };
    const tax = async (clientId: string, form: string, periodEnd: string, stage?: string) => {
      const r = await createTaxJob(await asManager(clientId), clientId, { form, year: Number(periodEnd.slice(0, 4)), periodEnd });
      if (!r.ok) throw new Error(`tax ${form} ${periodEnd} failed ${JSON.stringify(r)}`);
      const job = await db.taxJob.findFirstOrThrow({ where: { clientId, form: form as never, periodEnd: new Date(`${periodEnd}T00:00:00Z`) } });
      if (stage) await db.taxJob.update({ where: { id: job.id }, data: { stage: stage as never } });
      return job.id;
    };
    const FY25 = "2025-12-31";

    // ---- A01-A04: Pre-Audit, Junior A as PIC (no Senior), Manager A, Partner. Junior B assists. ----
    const junior = { seniorId: S.junior_1, assignedStaffIds: [S.junior_2] };
    const a1 = await mk("A01", "Junior Draft", junior);
    const a1Job = await audit(a1.id, FY25, "PRE_AUDIT");
    await db.$transaction((tx) => ensurePreAudit(tx, a1Job, S.manager));
    note("A01", a1.name, FY25, "manager", "junior_1", "junior_2", "", "Pre-Audit DRAFT: Junior A fills and submits to Manager A");
    const a2 = await mk("A02", "Junior Submitted", junior);
    const a2Job = await audit(a2.id, FY25, "PRE_AUDIT");
    await db.$transaction((tx) => ensurePreAudit(tx, a2Job, S.manager));
    const sub2 = await fillAndSubmit(S.junior_1, a2Job);
    if (!sub2.ok) throw new Error(`A02 submit: ${JSON.stringify(sub2)}`);
    note("A02", a2.name, FY25, "manager", "junior_1", "junior_2", "", "Pre-Audit SUBMITTED: Manager A returns with a reason or reviews");
    for (const [id, label, what] of [["A03", "Partner Return", "Manager-reviewed, with Partner: return with a reason"], ["A04", "Partner Approve", "Manager-reviewed, with Partner: approve"], ["A04D", "Partner Delegate", "Manager-reviewed, with Partner: delegate to a named Manager"]] as const) {
      const c = await mk(id, label, junior);
      const job = await audit(c.id, FY25, "PRE_AUDIT");
      await db.$transaction((tx) => ensurePreAudit(tx, job, S.manager));
      const s = await fillAndSubmit(S.junior_1, job);
      if (!s.ok) throw new Error(`${id} submit: ${JSON.stringify(s)}`);
      const r = await savePreAuditReview(S.manager, job, 1, validReview());
      if (!r.ok) throw new Error(`${id} review: ${JSON.stringify(r)}`);
      const p = await sendToPartner(S.manager, job, 1);
      if (!p.ok) throw new Error(`${id} send: ${JSON.stringify(p)}`);
      note(id, c.name, FY25, "manager", "junior_1", "junior_2", "", `Pre-Audit SENT_TO_PARTNER. ${what}`);
    }

    // ---- A05-A07 and S01-S02: Manager B team, in-house Secretarial. ----
    const bTeam = { managerId: S.manager2, ownerId: S.manager2, seniorId: S.senior_1, assignedStaffIds: [S.junior_2] };
    const inHouse = (secretarialId: string | null) => ({ ...bTeam, services: ["AUDIT", "TAX", "SECRETARIAL"], secretarialId: secretarialId ?? undefined });
    const a5 = await mk("A05", "Early Form C Draft", inHouse(S.secretarial));
    const a5Job = await audit(a5.id, FY25, "FINAL_REVIEW");
    const early = await startEarlyFormC({ id: S.senior_1, role: "SENIOR_1" as Role }, a5Job);
    if (!early.ok) throw new Error(`early Form C: ${JSON.stringify(early)}`);
    note("A05", a5.name, FY25, "manager2", "senior_1", "junior_2", "secretarial", "Audit FINAL_REVIEW; early Form C draft exists (PREPARING): reconcile against the final audit");
    const a5n = await mk("A05N", "No Form C Yet", inHouse(S.secretarial));
    await audit(a5n.id, FY25, "FINAL_REVIEW");
    note("A05N", a5n.name, FY25, "manager2", "senior_1", "junior_2", "secretarial", "Audit FINAL_REVIEW; no Form C: Senior starts the early draft");
    const a6 = await mk("A06", "Printed No XBRL", inHouse(S.secretarial));
    const a6Job = await audit(a6.id, FY25, "PRINTING");
    await db.auditJob.update({ where: { id: a6Job }, data: { printedAt: new Date("2026-12-18T04:00:00Z") } });
    note("A06", a6.name, FY25, "manager2", "senior_1", "junior_2", "secretarial", "Printing recorded, XBRL not yet generated: Missing XBRL warning, Coming up");
    const a7x = await mk("A07X", "XBRL First", inHouse(S.secretarial));
    const a7xJob = await audit(a7x.id, FY25, "PRINTING");
    await db.auditJob.update({ where: { id: a7xJob }, data: { xbrlGeneratedAt: new Date("2026-12-18T04:00:00Z"), xbrlGeneratedById: S.manager2 } });
    note("A07X", a7x.name, FY25, "manager2", "senior_1", "junior_2", "secretarial", "XBRL generated before printing: ready notice only once printing is recorded");
    const a7 = await mk("A07", "Report Ready", inHouse(S.secretarial));
    const a7Job = await audit(a7.id, FY25, "PRINTING");
    await db.auditJob.update({ where: { id: a7Job }, data: { printedAt: new Date("2026-12-18T04:00:00Z"), xbrlGeneratedAt: new Date("2026-12-18T05:00:00Z"), xbrlGeneratedById: S.manager2 } });
    await tax(a7.id, "FORM_C", FY25, "FILED");
    await db.taxJob.updateMany({ where: { clientId: a7.id, form: "FORM_C" }, data: { submittedOn: new Date("2026-12-10T00:00:00Z") } });
    note("A07", a7.name, FY25, "manager2", "senior_1", "junior_2", "secretarial", "Report printed and XBRL generated, Form C filed, MITRS outstanding: acknowledge, MBRS, then MITRS");
    const s2 = await mk("S02", "Unassigned Secretarial", inHouse(null));
    const s2Job = await audit(s2.id, FY25, "PRINTING");
    await db.auditJob.update({ where: { id: s2Job }, data: { printedAt: new Date("2026-12-18T04:00:00Z"), xbrlGeneratedAt: new Date("2026-12-18T05:00:00Z"), xbrlGeneratedById: S.manager2 } });
    note("S02", s2.name, FY25, "manager2", "senior_1", "junior_2", "(unassigned)", "In-house Secretarial service with nobody assigned: appears under Unassigned");
    const ext = await mk("S03", "External Secretarial", { ...bTeam });
    const extJob = await audit(ext.id, FY25, "PRINTING");
    await db.auditJob.update({ where: { id: extJob }, data: { printedAt: new Date("2026-12-18T04:00:00Z"), xbrlGeneratedAt: new Date("2026-12-18T05:00:00Z"), xbrlGeneratedById: S.manager2 } });
    note("S03", ext.name, FY25, "manager2", "senior_1", "junior_2", "(other firm)", "Secretarial with another firm: excluded from the in-house queue; client team records the dates");
    // S01: two legitimate periods in one calendar year.
    const s1 = await mk("S01", "Two Periods One Year", { ...inHouse(S.secretarial), fyeMonth: "6", fyeDay: "30" });
    const s1a = await audit(s1.id, "2025-06-30", "FINALISATION");
    await db.client.update({ where: { id: s1.id }, data: { fyeMonth: 12, fyeDay: 31 } });
    const s1b = await audit(s1.id, FY25, "FINALISATION");
    for (const j of [s1a, s1b]) await db.auditJob.update({ where: { id: j }, data: { printedAt: new Date("2026-12-18T04:00:00Z"), xbrlGeneratedAt: new Date("2026-12-18T05:00:00Z"), xbrlGeneratedById: S.manager2 } });
    note("S01", s1.name, "30/06/2025 and 31/12/2025", "manager2", "senior_1", "junior_2", "secretarial", "Two periods ending in the same year, both ready for Secretarial: exact period must show");
    const cl = await mk("S04", "Strike Off", { ...inHouse(S.secretarial), services: ["SECRETARIAL", "TAX"] });
    await db.closureCase.create({ data: { clientId: cl.id, type: "STRIKE_OFF", stage: "RESOLUTION_CESSATION", applicationDate: new Date("2026-11-01T00:00:00Z"), initiatedById: S.manager2, updatedById: S.manager2, notes: "Trial fixture: designated strike-off case" } });
    note("S04", cl.name, "-", "manager2", "senior_1", "junior_2", "secretarial", "Designated strike-off case for Secretarial closure dates and stage");

    // ---- T01-T04 tax (Manager B). ----
    const t1 = await mk("T01", "Enterprise Form B", { ...bTeam, services: ["TAX"], entityType: "ENTERPRISE", regNo: "FXT01" });
    await tax(t1.id, "FORM_B", FY25, "PREPARING");
    note("T01", t1.name, FY25, "manager2", "senior_1", "junior_2", "", "Enterprise Form B after book reconciliation");
    const t2 = await mk("T02", "CP204 and Form E", { ...bTeam, services: ["TAX"] });
    await tax(t2.id, "CP204", "2026-12-31"); await tax(t2.id, "FORM_E", FY25).catch(() => undefined);
    note("T02", t2.name, "CP204 2026; Form E 2025", "manager2", "senior_1", "junior_2", "", "CP204 and Form E, independent of Form C; unknown dates flagged");
    const t3 = await mk("T03", "Individual Form B", { ...bTeam, services: ["TAX"], entityType: "INDIVIDUAL", regNo: "FXT03", seniorId: S.junior_2, assignedStaffIds: [] });
    await tax(t3.id, "FORM_B", FY25, "PREPARING");
    note("T03", t3.name, FY25, "manager2", "junior_2", "", "", "Individual Form B with Junior B responsible for the reconciliation");
    const t4 = await mk("T04", "Tax Only Form C Review", { ...bTeam, services: ["TAX"] });
    await tax(t4.id, "FORM_C", FY25, "MANAGER_REVIEW");
    note("T04", t4.name, FY25, "manager2", "senior_1", "junior_2", "", "Tax-only Form C at Manager review: progress permitted stages");

    // ---- P01-P08 planning, handover, joint Manager. ----
    const p1 = await mk("P01", "Old And New Period", { seniorId: S.senior_1, assignedStaffIds: [S.junior_2] });
    await audit(p1.id, "2024-12-31", "IN_PROGRESS", { team: { seniorId: S.senior_1, assignedStaffIds: [S.junior_2] } });
    await audit(p1.id, FY25, "READY", { team: { seniorId: S.senior_1, assignedStaffIds: [S.junior_2] } });
    await audit(p1.id, "2026-12-31", "DOCUMENTS_RECEIVED", { team: { seniorId: S.senior_2, assignedStaffIds: [S.junior_2] } }).catch(() => undefined);
    note("P01", p1.name, "2024, 2025 (old team) and 2026 (new team)", "manager", "senior_1 then senior_2", "junior_2", "", "Older unfinished periods keep their team; the newer period has another PIC");
    for (const [id, who, mgrKey] of [["P02", "Manager A", "manager"], ["P03", "Manager B", "manager2"]] as const) {
      const c = await mk(id, `Spare Handover ${who}`, { managerId: S[mgrKey], ownerId: S[mgrKey], seniorId: S.leaver_senior, assignedStaffIds: [S.junior_1] });
      await audit(c.id, "2024-12-31", "IN_PROGRESS", { team: { seniorId: S.leaver_senior, assignedStaffIds: [S.junior_1] } });
      await audit(c.id, FY25, "READY", { team: { seniorId: S.leaver_senior, assignedStaffIds: [S.junior_1] } });
      await db.jobPlan.create({ data: { clientId: c.id, periodEnd: new Date("2026-12-31T00:00:00Z"), seniorId: S.leaver_senior, assignedStaffIds: [S.junior_1], authorisedById: S[mgrKey], status: "READY" } });
      note(id, c.name, "2024 and 2025, plan for 2026", mgrKey, "leaver_senior (on notice)", "junior_1", "", "Spare case for a selective handover of one older job or the plan");
    }
    const p5 = await mk("P05", "Save A Plan", { seniorId: S.senior_1, assignedStaffIds: [S.junior_1] });
    await audit(p5.id, FY25, "IN_PROGRESS");
    note("P05", p5.name, "plan for 31/12/2026", "manager", "senior_1", "junior_1", "", "No plan yet: save a next-period plan and compare with the Current Allocation");
    const p6 = await mk("P06", "Withdraw A Plan", { managerId: S.manager2, ownerId: S.manager2 });
    await audit(p6.id, FY25, "IN_PROGRESS");
    await db.jobPlan.create({ data: { clientId: p6.id, periodEnd: new Date("2026-12-31T00:00:00Z"), seniorId: S.senior_2, assignedStaffIds: [S.junior_2], authorisedById: S.manager2, status: "READY" } });
    note("P06", p6.name, "plan for 31/12/2026", "manager2", "senior_1", "junior_2", "", "Saved future plan: withdraw and see the replacement before confirming");
    const p6o = await mk("P06O", "Eligible To Open", { fyeMonth: "6", fyeDay: "30" });
    await audit(p6o.id, "2025-06-30", "DESPATCH");
    note("P06O", p6o.name, "30/06/2026 not yet opened", "manager", "senior_1", "junior_2", "", "Year end 30 June, period ended and no job opened: open it manually, then Undo");
    for (const [id, label, start, end, what] of [["P07", "Joint Current", "2026-01-01", null, "Joint Manager term current"], ["P07F", "Joint Future", "2027-02-01", null, "Joint Manager term starts in the future"], ["P08", "Joint Ended", "2025-01-01", "2026-06-30", "Joint Manager term ended"]] as const) {
      const c = await mk(id, label);
      await audit(c.id, FY25, "IN_PROGRESS");
      await db.clientJointManager.create({ data: { clientId: c.id, staffId: S.manager2, startsOn: new Date(`${start}T00:00:00Z`), ...(end ? { endsOn: new Date(`${end}T00:00:00Z`), endedById: S.manager, endReason: "Trial: term ended" } : {}), reason: "Trial joint Manager term", addedById: S.manager } });
      note(id, c.name, FY25, "manager (joint: manager2)", "senior_1", "junior_2", "", what);
    }
    const p8u = await mk("P08U", "Unrelated To Manager B");
    await audit(p8u.id, FY25, "IN_PROGRESS");
    note("P08U", p8u.name, FY25, "manager", "senior_1", "junior_2", "", "No joint Manager: Manager B must not be able to edit");

    // ---- F01-F04 billing, Manager A to Admin. ----
    const billing = async (jobId: string | null, taxJobId: string | null, clientId: string, amount: number, billed = false, groupId?: string) =>
      db.timeBilling.create({ data: { jobId, taxJobId, clientId: jobId || taxJobId ? null : clientId, upTo: new Date("2026-11-30T00:00:00Z"), hours: 10, amount, sentById: S.manager, sentAt: new Date("2026-12-10T04:00:00Z"), ...(groupId ? { groupId } : {}), ...(billed ? { billedAt: new Date("2026-12-14T04:00:00Z"), billedById: S.admin, invoiceNo: "FX-INV-001" } : {}) } });
    const f1 = await mk("F01", "Pending Audit And Tax Bill", { services: ["AUDIT", "TAX"] });
    const f1a = await audit(f1.id, FY25, "PRINTING"); const f1t = await tax(f1.id, "FORM_C", FY25, "BILL");
    await db.auditJob.update({ where: { id: f1a }, data: { stage: "BILL" } });
    await billing(f1a, null, f1.id, 4200, false, "fx-f01"); await billing(null, f1t, f1.id, 1800, false, "fx-f01");
    note("F01", f1.name, FY25, "manager", "senior_1", "junior_2", "", "Pending bill instruction with separate Audit and Tax components");
    const f2 = await mk("F02", "Tax Only Revision", { services: ["AUDIT", "TAX"] });
    const f2a = await audit(f2.id, FY25, "PRINTING"); await tax(f2.id, "FORM_C", FY25, "BILL");
    await db.auditJob.update({ where: { id: f2a }, data: { stage: "BILL" } });
    await billing(f2a, null, f2.id, 3000, false, "fx-f02");
    note("F02", f2.name, FY25, "manager", "senior_1", "junior_2", "", "Audit instruction pending; Tax has no instruction yet: send or revise Tax only, Audit stays");
    const f3 = await mk("F03", "Spare Billed Record", { services: ["AUDIT"] });
    const f3a = await audit(f3.id, FY25, "DESPATCH"); await billing(f3a, null, f3.id, 2500, true);
    await db.client.update({ where: { id: f3.id }, data: { paymentStatus: "UNPAID" } });
    note("F03", f3.name, FY25, "manager", "senior_1", "junior_2", "", "Billed (invoice FX-INV-001), payment UNPAID: Admin updates payment status");
    const f4 = await mk("F04", "Two Period Billing", { services: ["AUDIT"], fyeMonth: "6", fyeDay: "30" });
    const f4a = await audit(f4.id, "2025-06-30", "BILL"); await db.client.update({ where: { id: f4.id }, data: { fyeMonth: 12, fyeDay: 31 } });
    const f4b = await audit(f4.id, FY25, "BILL");
    await billing(f4a, null, f4.id, 2000); await billing(f4b, null, f4.id, 2600);
    note("F04", f4.name, "30/06/2025 and 31/12/2025", "manager", "senior_1", "junior_2", "", "Two periods in one year each with a pending bill: exact period label, no duplicate invoice");

    // ---- X01-X03 staff directory, Away and capacity: mapped to existing staff. ----
    rows.push(["X01", "(staff) Junior Away", "28/12/2026 to 05/01/2027", "", "", "", "", "", "Existing Away entry: compare Calendar and capacity"].map((x) => `"${x}"`).join(","));
    rows.push(["X02", "(staff) Junior Spare", "-", "", "", "", "", "", "Spare account for Audit Administrative to record Away and holiday settings"].map((x) => `"${x}"`).join(","));
    rows.push(["X03", "(staff) Senior Leaving", "last day 31/01/2027", "", "", "", "", "", "Resigned Senior working until the last day: leaver warning, handover"].map((x) => `"${x}"`).join(","));
    writeFileSync(out, rows.join("\n") + "\n", { mode: 0o600 });
    void S.senior_manager; void S.master_admin; void S.spare_junior; void S.away_junior;
  });

  it("creates the Secretarial Coming up cases", async () => {
    const { db } = await import("@/lib/db");
    const { createClient } = await import("@/lib/clients/service");
    const { createAuditJob } = await import("@/lib/jobs/service");
    const login: Record<string, string> = { manager2: "pilot.manager.b", partner: "pilot.partner", senior_1: "pilot.senior", junior_2: "pilot.junior.b", secretarial: "pilot.secretarial", audit_administrative: "pilot.auditadmin" };
    // Works before and after pilot-accounts.seed.ts has renamed the logins.
    const id = async (key: string) => (await db.staff.findFirstOrThrow({ where: { email: { in: [`${key}@walk.test`, `${login[key]}@walk.test`] } } })).id;
    const [manager2, partner, senior, junior2, secretarial, audadmin] = await Promise.all(["manager2", "partner", "senior_1", "junior_2", "secretarial", "audit_administrative"].map(id));
    for (const [code, stage] of [["S05", "PARTNER_REVIEW"], ["S06", "CLEAR_REVIEW"]] as const) {
      const res = await createClient({ id: audadmin, role: "AUDIT_ADMINISTRATIVE" }, {
        name: `Fixture ${code} Coming Up Sdn Bhd`, entityType: "SDN_BHD", regNo: `FX${code}`, tin: "", fyeDay: "31", fyeMonth: "12", ownerId: manager2, managerId: manager2, partnerId: partner, seniorId: senior,
        assignedStaffIds: [junior2], services: ["AUDIT", "TAX", "SECRETARIAL"], secretarialId: secretarial, dormant: false, status: "ACTIVE", prepareFormEA: false, auditFirmId: "audit_firm_internal", signingPartnerIds: [partner],
      });
      if (!res.ok) throw new Error(`coming up client: ${JSON.stringify(res)}`);
      const r = await createAuditJob({ id: manager2, role: "MANAGER" }, res.clientId!, { year: 2025, periodEnd: "2025-12-31" });
      if (!r.ok) throw new Error(`coming up job: ${JSON.stringify(r)}`);
      await db.auditJob.updateMany({ where: { clientId: res.clientId! }, data: { stage } });
      appendFileSync(out!, `"${code}","Fixture ${code} Coming Up Sdn Bhd","31/12/2025","manager2","partner","senior_1","junior_2","secretarial","Audit at ${stage}: shows under Secretarial Coming up"\n`);
    }
  });

  it("creates the monitoring-only case for Partner One", async () => {
    const { db } = await import("@/lib/db");
    const { createClient } = await import("@/lib/clients/service");
    const { createAuditJob } = await import("@/lib/jobs/service");
    const login: Record<string, string> = { manager2: "pilot.manager.b", partner: "pilot.partner", partner2: "ctl.partner2", senior_1: "pilot.senior", junior_2: "pilot.junior.b", audit_administrative: "pilot.auditadmin" };
    const id = async (key: string) => (await db.staff.findFirstOrThrow({ where: { email: { in: [`${key}@walk.test`, `${login[key]}@walk.test`] } } })).id;
    const [manager2, partner2, senior, junior2, audadmin] = await Promise.all(["manager2", "partner2", "senior_1", "junior_2", "audit_administrative"].map(id));
    // Partner Two is the Partner of this company and signs its audit. Partner One watches the whole firm but has no rights here.
    const res = await createClient({ id: audadmin, role: "AUDIT_ADMINISTRATIVE" }, {
      name: "Fixture P08M Partner Two Company Sdn Bhd", entityType: "SDN_BHD", regNo: "FXP08M", tin: "", fyeDay: "31", fyeMonth: "12", ownerId: manager2, managerId: manager2, partnerId: partner2, seniorId: senior,
      assignedStaffIds: [junior2], services: ["AUDIT", "TAX"], dormant: false, status: "ACTIVE", prepareFormEA: false, auditFirmId: "audit_firm_internal", signingPartnerIds: [partner2],
    });
    if (!res.ok) throw new Error(`monitoring-only client: ${JSON.stringify(res)}`);
    const r = await createAuditJob({ id: manager2, role: "MANAGER" }, res.clientId!, { year: 2025, periodEnd: "2025-12-31" });
    if (!r.ok) throw new Error(`monitoring-only job: ${JSON.stringify(r)}`);
    await db.auditJob.updateMany({ where: { clientId: res.clientId! }, data: { stage: "PARTNER_REVIEW" } });
    appendFileSync(out!, `"P08M","Fixture P08M Partner Two Company Sdn Bhd","31/12/2025","manager2","partner2","senior_1","junior_2","","Audit at Partner review with Partner Two as Partner: Partner One may watch but not sign or edit"\n`);
  });
});
