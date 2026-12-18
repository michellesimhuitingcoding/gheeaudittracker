import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { EntityType, Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { setTimeLock } from "@/lib/timesheet/billing";
import { raiseTaxDespatchChecks, recordTaxDespatch } from "@/lib/jobs/despatch";
import { openTaxJobWhere } from "@/lib/tax/forms";
import { setTaxJobBudget } from "@/lib/timecost/service";
import { addTimesheetEntry } from "@/lib/timesheet/service";
import {
  answerRevisionReminder,
  createTaxJob,
  moveTaxStage,
  openDueFormEJobs,
  openFormEJobs,
  openRevisionReminders,
  raiseRevisionReminders,
  resetTaxDueDate,
  setRevisionDueDate,
  setFormEFields,
  setTaxDocsReceived,
  setSubmittedDate,
  setTaxPaidDate,
  setTaxDueDate,
  setTaxExtras,
  completeTaxAdminStep,
} from "@/lib/tax/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, partner: Person, senior: Person, junior: Person, outsider: Person, admin: Person, master: Person;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const member = await db.staff.create({
    data: { staffId: `X-${id}`, name, email: `x-${id}@example.com`, role, passwordHash: "x" },
  });
  return { id: member.id, role };
}

async function client(entityType: EntityType, extra: Record<string, unknown> = {}) {
  return db.client.create({
    data: {
      name: `Tax Co ${tag()}`,
      entityType,
      fyeDay: 31,
      fyeMonth: 12,
      ownerId: manager.id,
      managerId: manager.id,
      partnerId: partner.id,
      seniorId: senior.id,
      services: ["TAX"],
      assignedStaff: { create: [{ staffId: junior.id }] },
      ...extra,
    },
  });
}

const move = (actor: Person, jobId: string, fromStage: string, extra: Record<string, unknown> = {}) =>
  moveTaxStage(actor, jobId, {
    fromStage,
    progressNote: "Done",
    hours: "1",
    // Only the submission move reads this.
    submittedOn: "2026-01-05",
    nextAction: "Next",
    ...extra,
  });

beforeAll(async () => {
  manager = await staff("MANAGER", "Tax Manager");
  partner = await staff("PARTNER", "Tax Partner");
  senior = await staff("SENIOR_1", "Tax Senior");
  junior = await staff("JUNIOR_1", "Tax Junior");
  outsider = await staff("SENIOR_2", "Tax Outsider");
  admin = await staff("ADMIN", "Tax Admin");
  master = await staff("MASTER_ADMIN", "Tax Master");
});

