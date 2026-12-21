import { auditPeriodEnd } from "@/lib/periods/dates";
import { scopeJob } from "@/lib/periods/on-job";
import { logTimeWithMove } from "@/lib/timesheet/service";
import { JOINT_NOW, isManagerOf } from "@/lib/clients/manager-of";
import { TAX_FORM_LABELS, needsMitrs } from "@/lib/tax/forms";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import type { Role, TaxStage } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { recordWork } from "@/lib/checkin/auto";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";
import { todayInMyt } from "@/lib/format";
import { SECRETARIAL_STAGES } from "@/lib/jobs/stages";
import { notifySecretarial } from "@/lib/notifications/service";
import { notifyTaxStageChange } from "@/lib/notifications/tax";
import { isOperationalRole } from "@/lib/roles";
import { DOCS_RECEIVED_ROLES } from "@/lib/tax/permissions";

// What follows a completed audit: XBRL generated (compulsory before Secretarial can go on to the
// MBRS), MITRS submitted on the Form C job, and the audit archived.

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
type Team = { managerId: string | null; jointManagers?: { staffId: string }[]; seniorId: string | null; assignedStaff: { staffId: string }[] };

const serializable = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };
const teamSelect = { managerId: true, jointManagers: JOINT_NOW, seniorId: true, assignedStaff: { select: { staffId: true, retainedForPeriodId: true } } } as const;

const dateSchema = z
  .string({ error: "Choose the date." })
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Choose the date." })
  .refine((value) => value <= todayInMyt(), { error: "The date cannot be in the future." });

// The person in charge and the Juniors and Seniors assigned to the client.
const doesTheJob = (actor: Actor, team: Team) =>
  team.seniorId === actor.id || (isOperationalRole(actor.role) && team.assignedStaff.some((row) => row.staffId === actor.id));

// Only the client's team records the XBRL, on the date they generated it. Secretarial acknowledge it afterwards.
// Master Admin can record these when the client's team cannot (a stuck job, a bug).
export const canRecordXbrl = (actor: Actor, team: Team): boolean => actor.role === "MASTER_ADMIN" || isManagerOf(actor.id, team) || doesTheJob(actor, team);
export const canRecordMitrs = (actor: Actor, team: Team): boolean => actor.role === "MASTER_ADMIN" || doesTheJob(actor, team);
export const canArchive = (role: Role): boolean => DOCS_RECEIVED_ROLES.includes(role) || role === "MASTER_ADMIN";
// MITRS follows the filing of Form C.
export const MITRS_STAGES: TaxStage[] = ["FILED", "DONE"];

export async function recordXbrl(actor: Actor, jobId: string, date: unknown): Promise<Result> {
  const parsed = dateSchema.safeParse(date);
  if (!parsed.success) return { ok: false, fieldErrors: { date: [parsed.error.issues[0].message] } };
  const on = new Date(`${parsed.data}T00:00:00Z`);

  return db.$transaction(async (tx) => {
    const job = await tx.auditJob.findUnique({ where: { id: jobId }, include: { client: { select: { name: true, ...teamSelect } } } });
    if (!job) return { ok: false, error: "Audit job not found." };
    await scopeJob(tx, job);
    if (!canRecordXbrl(actor, job.client)) return { ok: false, error: "Only the client's team records the XBRL." };
    if (!job.stage || !SECRETARIAL_STAGES.includes(job.stage)) return { ok: false, error: "The report has not passed its final review yet." };
    if (job.xbrlGeneratedAt) return { ok: false, error: "The XBRL is already recorded." };
    await tx.auditJob.update({ where: { id: jobId }, data: { xbrlGeneratedAt: on, xbrlGeneratedById: actor.id } });
    await recordAudit(tx, { action: "AUDIT_XBRL_GENERATED", actorId: actor.id, entityType: "AuditJob", entityId: jobId, changes: { generatedOn: parsed.data } });
    await tx.notification.updateMany({ where: { jobId, kind: "XBRL_WAITING", closedAt: null }, data: { closedAt: new Date() } });
    // Secretarial takes over once the report is printed and the XBRL is ready.
    if (job.printedAt) {
      await notifySecretarial(tx, actor.id, { id: jobId, year: job.year, clientId: job.clientId, clientName: job.client.name }, job);
    }
    return { ok: true, message: `XBRL generated on ${formatDate(on)}.` };
  }, serializable);
}

