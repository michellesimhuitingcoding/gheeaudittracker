import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { EntityType, Role, TaxForm } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { recordMitrs } from "@/lib/jobs/completion";
import { recordTaxDespatch } from "@/lib/jobs/despatch";
import { completeTaxAdminStep, createTaxJob, moveTaxStage } from "@/lib/tax/service";
import { TAX_FORM_LABELS } from "@/lib/tax/forms";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, partner: Person, senior: Person, auditAdmin: Person, admin: Person;
async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `AF-${id}`, name, email: `af-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
const company = (entityType: EntityType, fye = { fyeDay: 31, fyeMonth: 12 }) =>
  db.client.create({ data: { name: `AF ${entityType} ${tag()}`, entityType, ...fye, ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id, services: ["TAX"] } });
const move = (who: Person, jobId: string, fromStage: string, extra: Record<string, unknown> = {}) => moveTaxStage(who, jobId, { fromStage, progressNote: "Done", hours: "0", nextAction: "Next", reviewNote: "Reviewed", submittedOn: "2026-12-15", ...extra });

beforeAll(async () => {
  manager = await staff("MANAGER", "AF Manager");
  partner = await staff("PARTNER", "AF Partner");
  senior = await staff("SENIOR_1", "AF Senior");
  auditAdmin = await staff("AUDIT_ADMIN_ASSISTANT", "AF Audit Admin");
  admin = await staff("ADMIN", "AF Admin");
});

const ALL = Object.keys(TAX_FORM_LABELS) as TaxForm[];

describe("every existing tax form type still opens (database)", () => {
  it("covers all 26 form codes (the 25 originals plus CP204B)", () => {
    expect(ALL).toHaveLength(26);
  });
  it("opens each form, with its own identity and the due date the rules give", async () => {
    const co = await company("SDN_BHD");
    for (const form of ALL) {
      const extra = form === "OTHER" ? { title: "Stamp duty advice" } : form === "FORM_Q" || form === "FORM_N" ? { noticeDate: "2026-11-01" } : {};
      const result = await createTaxJob(manager, co.id, { form, year: 2026, ...extra });
      // Form C waits for the audit's final review when the company also has an audit job; this company has none.
      expect(result, form).toMatchObject({ ok: true });
    }
    const jobs = await db.taxJob.findMany({ where: { clientId: co.id } });
    expect(new Set(jobs.map((job) => job.form)).size).toBe(26);
    // Calendar-year forms carry no financial period; year-end forms do.
    for (const form of ["FORM_E", "FORM_EA", "CP58", "FORM_BE", "FORM_M"] as const) expect(jobs.find((job) => job.form === form)?.periodId, form).toBeNull();
    expect(jobs.find((job) => job.form === "FORM_C")?.periodId).not.toBeNull();
    expect(jobs.find((job) => job.form === "FORM_C")?.dueDate?.toISOString().slice(0, 10)).toBe("2027-07-31");
    expect(jobs.find((job) => job.form === "FORM_E")?.dueDate?.toISOString().slice(0, 10)).toBe("2027-04-30");
    expect(jobs.find((job) => job.form === "CP204")).toBeTruthy();
    // CP204 opens its three revision reminders; CP204A is its own job.
    const cp204 = jobs.find((job) => job.form === "CP204")!;
    expect(await db.taxRevisionReminder.count({ where: { taxJobId: cp204.id } })).toBe(3);
  });
});

describe("enterprise and sole proprietor: preparation to despatch (database)", () => {
  it.each(["ENTERPRISE", "INDIVIDUAL"] as const)("runs a %s Form B from documents to review, submission, printing, billing and despatch, without a Partner step", async (entityType) => {
    const ent = await company(entityType);
    expect(await createTaxJob(manager, ent.id, { form: "FORM_B", year: 2026 })).toMatchObject({ ok: true });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: ent.id } });
    const stages: string[] = [job.stage];
    const step = async (who: Person, extra: Record<string, unknown> = {}) => {
      const current = (await db.taxJob.findUniqueOrThrow({ where: { id: job.id } })).stage;
      expect(await move(who, job.id, current, extra), current).toMatchObject({ ok: true });
      stages.push((await db.taxJob.findUniqueOrThrow({ where: { id: job.id } })).stage);
    };
    await step(senior); // docs in -> preparing
    expect(await move(senior, job.id, "PREPARING")).toMatchObject({ ok: false });
    await step(senior, { reconciled: "on" }); // preparing -> manager review, with the reconciliation confirmed
    await step(manager); // manager review -> (no partner) client ok
    await step(senior); // client ok -> filed
    await step(senior); // filed (submission) -> printing
    expect(stages).toEqual(["DOCS_IN", "PREPARING", "MANAGER_REVIEW", "CLIENT_OK", "FILED", "PRINTING"]);
    expect(stages).not.toContain("PARTNER_REVIEW");
    expect((await db.taxJob.findUniqueOrThrow({ where: { id: job.id } })).submittedOn).not.toBeNull();
    expect(await completeTaxAdminStep(auditAdmin, job.id, "PRINTING", "2026-12-16")).toMatchObject({ ok: true });
    expect(await completeTaxAdminStep(admin, job.id, "BILL", "2026-12-17")).toMatchObject({ ok: true });
    expect((await db.taxJob.findUniqueOrThrow({ where: { id: job.id } })).stage).toBe("DESPATCH");
    expect(await recordTaxDespatch(senior, job.id, { date: new Date().toISOString().slice(0, 10) })).toMatchObject({ ok: true });
  });

  it("runs a Form PT to MITRS as its own step, with the despatch-free forms left alone", async () => {
    const plt = await company("PLT", { fyeDay: 31, fyeMonth: 3 });
    expect(await createTaxJob(manager, plt.id, { form: "FORM_PT", year: 2026 })).toMatchObject({ ok: true });
    const job = await db.taxJob.findFirstOrThrow({ where: { clientId: plt.id } });
    await db.taxJob.update({ where: { id: job.id }, data: { stage: "FILED", submittedOn: new Date("2026-12-15T00:00:00Z") } });
    // Filing does not record MITRS; the PT job waits for its own MITRS date.
    expect(await move(senior, job.id, "FILED")).toMatchObject({ ok: false });
    expect(await recordMitrs(senior, job.id, "2026-12-20")).toMatchObject({ ok: true });
    expect((await db.taxJob.findUniqueOrThrow({ where: { id: job.id } })).mitrsUploadedAt?.toISOString().slice(0, 10)).toBe("2026-12-20");
  });
});

describe("a company that changes its year end (database)", () => {
  it("opens a Form C for each financial period with its own due date, and keeps CP204 and Form E separate", async () => {
    const co = await company("SDN_BHD", { fyeDay: 31, fyeMonth: 12 });
    expect(await createTaxJob(manager, co.id, { form: "FORM_C", year: 2026, periodEnd: "2026-06-30" })).toMatchObject({ ok: true });
    expect(await createTaxJob(manager, co.id, { form: "FORM_C", year: 2026, periodEnd: "2026-12-31" })).toMatchObject({ ok: true });
    const forms = await db.taxJob.findMany({ where: { clientId: co.id, form: "FORM_C" }, orderBy: { periodEnd: "asc" } });
    expect(forms.map((job) => job.periodEnd.toISOString().slice(0, 10))).toEqual(["2026-06-30", "2026-12-31"]);
    // Form C is due seven months after the end of its own period.
    expect(forms.map((job) => job.dueDate?.toISOString().slice(0, 10))).toEqual(["2027-01-31", "2027-07-31"]);
    expect(forms[0].periodId).not.toBe(forms[1].periodId);
    expect(await createTaxJob(manager, co.id, { form: "FORM_E", year: 2026 })).toMatchObject({ ok: true });
    expect((await db.taxJob.findFirstOrThrow({ where: { clientId: co.id, form: "FORM_E" } })).periodId).toBeNull();
  });
});