describe("tax jobs (database)", () => {
  it("creates a job with the due date worked out from the year end", async () => {
    const sdn = await client("SDN_BHD", { fyeDay: 30, fyeMonth: 6 });
    expect(await createTaxJob(manager, sdn.id, { form: "FORM_C", year: "2026" })).toMatchObject({ ok: true });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: sdn.id } });
    expect(job.periodEnd.toISOString().slice(0, 10)).toBe("2026-06-30");
    expect(job.dueDate?.toISOString().slice(0, 10)).toBe("2027-01-31");
    expect(job.stage).toBe("PREPARING");

    expect(await createTaxJob(manager, sdn.id, { form: "FORM_C", year: "2026" })).toMatchObject({ ok: false });
    expect(await createTaxJob(outsider, sdn.id, { form: "CP204", year: "2026" })).toMatchObject({ ok: false });
    expect(await createTaxJob(manager, sdn.id, { form: "OTHER", year: "2026" })).toMatchObject({
      ok: false,
      fieldErrors: { title: ["Name the tax service."] },
    });
    expect(await createTaxJob(manager, sdn.id, { form: "OTHER", year: "2026", title: "RPGT" })).toMatchObject({ ok: true });
    const audit = await db.auditLog.findFirst({ where: { action: "TAX_JOB_CREATED", entityId: job.id } });
    expect(audit).not.toBeNull();
  });

  it("opens a Form PT for a PLT and an appeal due 30 days after the notice", async () => {
    const plt = await client("PLT", { fyeDay: 31, fyeMonth: 3 });
    expect(await createTaxJob(manager, plt.id, { form: "FORM_PT", year: 2026 })).toMatchObject({ ok: true });
    const pt = await db.taxJob.findFirstOrThrow({ where: { clientId: plt.id, form: "FORM_PT" } });
    expect(pt.dueDate?.toISOString().slice(0, 10)).toBe("2026-10-31");

    expect(await createTaxJob(manager, plt.id, { form: "FORM_Q", year: 2025 })).toMatchObject({
      ok: false,
      fieldErrors: { noticeDate: ["Enter the date on the assessment notice."] },
    });
    expect(await createTaxJob(manager, plt.id, { form: "FORM_Q", year: 2025, noticeDate: "2026-12-01" })).toMatchObject({ ok: true });
    const q = await db.taxJob.findFirstOrThrow({ where: { clientId: plt.id, form: "FORM_Q" } });
    expect(q.dueDate?.toISOString().slice(0, 10)).toBe("2026-12-31");
    expect(q.noticeDate?.toISOString().slice(0, 10)).toBe("2026-12-01");
    for (const form of ["CP37", "FORM_TA", "CP22"] as const) {
      expect(await createTaxJob(manager, plt.id, { form, year: 2026 })).toMatchObject({ ok: true });
    }
  });

  it("refuses a client without the Tax service", async () => {
    const noTax = await client("SDN_BHD", { services: ["AUDIT"] });
    expect(await createTaxJob(manager, noTax.id, { form: "FORM_C", year: 2026 })).toMatchObject({
      ok: false,
      error: "This client does not have the Tax service.",
    });
  });

  it("moves a company through Partner Review, and an enterprise straight past it", async () => {
    const sdn = await client("SDN_BHD");
    await createTaxJob(manager, sdn.id, { form: "FORM_C", year: 2026 });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: sdn.id } });

    expect(await move(outsider, job.id, "PREPARING")).toMatchObject({ ok: false });
    expect(await move(manager, job.id, "PREPARING")).toMatchObject({ ok: false });
    expect(await move(senior, job.id, "PREPARING")).toMatchObject({ ok: true });
    expect(await move(manager, job.id, "MANAGER_REVIEW")).toMatchObject({ ok: false }); // review note
    expect(await move(manager, job.id, "MANAGER_REVIEW", { reviewNote: "Checked" })).toMatchObject({ ok: true });
    expect((await db.taxJob.findUniqueOrThrow({ where: { id: job.id } })).stage).toBe("PARTNER_REVIEW");
    expect(await move(manager, job.id, "PARTNER_REVIEW", { reviewNote: "x" })).toMatchObject({ ok: false });
    expect(await move(partner, job.id, "PARTNER_REVIEW", { reviewNote: "Signed off" })).toMatchObject({ ok: true });
    expect((await db.taxJob.findUniqueOrThrow({ where: { id: job.id } })).stage).toBe("FINALISATION");
    expect(await move(junior, job.id, "PREPARING")).toMatchObject({ ok: false }); // stale
    expect(await move(junior, job.id, "FINALISATION")).toMatchObject({ ok: false });
    expect(await move(manager, job.id, "FINALISATION")).toMatchObject({ ok: true });
    expect((await db.taxJob.findUniqueOrThrow({ where: { id: job.id } })).stage).toBe("CLIENT_OK");
    expect(await db.taxStageChange.count({ where: { jobId: job.id } })).toBe(4);

    // While the year's audit is not past final review, its Form C cannot be opened by hand.
    const audited = await client("SDN_BHD");
    const audit = await db.auditJob.create({ data: { clientId: audited.id, year: 2026, stage: "FINAL_REVIEW", createdById: manager.id } });
    expect(await createTaxJob(manager, audited.id, { form: "FORM_C", year: 2026 })).toMatchObject({ ok: false });
    await db.auditJob.update({ where: { id: audit.id }, data: { stage: "PRINTING" } });
    expect(await createTaxJob(manager, audited.id, { form: "FORM_C", year: 2026 })).toMatchObject({ ok: true });

    const ent = await client("ENTERPRISE");
    await createTaxJob(manager, ent.id, { form: "FORM_B", year: 2026 });
    const bJob = await db.taxJob.findFirstOrThrow({ where: { clientId: ent.id } });
    expect(bJob.dueDate?.toISOString().slice(0, 10)).toBe("2027-06-30");
    await move(senior, bJob.id, "DOCS_IN");
    await move(senior, bJob.id, "PREPARING");
    await move(manager, bJob.id, "MANAGER_REVIEW", { reviewNote: "Checked" });
    expect((await db.taxJob.findUniqueOrThrow({ where: { id: bJob.id } })).stage).toBe("CLIENT_OK");
  });

  it("lets only the Master Admin change a due date, and keeps the calculated one", async () => {
    const sdn = await client("SDN_BHD");
    await createTaxJob(manager, sdn.id, { form: "FORM_C", year: 2026 });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: sdn.id } });

    expect(await setTaxDueDate(master, job.id, { dueDate: "2027-09-30", reason: "" })).toMatchObject({ ok: false });
    expect(await setTaxDueDate(master, job.id, { dueDate: "2027-09-30", reason: "LHDN extension notice" })).toMatchObject({ ok: true });
    let after = await db.taxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(after.dueDate?.toISOString().slice(0, 10)).toBe("2027-09-30");
    expect(after.calculatedDueDate?.toISOString().slice(0, 10)).toBe("2027-07-31");
    expect(after).toMatchObject({ dueDateReason: "LHDN extension notice", dueDateEditedById: master.id });

    for (const other of [admin, manager, senior]) {
      expect(await setTaxDueDate(other, job.id, { dueDate: "2027-10-30", reason: "r" })).toMatchObject({ ok: false });
      expect(await resetTaxDueDate(other, job.id)).toMatchObject({ ok: false });
    }
    expect(await resetTaxDueDate(master, job.id)).toMatchObject({ ok: true });
    after = await db.taxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(after.dueDate?.toISOString().slice(0, 10)).toBe("2027-07-31");
    expect(after.dueDateReason).toBeNull();
    expect(await db.auditLog.count({ where: { action: "TAX_DUE_DATE_CHANGED", entityId: job.id } })).toBe(2);

    // CP204 is due 30 days before its basis period starts.
    await createTaxJob(manager, sdn.id, { form: "CP204", year: 2026 });
    expect((await db.taxJob.findFirstOrThrow({ where: { clientId: sdn.id, form: "CP204" } })).dueDate?.toISOString().slice(0, 10)).toBe(
      "2025-12-02",
    );

    // A form the system cannot calculate starts blank and staff set it.
    await createTaxJob(manager, sdn.id, { form: "CP204A", year: 2026, title: "" });
    const cp = await db.taxJob.findFirstOrThrow({ where: { clientId: sdn.id, form: "CP204A" } });
    expect(cp.dueDate).toBeNull();
    expect(await resetTaxDueDate(master, cp.id)).toMatchObject({ ok: false });
    expect(await setTaxDueDate(master, cp.id, { dueDate: "2026-11-30", reason: "Firm rule" })).toMatchObject({ ok: true });
  });

  it("tracks the EA statement and rental income on a Form BE job", async () => {
    const person = await client("INDIVIDUAL");
    await createTaxJob(manager, person.id, { form: "FORM_BE", year: 2026 });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: person.id } });
    expect(job.eaStatus).toBe("NOT_YET");
    expect(job.dueDate?.toISOString().slice(0, 10)).toBe("2027-04-30");

    const ok = { eaStatus: "RECEIVED", hasRentalIncome: true, rentalStatementDone: true };
    expect(await setTaxExtras(outsider, job.id, ok)).toMatchObject({ ok: false });
    expect(await setTaxExtras(senior, job.id, ok)).toMatchObject({ ok: true });
    expect(await db.taxJob.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({
      eaStatus: "RECEIVED",
      hasRentalIncome: true,
      rentalStatementDone: true,
    });
    // No rental income means the statement cannot be marked done.
    await setTaxExtras(senior, job.id, { eaStatus: "PREPARED_BY_US", hasRentalIncome: false, rentalStatementDone: true });
    expect((await db.taxJob.findUniqueOrThrow({ where: { id: job.id } })).rentalStatementDone).toBe(false);

    const sdn = await client("SDN_BHD");
    await createTaxJob(manager, sdn.id, { form: "FORM_C", year: 2026 });
    const cJob = await db.taxJob.findFirstOrThrow({ where: { clientId: sdn.id } });
    expect(await setTaxExtras(senior, cJob.id, ok)).toMatchObject({ ok: false });
  });

  it("sets the Form E fields and opens one job per client we file for", async () => {
    const withStaff = await client("SDN_BHD");
    const theirs = await client("SDN_BHD");
    const nobody = await client("SDN_BHD");
    const nilReturn = await client("SDN_BHD");
    expect(await setFormEFields(outsider, withStaff.id, { hasEmployees: "YES", formEService: "OURS" })).toMatchObject({ ok: true });
    expect(await setFormEFields(junior, withStaff.id, { hasEmployees: "YES", formEService: "OURS" })).toMatchObject({ ok: true });
    expect(await setFormEFields(admin, theirs.id, { hasEmployees: "YES", formEService: "CLIENT" })).toMatchObject({ ok: true });
    // No staff and no E number: nothing to file, so we cannot be set to file it.
    expect(await setFormEFields(manager, nobody.id, { hasEmployees: "NO", formEService: "OURS" })).toMatchObject({
      ok: false,
      fieldErrors: { formEService: expect.any(Array) },
    });
    expect(await setFormEFields(manager, nobody.id, { hasEmployees: "NO", formEService: "" })).toMatchObject({ ok: true });
    // An E number with no staff still needs an empty return.
    expect(await setFormEFields(manager, nilReturn.id, { hasEmployees: "NO", employerENo: "E9988776", formEService: "OURS" })).toMatchObject({ ok: true });

    expect(await openFormEJobs(senior, 2026)).toMatchObject({ ok: false });
    expect(await openFormEJobs(manager, 2026)).toMatchObject({ ok: true });
    // (Saving the fields in December opens nothing by itself; 2026 is opened here by hand.)
    const year2026 = { form: "FORM_E" as const, periodEnd: new Date("2026-12-31") };
    expect(await db.taxJob.count({ where: { clientId: withStaff.id, ...year2026 } })).toBe(1);
    expect(await db.taxJob.count({ where: { clientId: nilReturn.id, ...year2026 } })).toBe(1);
    expect(await db.taxJob.count({ where: { clientId: { in: [theirs.id, nobody.id] }, form: "FORM_E" } })).toBe(0);
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: withStaff.id, ...year2026 } });
    expect(job.dueDate?.toISOString().slice(0, 10)).toBe("2027-04-30");
    expect(await openFormEJobs(manager, 2026)).toMatchObject({ ok: true, message: "Every Form E job for 2026 is already open." });

    // Submitting a Form E we file asks the Manager for the amount to bill.
    await db.taxJob.update({ where: { id: job.id }, data: { stage: "CLIENT_OK" } });
    expect(await moveTaxStage(junior, job.id, { fromStage: "CLIENT_OK", submittedOn: "2026-03-02" })).toMatchObject({ ok: true });
    expect(await db.notification.count({ where: { taxJobId: job.id, kind: "TIME_TO_BILL", recipientId: manager.id } })).toBe(1);
  });

  it("opens Form E by itself: when the fields are saved, and in the daily job", async () => {
    // Before 1 February nothing opens; from 1 February the year just ended does.
    const later = await client("SDN_BHD");
    await db.client.update({ where: { id: later.id }, data: { hasEmployees: "YES", formEService: "OURS" } });
    expect(await openDueFormEJobs("2027-01-15")).toBe(0);
    const opened = await openDueFormEJobs("2027-03-01");
    expect(opened).toBeGreaterThanOrEqual(1);
    const made = await db.taxJob.findFirstOrThrow({ where: { clientId: later.id, form: "FORM_E" } });
    expect(made.periodEnd.toISOString().slice(0, 10)).toBe("2026-12-31");
    expect(made.createdById).toBe(manager.id);
    expect(await openDueFormEJobs("2027-03-02")).toBe(0); // never twice
  });
});

