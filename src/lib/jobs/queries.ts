import { z } from "zod";
import { JOINT_NOW, managerIdsOf } from "@/lib/clients/manager-of";
import { Prisma } from "@/generated/prisma/client";
import type { AuditStage, NotificationKind, Role } from "@/generated/prisma/enums";
import { withFyLabel } from "@/lib/periods/label";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { isOperationalRole } from "@/lib/roles";
import { isAssignedToClient } from "@/lib/timesheet/permissions";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
type Tx = Prisma.TransactionClient;

const serializable = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };

const text = (missing: string) =>
  z.string({ error: missing }).trim().min(1, missing).max(2000, "Keep it under 2,000 characters.");
const questionSchema = z.object({ question: text("Write the question.") });
const answerSchema = z.object({ answer: text("Write the answer.") });

const jobSelect = {
  id: true,
  year: true,
  stage: true,
  clientId: true,
  client: {
    select: {
      name: true,
      ownerId: true,
      managerId: true,
      jointManagers: JOINT_NOW,
      partnerId: true,
      seniorId: true,
      signingPartners: { select: { partnerId: true } },
      assignedStaff: { select: { staffId: true, staff: { select: { role: true } } } },
    },
  },
} satisfies Prisma.AuditJobSelect;

type Job = Prisma.AuditJobGetPayload<{ select: typeof jobSelect }>;
// Who is on the client, as much as the permission checks need.
type Client = {
  ownerId: string | null;
  managerId: string | null;
  jointManagers?: { staffId: string }[];
  partnerId: string | null;
  seniorId: string | null;
  signingPartners: { partnerId: string }[];
  assignedStaff: { staffId: string }[];
};

const teamOf = (client: Client) => ({
  ...client,
  assignedStaffIds: client.assignedStaff.map((row) => row.staffId),
  signingPartnerIds: client.signingPartners.map((row) => row.partnerId),
});

const isClientPartner = (actorId: string, client: Client) =>
  client.partnerId === actorId || client.signingPartners.some((row) => row.partnerId === actorId);

// Queries are raised during Partner review, by the client's Partner or a signing partner.
export const canRaiseQuery = (actorId: string, stage: AuditStage | null, client: Client) =>
  stage === "PARTNER_REVIEW" && isClientPartner(actorId, client);
// The client's team answers. The Partner asks, so does not answer.
export const canAnswerQuery = (actorId: string, client: Client) =>
  isAssignedToClient(actorId, teamOf(client)) && !isClientPartner(actorId, client);
export const canCloseQuery = isClientPartner;

async function tell(tx: Tx, job: Job, kind: NotificationKind, ids: (string | null)[], actorId: string, message: string) {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id) && id !== actorId))];
  const text = await withFyLabel(tx, job, message);
  const active = await tx.staff.findMany({ where: { id: { in: wanted }, active: true }, select: { id: true } });
  await tx.notification.createMany({
    data: active.map(({ id }) => ({ recipientId: id, clientId: job.clientId, jobId: job.id, kind, message: text })),
  });
}

const closeNotices = (tx: Tx, jobId: string, kind: NotificationKind) =>
  tx.notification.updateMany({ where: { jobId, kind, closedAt: null }, data: { closedAt: new Date() } });

export async function raiseQuery(actor: Actor, jobId: string, input: unknown): Promise<Result> {
  const parsed = questionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { question } = parsed.data;

  return db.$transaction(async (tx) => {
    const job = await tx.auditJob.findUnique({ where: { id: jobId }, select: jobSelect });
    if (!job) return { ok: false, error: "Audit job not found." };
    if (!canRaiseQuery(actor.id, job.stage, job.client)) {
      return { ok: false, error: "Only the client's Partner or a signing partner raises queries, during Partner review." };
    }
    await tx.auditQuery.create({ data: { jobId, question, raisedById: actor.id } });
    await recordAudit(tx, { action: "AUDIT_QUERY_RAISED", actorId: actor.id, entityType: "AuditJob", entityId: jobId, changes: { question } });
    const staff = job.client.seniorId
      ? [job.client.seniorId]
      : job.client.assignedStaff.filter((row) => isOperationalRole(row.staff.role)).map((row) => row.staffId);
    await tell(tx, job, "PARTNER_QUERY", [...staff, ...managerIdsOf(job.client)], actor.id, `${job.client.name}: the Partner has a query on the FY ${job.year} audit.`);
    return { ok: true, message: "Query raised. The team has been told." };
  }, serializable);
}

export async function answerQuery(actor: Actor, queryId: string, input: unknown): Promise<Result> {
  const parsed = answerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { answer } = parsed.data;

  return db.$transaction(async (tx) => {
    const query = await tx.auditQuery.findUnique({ where: { id: queryId }, include: { job: { select: jobSelect } } });
    if (!query) return { ok: false, error: "Query not found." };
    if (query.closedAt) return { ok: false, error: "This query is closed." };
    const { job } = query;
    if (!canAnswerQuery(actor.id, job.client)) return { ok: false, error: "Only the client's team answers queries." };
    await tx.auditQuery.update({ where: { id: queryId }, data: { answer, answeredById: actor.id, answeredAt: new Date() } });
    await recordAudit(tx, { action: "AUDIT_QUERY_ANSWERED", actorId: actor.id, entityType: "AuditJob", entityId: job.id, changes: { question: query.question, answer } });
    if ((await tx.auditQuery.count({ where: { jobId: job.id, closedAt: null, answeredAt: null } })) === 0) {
      await closeNotices(tx, job.id, "PARTNER_QUERY");
    }
    await tell(tx, job, "QUERY_ANSWERED", [query.raisedById], actor.id, `${job.client.name}: your query on the FY ${job.year} audit has been answered.`);
    return { ok: true, message: "Answer saved. The Partner has been told." };
  }, serializable);
}

export async function closeQuery(actor: Actor, queryId: string): Promise<Result> {
  return db.$transaction(async (tx) => {
    const query = await tx.auditQuery.findUnique({ where: { id: queryId }, include: { job: { select: jobSelect } } });
    if (!query) return { ok: false, error: "Query not found." };
    if (query.closedAt) return { ok: false, error: "This query is already closed." };
    const { job } = query;
    if (!canCloseQuery(actor.id, job.client)) return { ok: false, error: "Only the client's Partner or a signing partner closes queries." };
    await tx.auditQuery.update({ where: { id: queryId }, data: { closedById: actor.id, closedAt: new Date() } });
    await recordAudit(tx, { action: "AUDIT_QUERY_CLOSED", actorId: actor.id, entityType: "AuditJob", entityId: job.id, changes: { question: query.question } });
    const open = await tx.auditQuery.findMany({ where: { jobId: job.id, closedAt: null }, select: { answeredAt: true } });
    if (!open.some((row) => row.answeredAt === null)) await closeNotices(tx, job.id, "PARTNER_QUERY");
    if (!open.some((row) => row.answeredAt !== null)) await closeNotices(tx, job.id, "QUERY_ANSWERED");
    return { ok: true, message: "Query closed." };
  }, serializable);
}
