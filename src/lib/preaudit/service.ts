import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { JOINT_NOW, managerIdsOf } from "@/lib/clients/manager-of";
import { recordAudit } from "@/lib/audit";
import { recordWork } from "@/lib/checkin/auto";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { todayInMyt } from "@/lib/format";
import { stageLabel } from "@/lib/jobs/stages";
import { closeNoUpdateAlerts, notifyStageChange } from "@/lib/notifications/service";
import type { JobPeople } from "@/lib/notifications/rules";
import { jobFyLabel } from "@/lib/periods/label";
import {
  SECTIONS,
  type Section,
  commencementBlockers,
  contentSchema,
  emptyContent,
  parseContent,
  parseReview,
  reasonSchema,
  reviewProblems,
  reviewSchema,
  submissionProblems,
} from "@/lib/preaudit/content";
import {
  type LiveStaff,
  type PreAuditPeople,
  canApprove,
  canEditForm,
  canHelpWithWork,
  canSubmitForm,
  isLive,
  isReviewingManager,
  isSigningPartner,
  submittersOf,
} from "@/lib/preaudit/permissions";
import { UPDATE_REQUEST_MARK, canRequestUpdate, updateRequestSchema, updateStillWanted } from "@/lib/preaudit/update-request";

type Tx = Prisma.TransactionClient;
type Result = Exclude<FormState, null>;