describe("CP204 revise reminders", () => {
  it("opens three reminders, lets staff move the date and records the client's answer", async () => {
    const sdn = await client("SDN_BHD");
    await createTaxJob(manager, sdn.id, { form: "CP204", year: 2099 });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: sdn.id, form: "CP204" } });
    const reminders = await db.taxRevisionReminder.findMany({ where: { taxJobId: job.id }, orderBy: { month: "asc" } });
    expect(reminders.map((row) => row.month)).toEqual([6, 9, 11]);
    expect(reminders[0].dueOn.toISOString().slice(0, 10)).toBe("2099-06-15");
    expect(await raiseRevisionReminders("2098-01-01")).toBe(0); // nothing missing, nothing added

    // Staff, audit admin and managers can act. Master Admin and Partner are not in that list.
    expect(await setRevisionDueDate(master, reminders[0].id, { dueOn: "2099-06-10" })).toMatchObject({ ok: false });
    expect(await setRevisionDueDate(senior, reminders[0].id, { dueOn: "not a date" })).toMatchObject({ ok: false });
    expect(await setRevisionDueDate(senior, reminders[0].id, { dueOn: "2099-06-10" })).toMatchObject({ ok: true });
    const moved = await db.taxRevisionReminder.findUniqueOrThrow({ where: { id: reminders[0].id } });
    expect(moved.dueOn.toISOString().slice(0, 10)).toBe("2099-06-10");
    expect(moved.calculatedDueOn.toISOString().slice(0, 10)).toBe("2099-06-15");

    // It shows to the client's manager from the day it opens, until answered.
    expect((await openRevisionReminders(manager, "2099-04-30")).filter((row) => row.taxJobId === job.id)).toHaveLength(0);
    expect((await openRevisionReminders(manager, "2099-05-01")).filter((row) => row.taxJobId === job.id)).toHaveLength(1);

    expect((await openRevisionReminders(manager, "2099-06-20")).filter((row) => row.taxJobId === job.id)).toHaveLength(1); // still open to month end
    expect((await openRevisionReminders(manager, "2099-07-01")).filter((row) => row.taxJobId === job.id)).toHaveLength(0); // month passed
    expect(await answerRevisionReminder(partner, reminders[0].id, { answer: "REVISED" })).toMatchObject({ ok: false });
    expect(await answerRevisionReminder(manager, reminders[0].id, { answer: "REVISED" })).toMatchObject({ ok: false }); // needs the date
    expect(await answerRevisionReminder(manager, reminders[0].id, { answer: "REVISED", submittedOn: "2026-01-05", hours: "2" })).toMatchObject({ ok: true });
    const revision = await db.taxJob.findFirstOrThrow({ where: { clientId: sdn.id, form: "CP204A" } });
    expect(revision.stage).toBe("DONE");
    expect(revision.submittedOn?.toISOString().slice(0, 10)).toBe("2026-01-05");
    expect(await answerRevisionReminder(manager, reminders[0].id, { answer: "NO_CHANGE" })).toMatchObject({ ok: false });
    expect(await db.taxJob.count({ where: { clientId: sdn.id, form: "CP204A", title: "6th month revision" } })).toBe(1);
    expect((await openRevisionReminders(manager, "2099-05-01")).filter((row) => row.taxJobId === job.id)).toHaveLength(0);

    expect(await answerRevisionReminder(senior, reminders[1].id, { answer: "NO_CHANGE" })).toMatchObject({ ok: true });
    expect(await db.taxJob.count({ where: { clientId: sdn.id, form: "CP204A" } })).toBe(1);
  });

  it("adds reminders to a CP204 job that has none", async () => {
    const sdn = await client("SDN_BHD");
    await createTaxJob(manager, sdn.id, { form: "CP204", year: 2098 });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: sdn.id, form: "CP204" } });
    await db.taxRevisionReminder.deleteMany({ where: { taxJobId: job.id } });
    expect(await raiseRevisionReminders("2097-01-01")).toBeGreaterThanOrEqual(3);
    expect(await db.taxRevisionReminder.count({ where: { taxJobId: job.id } })).toBe(3);
  });
});