export async function recordMitrs(actor: Actor, taxJobId: string, date: unknown, hours = 0, note = ""): Promise<Result> {
  const parsed = dateSchema.safeParse(date);
  if (!parsed.success) return { ok: false, fieldErrors: { date: [parsed.error.issues[0].message] } };
  const on = new Date(`${parsed.data}T00:00:00Z`);

  return db.$transaction(async (tx) => {
    const job = await tx.taxJob.findUnique({ where: { id: taxJobId }, include: { client: { select: teamSelect } } });
    if (!job || !needsMitrs(job.form)) return { ok: false, error: "MITRS applies to Form C and Form PT jobs only." };
    await scopeJob(tx, job);
    if (!canRecordMitrs(actor, job.client)) return { ok: false, error: "Only the person in charge or assigned staff record MITRS." };
    if (!MITRS_STAGES.includes(job.stage)) return { ok: false, error: `File the ${TAX_FORM_LABELS[job.form]} first.` };
    if (job.mitrsUploadedAt) return { ok: false, error: "MITRS is already recorded." };
    const time = await logTimeWithMove(tx, actor, { taxJobId }, parsed.data, hours, note.trim().slice(0, 2000) || "MITRS submitted.");
    if (time.error) return { ok: false, fieldErrors: { hours: [time.error] } };
    await tx.taxJob.update({ where: { id: taxJobId }, data: { mitrsUploadedAt: on, mitrsUploadedById: actor.id, stage: "DONE" } });
    // It is the last step: the job moves from Filed to Done with it.
    if (job.stage === "FILED") {
      await tx.taxStageChange.create({
        data: { jobId: taxJobId, fromStage: "FILED", toStage: "DONE", byId: actor.id, progressNote: `MITRS submitted on ${formatDate(on)}.`, hours: 0, nextAction: "Nothing further" },
      });
      await recordWork(tx, actor, { taxJobId });
      // Closes any open turn notice; a move to Done tells nobody.
      const people = { managerId: job.client.managerId, jointManagerIds: job.client.jointManagers.map((row) => row.staffId), partnerId: null, seniorId: job.client.seniorId, signingPartnerIds: [], assignedStaffIds: [] };
      await notifyTaxStageChange(tx, actor.id, { id: taxJobId, clientId: job.clientId, name: TAX_FORM_LABELS[job.form] }, people, "DONE");
    }
    await recordAudit(tx, { action: "TAX_MITRS_UPLOADED", actorId: actor.id, entityType: "TaxJob", entityId: taxJobId, changes: { submittedOn: parsed.data } });
    return { ok: true, message: `MITRS submitted on ${formatDate(on)}.${time.warning}` };
  }, serializable);
}

type ArchiveJob = {
  stage: string | null;
  year: number;
  period?: { endsOn: Date; basis: "RECORDED" | "CREATED" | "DERIVED" | "CONFIRMED" } | null;
  clientId: string;
  xbrlGeneratedAt: Date | null;
  mbrsSubmittedAt: Date | null;
  client: { entityType: string; services: string[]; fyeDay: number; fyeMonth: number };
};

// What still has to happen before a completed audit can be archived.
export async function archiveBlockers(job: ArchiveJob, tx: Prisma.TransactionClient = db): Promise<string[]> {
  if (job.stage !== "DESPATCH") return ["the audit to be completed"];
  const waiting: string[] = [];
  if (!job.xbrlGeneratedAt) waiting.push("the XBRL");
  if (!job.mbrsSubmittedAt) waiting.push("the MBRS submission");
  if (job.client.entityType === "SDN_BHD" && job.client.services.includes("TAX")) {
    const periodEnd = new Date(`${auditPeriodEnd(job, job.client).endsOn}T00:00:00Z`);
    const formC = await tx.taxJob.findFirst({ where: { clientId: job.clientId, form: "FORM_C", periodEnd }, select: { stage: true, mitrsUploadedAt: true } });
    if (!formC || !MITRS_STAGES.includes(formC.stage)) waiting.push("the Form C filing");
    if (!formC?.mitrsUploadedAt) waiting.push("the MITRS submission");
  }
  return waiting;
}

export async function archiveAudit(actor: Actor, jobId: string): Promise<Result> {
  if (!canArchive(actor.role)) return { ok: false, error: "Only Admin and Audit Admin archive an audit." };
  return db.$transaction(async (tx) => {
    const job = await tx.auditJob.findUnique({ where: { id: jobId }, include: { client: true, period: { select: { endsOn: true, basis: true } } } });
    if (!job) return { ok: false, error: "Audit job not found." };
    if (job.archivedAt) return { ok: false, error: "This audit is already archived." };
    const waiting = await archiveBlockers(job, tx);
    if (waiting.length > 0) return { ok: false, error: `Still waiting for ${waiting.join(", ")}.` };
    await tx.auditJob.update({ where: { id: jobId }, data: { archivedAt: new Date(), archivedById: actor.id } });
    await recordAudit(tx, { action: "AUDIT_ARCHIVED", actorId: actor.id, entityType: "AuditJob", entityId: jobId, changes: { year: job.year } });
    return { ok: true, message: "Audit archived. It is off the Jobs board." };
  }, serializable);
}