const SERIALIZABLE = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable } as const;
// A clash between two people saving at the same moment (a serialisation failure) is reported as a stale page, never as a crash.
async function run(work: (tx: Tx) => Promise<Result>): Promise<Result> {
  try {
    return await db.$transaction(work, SERIALIZABLE);
  } catch (error) {
    if ((error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2034" || error.code === "P2002")) || (error instanceof Error && error.message === "Pre-Audit approval conflict")) return { ok: false, error: STALE };
    throw error;
  }
}
const STALE = "Someone else has changed this Pre-Audit. Refresh the page to see the latest version.";

// ---- who is responsible for this job ----

const jobArgs = {
  include: {
    client: { include: { signingPartners: true, jointManagers: JOINT_NOW, assignedStaff: { select: { staffId: true, retainedForPeriodId: true, staff: { select: { role: true } } } } } },
    preAudit: { include: { versions: { orderBy: { number: "asc" } } } },
    documents: { where: { removedAt: null }, select: { id: true, name: true } },
  },
} satisfies Prisma.AuditJobDefaultArgs;
type Job = Prisma.AuditJobGetPayload<typeof jobArgs>;

// The people on THIS job and period: the team written down for the period (opened, frozen or handed over), or the company's
// standing team when the period has no record. Retained access to a company is never a role on the job.
export async function preAuditPeople(tx: Tx, job: Job): Promise<PreAuditPeople & { assistants: { id: string; role: Role }[] }> {
  const record = job.periodId ? await tx.periodTeam.findFirst({ where: { periodId: job.periodId }, orderBy: { recordedAt: "desc" } }) : null;
  const seniorId = record ? record.seniorId : job.client.seniorId;
  const assistantIds = (record ? record.assignedStaffIds : job.client.assignedStaff.filter((row) => !row.retainedForPeriodId).map((row) => row.staffId)).filter((id) => id !== seniorId);
  const roles = await tx.staff.findMany({ where: { id: { in: assistantIds } }, select: { id: true, role: true } });
  const assistants = roles;
  const { submitterIds, juniorOnly } = submittersOf({ seniorId, assignedStaff: assistants });
  return {
    picId: seniorId,
    assistantIds,
    assistants,
    submitterIds,
    juniorOnly,
    managerId: job.client.managerId,
    jointManagerIds: job.client.jointManagers.map((row) => row.staffId),
    partnerId: job.client.partnerId,
    signingPartnerIds: job.client.signingPartners.map((row) => row.partnerId),
  };
}

async function liveActor(tx: Tx, actorId: string): Promise<LiveStaff | null> {
  const staff = await tx.staff.findUnique({ where: { id: actorId }, select: { id: true, role: true, active: true, lockedAt: true, lastDay: true } });
  return isLive(staff, todayInMyt()) ? staff : null;
}

const NOT_ALLOWED = "You are not allowed to do this on this Pre-Audit.";

async function load(tx: Tx, jobId: string) {
  const job = await tx.auditJob.findUnique({ where: { id: jobId }, ...jobArgs });
  if (!job) return null;
  return { job, people: await preAuditPeople(tx, job) };
}

const jobPeopleOf = (job: Job, people: PreAuditPeople): JobPeople => ({
  managerId: job.client.managerId,
  jointManagerIds: people.jointManagerIds,
  partnerId: job.client.partnerId,
  seniorId: people.picId,
  signingPartnerIds: people.signingPartnerIds,
  assignedStaff: [],
});

async function tell(tx: Tx, job: Job, recipientIds: string[], kind: "YOUR_TURN" | "MANAGER_REVIEW" | "PARTNER_REVIEW" | "STAGE_CHANGED", message: string, actorId: string) {
  const ids = [...new Set(recipientIds)].filter((id) => id && id !== actorId);
  if (ids.length === 0) return;
  const label = await jobFyLabel(tx as never, job.id);
  await tx.notification.createMany({ data: ids.map((recipientId) => ({ recipientId, clientId: job.clientId, jobId: job.id, kind, message: `${label} pre-audit: ${message}` })) });
}
// One open turn at a time: a new action closes the previous turn notices for this job.
const closeTurns = (tx: Tx, jobId: string) =>
  tx.notification.updateMany({ where: { jobId, kind: { in: ["YOUR_TURN", "MANAGER_REVIEW", "PARTNER_REVIEW"] }, closedAt: null, recipient: { role: { notIn: ["SECRETARIAL", "SECRETARIAL_ASSISTANT"] } } }, data: { closedAt: new Date() } });

// ---- asking for an update ----

export async function requestPreAuditUpdate(actorId: string, jobId: string, input: unknown): Promise<Result> {
  const parsed = updateRequestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  return run(async (tx) => {
    const actor = await liveActor(tx, actorId);
    const ctx = await load(tx, jobId);
    if (!actor || !ctx) return { ok: false, error: NOT_ALLOWED };
    const { job, people } = ctx;
    if (!canRequestUpdate(actor, people)) return { ok: false, error: "Only the client's Partner, a signing partner or its Manager can ask for an update." };
    if (!updateStillWanted(job.stage) || (job.preAudit && job.preAudit.state !== "DRAFT")) return { ok: false, error: "This Pre-Audit is already with a reviewer, or done." };
    const asked = [...new Set(people.submitterIds)].filter((id) => id !== actor.id);
    if (asked.length === 0) return { ok: false, error: "There is no person in charge to ask. Name one first." };
    const since = new Date(`${todayInMyt()}T00:00:00+08:00`);
    if (await tx.notification.count({ where: { jobId, createdAt: { gte: since }, message: { contains: UPDATE_REQUEST_MARK } } })) {
      return { ok: false, error: "An update was already asked for today." };
    }
    const name = (await tx.staff.findUniqueOrThrow({ where: { id: actor.id }, select: { name: true } })).name;
    await tell(tx, job, asked, "YOUR_TURN", `${name} ${UPDATE_REQUEST_MARK}: ${parsed.data.question}`, actor.id);
    await recordAudit(tx, { action: "PRE_AUDIT_UPDATE_REQUESTED", actorId: actor.id, entityType: "AuditJob", entityId: jobId, changes: { note: parsed.data.question } });
    return { ok: true, message: "Sent to the person in charge." };
  });
}

// ---- starting ----

// A Pre-Audit exists for every audit job that reaches the Pre-audit stage. Jobs already Ready or further on are never given one.
export async function ensurePreAudit(tx: Tx, jobId: string, actorId: string | null): Promise<string | null> {
  const job = await tx.auditJob.findUnique({ where: { id: jobId }, select: { stage: true, preAudit: { select: { id: true } } } });
  if (!job) return null;
  if (job.preAudit) return job.preAudit.id;
  if (job.stage !== "PRE_AUDIT") return null;
  const created = await tx.preAudit.create({ data: { auditJobId: jobId, versions: { create: { number: 1, content: emptyContent() as Prisma.InputJsonValue, createdById: actorId } } } });
  await recordAudit(tx, { action: "PRE_AUDIT_STARTED", actorId, entityType: "AuditJob", entityId: jobId });
  return created.id;
}

// Called when a job has just moved into the Pre-audit stage: the form exists and the people who prepare it are told.
export async function onEnterPreAudit(tx: Tx, jobId: string, actorId: string) {
  await ensurePreAudit(tx, jobId, actorId);
  const ctx = await load(tx, jobId);
  if (!ctx) return;
  await closeTurns(tx, jobId);
  await tell(tx, ctx.job, ctx.people.submitterIds.length > 0 ? ctx.people.submitterIds : [ctx.job.client.managerId ?? ""], "YOUR_TURN", "please fill in the Pre-Audit form.", actorId);
}

// ---- reading ----

export type PreAuditView = NonNullable<Awaited<ReturnType<typeof readPreAudit>>>;

// Everything a screen needs. Creates the form when a job already at Pre-audit has none (the stage was reached before this existed).
export async function readPreAudit(viewerId: string, jobId: string) {
  return db.$transaction(async (tx) => {
    await ensurePreAudit(tx, jobId, viewerId);
    const ctx = await load(tx, jobId);
    if (!ctx) return null;
    const { job, people } = ctx;
    const record = job.preAudit;
    const names = await tx.staff.findMany({ where: { id: { in: [people.picId, ...people.assistantIds, ...people.jointManagerIds, people.managerId, people.partnerId, ...people.signingPartnerIds, record?.delegatedToId, ...(record?.versions.flatMap((row) => [row.submittedById, row.reviewedById, row.decidedById, row.savedById]) ?? [])].filter((id): id is string => !!id) } }, select: { id: true, name: true } });
    const periodEnd = job.periodId ? (await tx.financialPeriod.findUnique({ where: { id: job.periodId }, select: { endsOn: true } }))?.endsOn.toISOString().slice(0, 10) ?? null : null;
    const salesRecorded = periodEnd ? (await tx.clientSalesRevision.count({ where: { clientId: job.clientId, periodEnd: new Date(`${periodEnd}T00:00:00Z`) } })) > 0 : false;
    return { job, people, record, names: new Map(names.map((row) => [row.id, row.name])), periodEnd, salesRecorded };
  });
}

const factsOf = (job: Job, salesRecorded: boolean) => ({ salesRecorded, needsStockCount: job.needsStockCount, needsCashCount: job.needsCashCount, needsPpeSighting: job.needsPpeSighting });

async function salesRecordedFor(tx: Tx, job: Job): Promise<boolean> {
  if (!job.periodId) return false;
  const period = await tx.financialPeriod.findUnique({ where: { id: job.periodId }, select: { endsOn: true } });
  return period ? (await tx.clientSalesRevision.count({ where: { clientId: job.clientId, periodEnd: period.endsOn } })) > 0 : false;
}

// Shared by every action: the live actor, the job, its form, and the one version this action is about.
async function open(tx: Tx, actorId: string, jobId: string, versionNumber: number, states: readonly string[]) {
  const actor = await liveActor(tx, actorId);
  if (!actor) return { error: "Your account cannot do this (it is deactivated, locked or past its last day)." } as const;
  const ctx = await load(tx, jobId);
  if (!ctx || !ctx.job.preAudit) return { error: "This job has no Pre-Audit." } as const;
  if (ctx.job.stage !== "PRE_AUDIT") return { error: "This job is not at the Pre-audit stage." } as const;
  const record = ctx.job.preAudit;
  const version = record.versions.find((row) => row.number === versionNumber);
  if (!version || record.currentNumber !== versionNumber || !states.includes(version.state)) return { error: STALE } as const;
  return { actor, ...ctx, record, version } as const;
}

// What a reviewed version rests on. If any of it changes before the Partner decides, the approval is refused and the Manager reviews again.
async function sourceStampOf(tx: Tx, job: Job): Promise<string> {
  const period = job.periodId ? await tx.financialPeriod.findUnique({ where: { id: job.periodId }, select: { endsOn: true, startsOn: true } }) : null;
  const sales = period ? await tx.clientSalesRevision.findFirst({ where: { clientId: job.clientId, periodEnd: period.endsOn }, orderBy: { revisionNo: "desc" }, select: { id: true } }) : null;
  const team = job.periodId ? await tx.periodTeam.findFirst({ where: { periodId: job.periodId }, orderBy: { recordedAt: "desc" }, select: { id: true } }) : null;
  const docs = await tx.auditDocument.count({ where: { jobId: job.id, removedAt: null } });
  return JSON.stringify({ end: period?.endsOn.toISOString().slice(0, 10) ?? null, start: period?.startsOn?.toISOString().slice(0, 10) ?? null, sales: sales?.id ?? null, team: team?.id ?? null, docs, stock: job.needsStockCount, cash: job.needsCashCount, ppe: job.needsPpeSighting });
}

// ---- the staff form ----

export async function savePreAuditSection(actorId: string, jobId: string, versionNumber: number, section: unknown, values: unknown, expectedStamp?: string): Promise<Result> {
  if (typeof section !== "string" || !SECTIONS.includes(section as Section)) return { ok: false, error: "Unknown section." };
  const key = section as Section;
  const shape = contentSchema.shape[key];
  const parsedValues = shape.safeParse(values);
  if (!parsedValues.success) return { ok: false, error: parsedValues.error.issues[0]?.message ?? "Check the values." };
  return run(async (tx) => {
    const ctx = await open(tx, actorId, jobId, versionNumber, ["DRAFT"]);
    if ("error" in ctx) return { ok: false, error: ctx.error };
    const { actor, people, version } = ctx;
    const helping = key === "work" && canHelpWithWork(actor, people);
    if (!canEditForm(actor, people) && !helping) return { ok: false, error: NOT_ALLOWED };
    const existing = parseContent(version.content);
    // Two people may edit different sections at once. The same section saved from an out-of-date copy is refused, never merged silently.
    if (expectedStamp !== undefined && (existing.stamps[key] ?? "") !== expectedStamp) return { ok: false, error: "Someone else saved this section after you opened it. Refresh the page to see their changes, then add yours." };
    const content = { ...existing, [key]: parsedValues.data, stamps: { ...existing.stamps, [key]: new Date().toISOString() } } as typeof existing;
    // Only the form decides who entered the technical section: a Manager helping signs it; nobody can write the mark by posting it.
    if (key === "work") content.work = { ...content.work, enteredByManagerId: helping ? actor.id : existing.work.enteredByManagerId };
    const done = await tx.preAuditVersion.updateMany({ where: { id: version.id, state: "DRAFT" }, data: { content: content as Prisma.InputJsonValue, savedById: actor.id, savedAt: new Date() } });
    if (done.count !== 1) return { ok: false, error: STALE };
    return { ok: true, message: "Saved." };
  });
}

export async function submitPreAudit(actorId: string, jobId: string, versionNumber: number): Promise<Result> {
  return run(async (tx) => {
    const ctx = await open(tx, actorId, jobId, versionNumber, ["DRAFT"]);
    if ("error" in ctx) return { ok: false, error: ctx.error };
    const { actor, job, people, version } = ctx;
    if (!canSubmitForm(actor, people)) return { ok: false, error: "Only the person in charge of this job can submit the Pre-Audit." };
    const problems = submissionProblems(parseContent(version.content), factsOf(job, await salesRecordedFor(tx, job)));
    if (problems.length > 0) return { ok: false, error: `Not ready to submit: ${problems[0].message}${problems.length > 1 ? ` (and ${problems.length - 1} more)` : ""}`, fieldErrors: { form: problems.map((row) => row.message) } };
    const moved = await tx.preAuditVersion.updateMany({ where: { id: version.id, state: "DRAFT" }, data: { state: "SUBMITTED", submittedById: actor.id, submittedAt: new Date() } });
    if (moved.count !== 1) return { ok: false, error: STALE };
    await tx.preAudit.update({ where: { id: ctx.record.id }, data: { state: "SUBMITTED" } });
    await closeTurns(tx, jobId);
    await tell(tx, job, [job.client.managerId ?? "", ...people.jointManagerIds], "MANAGER_REVIEW", `version ${versionNumber} is ready for your review.`, actor.id);
    await closeNoUpdateAlerts(tx, jobId);
    await recordWork(tx, actor, { auditJobId: jobId });
    await recordAudit(tx, { action: "PRE_AUDIT_SUBMITTED", actorId: actor.id, entityType: "AuditJob", entityId: jobId, changes: { version: versionNumber } });
    return { ok: true, message: "Submitted for Manager review." };
  });
}

// ---- the Manager's review ----

export async function savePreAuditReview(actorId: string, jobId: string, versionNumber: number, values: unknown, expectedStamp?: string): Promise<Result> {
  const parsed = reviewSchema.safeParse({ ...(values as object), stamp: undefined });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the values." };
  return run(async (tx) => {
    const ctx = await open(tx, actorId, jobId, versionNumber, ["SUBMITTED"]);
    if ("error" in ctx) return { ok: false, error: ctx.error };
    if (!isReviewingManager(ctx.actor, ctx.people)) return { ok: false, error: "Only the client's Manager can review the Pre-Audit." };
    // Two Managers (joint Managers) may open the same review. A save from an out-of-date copy is refused, never merged silently.
    if (expectedStamp !== undefined && parseReview(ctx.version.review).stamp !== expectedStamp) return { ok: false, error: "Another Manager saved this review after you opened it. Refresh the page to see their changes, then add yours." };
    const review = { ...parsed.data, stamp: new Date().toISOString() };
    const done = await tx.preAuditVersion.updateMany({ where: { id: ctx.version.id, state: "SUBMITTED" }, data: { review: review as Prisma.InputJsonValue, reviewedById: ctx.actor.id, savedById: ctx.actor.id, savedAt: new Date() } });
    if (done.count !== 1) return { ok: false, error: STALE };
    return { ok: true, message: "Review saved." };
  });
}

export async function returnToPic(actorId: string, jobId: string, versionNumber: number, reason: unknown): Promise<Result> {
  const why = reasonSchema.safeParse(reason);
  if (!why.success) return { ok: false, fieldErrors: { reason: [why.error.issues[0].message] } };
  return run(async (tx) => {
    const ctx = await open(tx, actorId, jobId, versionNumber, ["SUBMITTED"]);
    if ("error" in ctx) return { ok: false, error: ctx.error };
    const { actor, job, people, version, record } = ctx;
    if (!isReviewingManager(actor, people)) return { ok: false, error: "Only the client's Manager can return the Pre-Audit." };
    const moved = await tx.preAuditVersion.updateMany({ where: { id: version.id, state: "SUBMITTED" }, data: { state: "RETURNED_TO_PIC", returnReason: why.data, decidedById: actor.id, decidedAt: new Date() } });
    if (moved.count !== 1) return { ok: false, error: STALE };
    const next = versionNumber + 1;
    await tx.preAuditVersion.create({ data: { preAuditId: record.id, number: next, content: version.content as Prisma.InputJsonValue, createdById: actor.id } });
    await tx.preAudit.update({ where: { id: record.id }, data: { state: "DRAFT", currentNumber: next } });
    await closeTurns(tx, jobId);
    await tell(tx, job, people.submitterIds, "YOUR_TURN", `returned to you for changes: ${why.data}`, actor.id);
    await recordAudit(tx, { action: "PRE_AUDIT_RETURNED_TO_PIC", actorId: actor.id, entityType: "AuditJob", entityId: jobId, changes: { version: versionNumber, reason: why.data } });
    return { ok: true, message: `Returned to the person in charge as version ${next}.` };
  });
}

export async function sendToPartner(actorId: string, jobId: string, versionNumber: number): Promise<Result> {
  return run(async (tx) => {
    const ctx = await open(tx, actorId, jobId, versionNumber, ["SUBMITTED"]);
    if ("error" in ctx) return { ok: false, error: ctx.error };
    const { actor, job, people, version, record } = ctx;
    if (!isReviewingManager(actor, people)) return { ok: false, error: "Only the client's Manager can send the Pre-Audit to the Partner." };
    const problems = reviewProblems(parseReview(version.review));
    if (problems.length > 0) return { ok: false, error: `Finish your review first: ${problems[0]}`, fieldErrors: { review: problems } };
    const moved = await tx.preAuditVersion.updateMany({ where: { id: version.id, state: "SUBMITTED" }, data: { state: "SENT_TO_PARTNER", sentAt: new Date(), reviewedById: actor.id, sourceStamp: await sourceStampOf(tx, job) } });
    if (moved.count !== 1) return { ok: false, error: STALE };
    await tx.preAudit.update({ where: { id: record.id }, data: { state: "SENT_TO_PARTNER" } });
    await closeTurns(tx, jobId);
    await tell(tx, job, [job.client.partnerId ?? "", ...people.signingPartnerIds], "PARTNER_REVIEW", `version ${versionNumber} is reviewed and waiting for your decision.`, actor.id);
    await recordAudit(tx, { action: "PRE_AUDIT_SENT_TO_PARTNER", actorId: actor.id, entityType: "AuditJob", entityId: jobId, changes: { version: versionNumber } });
    return { ok: true, message: "Sent to the Partner." };
  });
}

// ---- the Partner's decision ----

export async function returnToManager(actorId: string, jobId: string, versionNumber: number, reason: unknown): Promise<Result> {
  const why = reasonSchema.safeParse(reason);
  if (!why.success) return { ok: false, fieldErrors: { reason: [why.error.issues[0].message] } };
  return run(async (tx) => {
    const ctx = await open(tx, actorId, jobId, versionNumber, ["SENT_TO_PARTNER"]);
    if ("error" in ctx) return { ok: false, error: ctx.error };
    const { actor, job, people, version, record } = ctx;
    if (!isSigningPartner(actor, people)) return { ok: false, error: "Only the client's signing Partner can return the Pre-Audit to the Manager." };
    const moved = await tx.preAuditVersion.updateMany({ where: { id: version.id, state: "SENT_TO_PARTNER" }, data: { state: "RETURNED_TO_MANAGER", returnReason: why.data, decidedById: actor.id, decidedAt: new Date() } });
    if (moved.count !== 1) return { ok: false, error: STALE };
    const next = versionNumber + 1;
    await tx.preAuditVersion.create({
      data: { preAuditId: record.id, number: next, state: "SUBMITTED", content: version.content as Prisma.InputJsonValue, review: (version.review ?? undefined) as Prisma.InputJsonValue | undefined, createdById: actor.id, submittedById: version.submittedById, submittedAt: version.submittedAt },
    });
    // Whatever the Partner handed to a Manager lapses with the version it was for.
    await tx.preAudit.update({ where: { id: record.id }, data: { state: "SUBMITTED", currentNumber: next, delegatedToId: null, delegatedById: null, delegatedAt: null, delegatedVersion: null } });
    await tx.auditJob.update({ where: { id: jobId }, data: { preAuditDelegatedAt: null, preAuditDelegatedById: null } });
    await closeTurns(tx, jobId);
    await tell(tx, job, [job.client.managerId ?? "", ...people.jointManagerIds], "MANAGER_REVIEW", `returned to you by the Partner: ${why.data}`, actor.id);
    await recordAudit(tx, { action: "PRE_AUDIT_RETURNED_TO_MANAGER", actorId: actor.id, entityType: "AuditJob", entityId: jobId, changes: { version: versionNumber, reason: why.data } });
    return { ok: true, message: `Returned to the Manager as version ${next}.` };
  });
}

// Delegation hands one reviewed version to one named Manager. It is not approval.
export async function delegatePreAuditApproval(actorId: string, jobId: string, versionNumber: number, managerId: unknown): Promise<Result> {
  if (typeof managerId !== "string" || !managerId) return { ok: false, fieldErrors: { managerId: ["Choose the Manager."] } };
  return run(async (tx) => {
    const ctx = await open(tx, actorId, jobId, versionNumber, ["SENT_TO_PARTNER"]);
    if ("error" in ctx) return { ok: false, error: ctx.error };
    const { actor, job, people, record } = ctx;
    if (!isSigningPartner(actor, people)) return { ok: false, error: "Only the client's signing Partner can hand the approval to a Manager." };
    const named = await liveActor(tx, managerId);
    if (!named || !isReviewingManager(named, people)) return { ok: false, error: "Choose an active Manager of this client." };
    await tx.preAudit.update({ where: { id: record.id }, data: { delegatedToId: named.id, delegatedById: actor.id, delegatedAt: new Date(), delegatedVersion: versionNumber } });
    await tx.auditJob.update({ where: { id: jobId }, data: { preAuditDelegatedAt: new Date(), preAuditDelegatedById: actor.id } });
    await closeTurns(tx, jobId);
    await tell(tx, job, [named.id], "PARTNER_REVIEW", `the Partner has asked you to approve version ${versionNumber}.`, actor.id);
    await recordAudit(tx, { action: "PRE_AUDIT_DELEGATED", actorId: actor.id, entityType: "AuditJob", entityId: jobId, changes: { version: versionNumber, approval: "handed to a named Manager" } });
    return { ok: true, message: "The named Manager can now approve this version." };
  });
}

// The one way a job leaves Pre-audit for Ready: the decision and the stage move are saved together, or neither is.
export async function approvePreAudit(actorId: string, jobId: string, versionNumber: number, input: { checklistConfirmed: unknown; note?: unknown }): Promise<Result> {
  if (input.checklistConfirmed !== true) return { ok: false, fieldErrors: { checklistConfirmed: ["Confirm the mandatory checklist and commencement blockers before approving."] } };
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 500) : "";
  return run(async (tx) => {
    const ctx = await open(tx, actorId, jobId, versionNumber, ["SENT_TO_PARTNER"]);
    if ("error" in ctx) return { ok: false, error: ctx.error };
    const { actor, job, people, version, record } = ctx;
    if (!canApprove(actor, people, record, versionNumber)) return { ok: false, error: "Only the client's signing Partner, or the Manager the Partner named for this version, can approve it." };
    if (!version.reviewedById) return { ok: false, error: "The Manager must review this version before it can be approved." };
    if (version.sourceStamp && version.sourceStamp !== (await sourceStampOf(tx, job))) return { ok: false, error: "The information this review was based on has changed (period, sales, team, counts or documents). Return it to the Manager to review again." };
    const blockers = commencementBlockers(parseContent(version.content), parseReview(version.review));
    if (blockers.length > 0) return { ok: false, error: `Cannot approve yet: ${blockers[0]}`, fieldErrors: { blockers } };

    const moved = await tx.preAuditVersion.updateMany({ where: { id: version.id, state: "SENT_TO_PARTNER" }, data: { state: "APPROVED", decidedById: actor.id, decidedAt: new Date(), checklistConfirmed: true, decisionNote: note || null } });
    const staged = await tx.auditJob.updateMany({ where: { id: jobId, stage: "PRE_AUDIT" }, data: { stage: "READY" } });
    if (moved.count !== 1 || staged.count !== 1) throw new Error("Pre-Audit approval conflict");
    await tx.preAudit.update({ where: { id: record.id }, data: { state: "APPROVED", approvedAt: new Date(), approvedById: actor.id } });
    const by = actor.role === "PARTNER" ? "the Partner" : "the Manager named by the Partner";
    const progressNote = `Pre-Audit version ${versionNumber} approved by ${by}.`;
    await tx.auditStageChange.create({ data: { jobId, fromStage: "PRE_AUDIT", toStage: "READY", byId: actor.id, progressNote, hours: 0, nextAction: `Continue at ${stageLabel("READY")}` } });
    await recordAudit(tx, { action: "PRE_AUDIT_APPROVED", actorId: actor.id, entityType: "AuditJob", entityId: jobId, changes: { version: versionNumber, stage: { from: stageLabel("PRE_AUDIT"), to: stageLabel("READY") }, delegated: actor.role !== "PARTNER" } });
    await recordAudit(tx, { action: "AUDIT_STAGE_CHANGED", actorId: actor.id, entityType: "AuditJob", entityId: jobId, changes: { stage: { from: stageLabel("PRE_AUDIT"), to: stageLabel("READY") }, hours: 0, progressNote } });
    await recordWork(tx, actor, { auditJobId: jobId });
    await notifyStageChange(tx, actor.id, { id: jobId, year: job.year, clientId: job.clientId, clientName: job.client.name }, { ...jobPeopleOf(job, people), assignedStaff: people.assistants.map((row) => ({ staffId: row.id, role: row.role })) }, "PRE_AUDIT", "READY");
    return { ok: true, message: "Approved. The job has moved to Ready." };
  });
}

export { managerIdsOf };