describe("tax job notifications, documents received and timesheet lock", () => {
  const notes = (taxJobId: string, kind: string) => db.notification.findMany({ where: { taxJobId, kind: kind as never } });

  it("tells the client's PIC and assigned staff about a new tax job, not the person who made it", async () => {
    const sdn = await client("SDN_BHD");
    await createTaxJob(manager, sdn.id, { form: "FORM_C", year: 2026 });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: sdn.id } });
    const told = (await notes(job.id, "JOB_ASSIGNED")).map((row) => row.recipientId).sort();
    expect(told).toEqual([senior.id, junior.id].sort());
  });

  it("lets Admin mark documents received and tells the Manager", async () => {
    const sdn = await client("SDN_BHD");
    await createTaxJob(manager, sdn.id, { form: "FORM_C", year: 2026 });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: sdn.id } });
    expect(await setTaxDocsReceived(outsider, job.id, true)).toMatchObject({ ok: false });
    expect(await setTaxDocsReceived(admin, job.id, true)).toMatchObject({ ok: true });
    expect(await setTaxDocsReceived(admin, job.id, true)).toMatchObject({ ok: true, message: "Already marked received." });
    const told = await notes(job.id, "DOCS_RECEIVED");
    expect(told.map((row) => row.recipientId)).toEqual([manager.id]);
    const saved = await db.taxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(saved.docsReceivedById).toBe(admin.id);
    expect(await setTaxDocsReceived(admin, job.id, false)).toMatchObject({ ok: true });
    expect((await db.taxJob.findUniqueOrThrow({ where: { id: job.id } })).docsReceivedAt).toBeNull();
    expect(await notes(job.id, "DOCS_RECEIVED")).toHaveLength(1); // taking the tick off tells no one
  });

  it("tells the Manager at Manager Review and the Partner at Partner Review, and closes the turn after", async () => {
    const sdn = await client("SDN_BHD");
    await createTaxJob(manager, sdn.id, { form: "FORM_C", year: 2026 });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: sdn.id } });
    await move(senior, job.id, "DOCS_IN");
    await move(senior, job.id, "PREPARING");
    const review = await notes(job.id, "MANAGER_REVIEW");
    expect(review.map((row) => [row.recipientId, row.closedAt === null])).toEqual([[manager.id, true]]);

    await move(manager, job.id, "MANAGER_REVIEW", { reviewNote: "Computation checked" });
    expect((await notes(job.id, "MANAGER_REVIEW"))[0].closedAt).not.toBeNull();
    expect((await notes(job.id, "PARTNER_REVIEW")).map((row) => row.recipientId)).toEqual([partner.id]);
  });

  it("budgets, locks and freezes the timecost like an audit job", async () => {
    const sdn = await client("SDN_BHD");
    await createTaxJob(manager, sdn.id, { form: "FORM_C", year: 2026 });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: sdn.id } });
    const log = (hours: string) =>
      addTimesheetEntry(senior, { date: "2026-01-05", category: "WORK", jobId: "", taxJobId: job.id, hours, note: "Computation" });

    expect(await setTaxJobBudget(junior, job.id, { budgetHours: "10", budgetCost: "1000" })).toMatchObject({ ok: false });
    expect(await setTaxJobBudget(manager, job.id, { budgetHours: "10", budgetCost: "1000" })).toMatchObject({ ok: true });
    expect(Number((await db.taxJob.findUniqueOrThrow({ where: { id: job.id } })).budgetHours)).toBe(10);

    expect(await log("2")).toMatchObject({ ok: true });
    expect(await setTimeLock(senior, { taxJobId: job.id }, true)).toMatchObject({ ok: false });
    expect(await setTimeLock(manager, { taxJobId: job.id }, true, new Date("2026-01-05T04:00:00Z"))).toMatchObject({ ok: true });
    expect(await log("1")).toMatchObject({ ok: false });
    expect(await setTimeLock(manager, { taxJobId: job.id }, false)).toMatchObject({ ok: true });
    expect(await log("1")).toMatchObject({ ok: true });
  });
});

