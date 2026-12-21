import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { archiveAudit, recordMitrs, recordXbrl } from "@/lib/jobs/completion";
import { completeSecretarialStep } from "@/lib/jobs/secretarial";
import { completeAdminStep, createAuditJob, moveAuditStage } from "@/lib/jobs/service";
import { driveToApproval } from "@/lib/preaudit/fixtures";
import { waitingOnMe } from "@/lib/home/waiting";
import { createTaxJob, moveTaxStage, openFormCForAudit } from "@/lib/tax/service";

type Person = { id: string; role: Role };
const tag = () => randomUUID().slice(0, 8);
let manager: Person, partner: Person, senior: Person, junior: Person, auditAdmin: Person, admin: Person, secretary: Person;

async function staff(role: Role, name: string): Promise<Person> {
  const id = tag();
  const row = await db.staff.create({ data: { staffId: `EN-${id}`, name, email: `en-${id}@example.com`, role, passwordHash: "x" } });
  return { id: row.id, role };
}
const auditMove = (who: Person, jobId: string, fromStage: string, extra: Record<string, unknown> = {}) =>
  moveAuditStage(who, jobId, { fromStage, progressNote: "Done", hours: "1", nextAction: "Next", ...extra });
const taxMove = (who: Person, jobId: string, fromStage: string, extra: Record<string, unknown> = {}) =>
  moveTaxStage(who, jobId, { fromStage, progressNote: "Done", hours: "1", nextAction: "Next", submittedOn: "2026-12-15", reviewNote: "Reviewed", ...extra });

beforeAll(async () => {
  manager = await staff("MANAGER", "EN Manager");
  partner = await staff("PARTNER", "EN Partner");
  senior = await staff("SENIOR_1", "EN Senior");
  junior = await staff("JUNIOR_1", "EN Junior");
  auditAdmin = await staff("AUDIT_ADMIN_ASSISTANT", "EN Audit Admin");
  admin = await staff("ADMIN", "EN Admin");
  secretary = await staff("SECRETARIAL", "EN Secretarial");
});

describe("a complete engagement, opening to MITRS, with the independent obligations alongside (database)", () => {
  it("runs Pre-Audit, every audit review, Form C, MBRS and MITRS as separate facts, and leaves CP204 and Form E untouched", async () => {
    const client = await db.client.create({
      data: {
        name: `EN Co ${tag()}`, entityType: "SDN_BHD", fyeDay: 31, fyeMonth: 12, ownerId: manager.id, managerId: manager.id, partnerId: partner.id, seniorId: senior.id,
        services: ["AUDIT", "TAX", "SECRETARIAL"], secretarialId: secretary.id, hasEmployees: "YES", formEService: "OURS", assignedStaff: { create: { staffId: junior.id } },
      },
    });
    const clientId = client.id;
    // Obligations that stand on their own: opened first, and never waiting for the audit or its Pre-Audit.
    expect(await createTaxJob(manager, clientId, { form: "CP204", year: 2027 })).toMatchObject({ ok: true });
    expect(await createTaxJob(manager, clientId, { form: "FORM_E", year: 2026 })).toMatchObject({ ok: true });
    const independent = await db.taxJob.findMany({ where: { clientId, form: { in: ["CP204", "FORM_E"] } }, orderBy: { createdAt: "asc" } });
    expect(independent.map((row) => row.form)).toEqual(["CP204", "FORM_E"]);
    const snapshot = JSON.stringify(independent.map((row) => [row.id, row.stage, row.dueDate, row.periodEnd, row.periodId]));
    // Form E is a calendar-year return: no financial period of its own.
    expect(independent.find((row) => row.form === "FORM_E")?.periodId).toBeNull();

    // 1. Open the audit, receive documents, reach Pre-audit.
    expect(await createAuditJob(manager, clientId, { year: 2026 })).toMatchObject({ ok: true });
    const audit = await db.auditJob.findFirstOrThrow({ where: { clientId } });
    expect(await auditMove(auditAdmin, audit.id, "", { hours: "0" })).toMatchObject({ ok: true });
    expect(await auditMove(senior, audit.id, "DOCUMENTS_RECEIVED")).toMatchObject({ ok: true });
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: audit.id } })).stage).toBe("PRE_AUDIT");
    // The job-page stage form cannot leave Pre-audit; only the Pre-Audit can.
    expect(await auditMove(partner, audit.id, "PRE_AUDIT")).toMatchObject({ ok: false });
    expect((await waitingOnMe(senior)).some((row) => row.href === `/jobs/${audit.id}/pre-audit`)).toBe(true);
    expect((await waitingOnMe(partner)).some((row) => row.href.includes(audit.id))).toBe(false);

    // 2. Pre-Audit: submit, Manager review, Partner approval. The one transition to Ready.
    expect(await driveToApproval({ picId: senior.id, managerId: manager.id, partnerId: partner.id }, audit.id)).toMatchObject({ ok: true });
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: audit.id } })).stage).toBe("READY");
    // Ready is not In progress: fieldwork starts only when the team moves it.
    expect(await auditMove(senior, audit.id, "READY")).toMatchObject({ ok: true });

    // 3. The familiar review stages, each by the right person.
    expect(await auditMove(senior, audit.id, "IN_PROGRESS")).toMatchObject({ ok: true });
    expect(await auditMove(manager, audit.id, "MANAGER_REVIEW", { reviewNote: "Reviewed" })).toMatchObject({ ok: true });
    expect(await auditMove(partner, audit.id, "PARTNER_REVIEW", { reviewNote: "Reviewed" })).toMatchObject({ ok: true });
    expect(await auditMove(senior, audit.id, "CLEAR_REVIEW")).toMatchObject({ ok: true });
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: audit.id } })).stage).toBe("FINAL_REVIEW");
    // No Form C yet: it opens when final review is finished.
    expect(await db.taxJob.count({ where: { clientId, form: "FORM_C" } })).toBe(0);
    expect(await auditMove(manager, audit.id, "FINAL_REVIEW")).toMatchObject({ ok: true });

    // 4. Form C opens once, on this audit's own period; asking again changes nothing.
    const formCs = await db.taxJob.findMany({ where: { clientId, form: "FORM_C" } });
    expect(formCs).toHaveLength(1);
    const auditAfter = await db.auditJob.findUniqueOrThrow({ where: { id: audit.id } });
    expect(formCs[0].periodId).toBe(auditAfter.periodId);
    expect(await db.$transaction((tx) => openFormCForAudit(tx, manager.id, clientId, 2026, audit.id))).toBe(false);
    expect(await db.taxJob.count({ where: { clientId, form: "FORM_C" } })).toBe(1);

    // 5. Printing and billing close the audit, but nothing else is marked done by that.
    expect(await completeAdminStep(auditAdmin, audit.id, "PRINTING", "2026-12-10")).toMatchObject({ ok: true });
    expect(await completeAdminStep(admin, audit.id, "BILL", "2026-12-11")).toMatchObject({ ok: true });
    const complete = await db.auditJob.findUniqueOrThrow({ where: { id: audit.id } });
    expect(complete.stage).toBe("DESPATCH");
    expect([complete.reportAcknowledgedAt, complete.mbrsSubmittedAt, complete.xbrlGeneratedAt]).toEqual([null, null, null]);
    const formC = await db.taxJob.findUniqueOrThrow({ where: { id: formCs[0].id } });
    expect([formC.stage === "FILED" || formC.stage === "DONE", formC.submittedOn, formC.mitrsUploadedAt]).toEqual([false, null, null]);
    // The audit being complete does not archive it: Form C, MBRS and MITRS are still outstanding, and it says so.
    expect(await archiveAudit(admin, audit.id)).toMatchObject({ ok: false, error: expect.stringContaining("Form C") });

    // 6. Form C: prepare, review, partner, finalise, client, file. The filing records its own date and person.
    let stage = formC.stage;
    const plan: [Person, string][] = [[junior, "PREPARING"], [manager, "MANAGER_REVIEW"], [partner, "PARTNER_REVIEW"], [manager, "FINALISATION"], [senior, "CLIENT_OK"]];
    for (const [who, from] of plan) {
      if (stage !== from) continue;
      expect(await taxMove(who, formC.id, from)).toMatchObject({ ok: true });
      stage = (await db.taxJob.findUniqueOrThrow({ where: { id: formC.id } })).stage;
    }
    const filed = await db.taxJob.findUniqueOrThrow({ where: { id: formC.id } });
    expect(filed.stage).toBe("FILED");
    expect(filed.submittedOn?.toISOString().slice(0, 10)).toBe("2026-12-15");
    // Filing the Form C marks neither the MBRS nor the MITRS, and the audit stays as it was.
    expect((await db.auditJob.findUniqueOrThrow({ where: { id: audit.id } })).mbrsSubmittedAt).toBeNull();
    expect(filed.mitrsUploadedAt).toBeNull();

    // 7. Report, XBRL, acknowledgement, then MBRS; then MITRS. Each its own date, in the firm's usual order but not forced.
    expect(await completeSecretarialStep(secretary, audit.id, "MBRS", "2026-12-16")).toMatchObject({ ok: false });
    expect(await recordXbrl(senior, audit.id, "2026-12-14")).toMatchObject({ ok: true });
    expect(await completeSecretarialStep(secretary, audit.id, "ACKNOWLEDGE", "2026-12-15")).toMatchObject({ ok: true });
    expect((await db.taxJob.findUniqueOrThrow({ where: { id: formC.id } })).mitrsUploadedAt).toBeNull();
    expect(await completeSecretarialStep(secretary, audit.id, "MBRS", "2026-12-16")).toMatchObject({ ok: true });
    expect((await db.taxJob.findUniqueOrThrow({ where: { id: formC.id } })).mitrsUploadedAt).toBeNull();
    expect(await archiveAudit(admin, audit.id)).toMatchObject({ ok: false, error: expect.stringContaining("MITRS") });
    expect(await recordMitrs(senior, formC.id, "2026-12-17")).toMatchObject({ ok: true });
    const done = await db.taxJob.findUniqueOrThrow({ where: { id: formC.id } });
    expect([done.stage, done.mitrsUploadedAt?.toISOString().slice(0, 10), done.mitrsUploadedById]).toEqual(["DONE", "2026-12-17", senior.id]);
    expect(await archiveAudit(admin, audit.id)).toMatchObject({ ok: true });

    // 8. The independent obligations were never touched by any of it, and are still open.
    const after = await db.taxJob.findMany({ where: { clientId, form: { in: ["CP204", "FORM_E"] } }, orderBy: { createdAt: "asc" } });
    expect(JSON.stringify(after.map((row) => [row.id, row.stage, row.dueDate, row.periodEnd, row.periodId]))).toBe(snapshot);
    expect(after.every((row) => row.stage !== "DONE" && row.stage !== "FILED")).toBe(true);
    expect(await db.taxJob.count({ where: { clientId } })).toBe(3);
  });
});