describe("Enterprise closing steps (database)", () => {
  it("runs filed → printing and billing (either order) → despatch, each by the right person, with dates", async () => {
    const auditAdmin = await staff("AUDIT_ADMIN_ASSISTANT", "Tax Audit Admin");
    const biller = await staff("ADMIN", "Tax Biller");
    const ent = await client("ENTERPRISE");
    expect(await createTaxJob(manager, ent.id, { form: "FORM_B", year: "2026" })).toMatchObject({ ok: true });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: ent.id } });
    await db.taxJob.update({ where: { id: job.id }, data: { stage: "FILED" } });

    // Staff send it for printing; people outside the client cannot.
    expect(await move(outsider, job.id, "FILED")).toMatchObject({ ok: false });
    expect(await move(senior, job.id, "FILED")).toMatchObject({ ok: true });
    expect((await db.taxJob.findUniqueOrThrow({ where: { id: job.id } })).stage).toBe("PRINTING");
    // Audit Admin and Admin are both told at once.
    const open = (recipientId: string) => db.notification.count({ where: { taxJobId: job.id, recipientId, kind: "YOUR_TURN", closedAt: null } });
    expect(await open(auditAdmin.id)).toBe(1);
    expect(await open(biller.id)).toBe(1);

    // Each does their own step with a date, in either order. Billing first this time.
    expect(await completeTaxAdminStep(auditAdmin, job.id, "BILL", "2026-12-12")).toMatchObject({ ok: false });
    expect(await completeTaxAdminStep(biller, job.id, "PRINTING", "2026-12-10")).toMatchObject({ ok: false });
    expect(await completeTaxAdminStep(biller, job.id, "BILL", "2999-01-01")).toMatchObject({ ok: false, fieldErrors: { date: expect.any(Array) } });
    expect(await completeTaxAdminStep(biller, job.id, "BILL", "2026-12-12")).toMatchObject({ ok: true });
    expect((await db.taxJob.findUniqueOrThrow({ where: { id: job.id } })).stage).toBe("PRINTING");
    expect(await open(biller.id)).toBe(0);
    expect(await open(auditAdmin.id)).toBe(1);
    expect(await completeTaxAdminStep(biller, job.id, "BILL", "2026-12-13")).toMatchObject({ ok: false, error: "The billing is already recorded." });
    expect(await completeTaxAdminStep(auditAdmin, job.id, "PRINTING", "2026-12-10")).toMatchObject({ ok: true });
    const billed = await db.taxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(billed.stage).toBe("DESPATCH");
    expect([billed.printedAt?.toISOString().slice(0, 10), billed.billedAt?.toISOString().slice(0, 10)]).toEqual(["2026-12-10", "2026-12-12"]);
    expect(await db.notification.count({ where: { taxJobId: job.id, recipientId: senior.id, kind: "YOUR_TURN", closedAt: null, message: { contains: "record the despatch" } } })).toBe(1);

    // Only the person in charge records the despatch, once. That finishes the job.
    const today = new Date().toISOString().slice(0, 10);
    expect(await recordTaxDespatch(outsider, job.id, { date: today })).toMatchObject({ ok: false });
    expect(await recordTaxDespatch(biller, job.id, { date: today })).toMatchObject({ ok: false, error: "Your role does not record despatch." });
    expect(await recordTaxDespatch(senior, job.id, { date: today })).toMatchObject({ ok: true });
    expect(await recordTaxDespatch(senior, job.id, { date: today })).toMatchObject({ ok: false, error: "The despatch is already recorded." });
    const done = await db.taxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(done).toMatchObject({ stage: "DESPATCH", despatchedById: senior.id });
    expect(await db.taxJob.count({ where: { id: job.id, ...openTaxJobWhere } })).toBe(0);
  });

  it("warns the person in charge once when the despatch is not confirmed for a month", async () => {
    const ent = await client("ENTERPRISE");
    const job = await db.taxJob.create({
      data: { clientId: ent.id, form: "FORM_B", periodEnd: new Date("2025-12-31"), stage: "DESPATCH", createdById: manager.id, createdAt: new Date(Date.now() - 50 * 86_400_000) },
    });
    await db.taxStageChange.create({
      data: { jobId: job.id, fromStage: "BILL", toStage: "DESPATCH", byId: admin.id, at: new Date(Date.now() - 31 * 86_400_000), progressNote: "Bill raised.", hours: 0, nextAction: "Despatch" },
    });
    const warnings = () => db.notification.count({ where: { taxJobId: job.id, kind: "DESPATCH_CHECK" } });
    await raiseTaxDespatchChecks();
    expect(await warnings()).toBe(1);
    await raiseTaxDespatchChecks(new Date(Date.now() + 60 * 86_400_000));
    expect(await warnings()).toBe(1);
  });
});

describe("despatch reminder after 15 days (database)", () => {
  it("waits for 15 days, not before", async () => {
    const ent = await client("ENTERPRISE");
    const make = async (daysAgo: number) => {
      const job = await db.taxJob.create({
        data: { clientId: ent.id, form: "FORM_B", periodEnd: new Date(`${2000 + daysAgo}-12-31`), stage: "DESPATCH", createdById: manager.id, createdAt: new Date(Date.now() - 40 * 86_400_000) },
      });
      await db.taxStageChange.create({
        data: { jobId: job.id, fromStage: "BILL", toStage: "DESPATCH", byId: admin.id, at: new Date(Date.now() - daysAgo * 86_400_000), progressNote: "Bill raised.", hours: 0, nextAction: "Despatch" },
      });
      return job.id;
    };
    const recent = await make(10);
    const older = await make(16);
    await raiseTaxDespatchChecks();
    const count = (taxJobId: string) => db.notification.count({ where: { taxJobId, kind: "DESPATCH_CHECK" } });
    expect(await count(recent)).toBe(0);
    expect(await count(older)).toBe(1);
  });
});

describe("submitting a tax form (database)", () => {
  it("records the date and puts the hours on the timesheet", async () => {
    const sdn = await client("SDN_BHD");
    await createTaxJob(manager, sdn.id, { form: "FORM_C", year: 2026 });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: sdn.id } });
    await db.taxJob.update({ where: { id: job.id }, data: { stage: "CLIENT_OK" } });

    expect(await move(senior, job.id, "CLIENT_OK", { submittedOn: "" })).toMatchObject({ ok: false, fieldErrors: { submittedOn: expect.anything() } });
    expect(await move(senior, job.id, "CLIENT_OK", { submittedOn: "2026-01-05", hours: "1.5", progressNote: undefined })).toMatchObject({ ok: true });
    const after = await db.taxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(after.submittedOn?.toISOString().slice(0, 10)).toBe("2026-01-05");
    const logged = await db.timesheetEntry.findFirstOrThrow({ where: { taxJobId: job.id } });
    expect(logged).toMatchObject({ staffId: senior.id, category: "WORK", note: "Form C submitted." });
    expect(Number(logged.hours)).toBe(1.5);

    expect(await setTaxPaidDate(outsider, job.id, "2026-01-07")).toMatchObject({ ok: false });
    expect(await setTaxPaidDate(senior, job.id, "2099-01-07")).toMatchObject({ ok: false });
    expect(await setTaxPaidDate(senior, job.id, "2026-01-07")).toMatchObject({ ok: true });
    expect((await db.taxJob.findUniqueOrThrow({ where: { id: job.id } })).taxPaidOn?.toISOString().slice(0, 10)).toBe("2026-01-07");

    expect(await setSubmittedDate(senior, job.id, "2026-01-06")).toMatchObject({ ok: false });
    expect(await setSubmittedDate(manager, job.id, "2026-01-06")).toMatchObject({ ok: true });
    expect(await db.timesheetEntry.count({ where: { taxJobId: job.id } })).toBe(1);
  });
});
