import { z } from "zod";
import { MANAGER_CHANGE_REASON_ERROR, managerChangeReasonOf, recordManagerChange } from "@/lib/clients/managers";
import { JOINT_NOW } from "@/lib/clients/manager-of";
import { HANDOVER_REFUSED, handOverOlderPeriods, mayHandOverOlderJobs, syncRetainedAccess } from "@/lib/periods/access";
import { endJointTermIfNowPrimary } from "@/lib/clients/managers";
import { confirmOutstandingError, notifyOutstandingBill, outstandingBill } from "@/lib/clients/outstanding";
import { isAuditable } from "@/lib/jobs/service";
import { Prisma } from "@/generated/prisma/client";
import { Role } from "@/generated/prisma/enums";
import { diffFields, recordAudit } from "@/lib/audit";
import {
  CLIENT_STATUS_LABELS,
  ENTITY_TYPE_LABELS,
  PAYMENT_STATUS_LABELS,
  SERVICE_LABELS,
  formatFye,
} from "@/lib/clients/options";
import { canChangeClientLeads, canChangeOwner, canChangePaymentStatus,
  canCreateClient, canEditClient, canEditIdentity } from "@/lib/clients/permissions";
import {
  clientSchema,
  externalAuditorSchema,
  type ClientInput,
  type ExternalAuditorInput,
} from "@/lib/clients/schema";
import { db } from "@/lib/db";
import { notifyAssignedTeam } from "@/lib/notifications/service";
import type { FormState } from "@/lib/form-state";
import { afterTeamChange } from "@/lib/periods/access";
import { pinPeriods } from "@/lib/periods/service";
import { freezeOpenPeriods } from "@/lib/periods/team";
import { MANAGER_ROLES, OPERATIONAL_ROLES, PIC_ROLES } from "@/lib/roles";

type Actor = { id: string; role: Role };
type Tx = Prisma.TransactionClient;
type Result = Exclude<FormState, null>;
type FieldErrors = Partial<Record<string, string[]>>;

const UNIQUE_FIELD_MESSAGES: Record<string, string> = {
  regNo: "This registration no. is already used by another client.",
  tin: "This TIN is already used by another client.",
};

function uniqueConflict(error: unknown): Result | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return null;
  const text = JSON.stringify(error.meta ?? {});
  const field = Object.keys(UNIQUE_FIELD_MESSAGES).find((name) => text.includes(name));
  if (!field) return { ok: false, error: "This client conflicts with an existing one." };
  return { ok: false, fieldErrors: { [field]: [UNIQUE_FIELD_MESSAGES[field]] } };
}

function invalid(error: z.ZodError): Result {
  return { ok: false, fieldErrors: z.flattenError(error).fieldErrors };
}

function dateOnly(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

const yesNo = (value: boolean) => (value ? "Yes" : "No");

type ClientValues = Omit<ClientInput, "paymentStatus"> & { paymentStatus: keyof typeof PAYMENT_STATUS_LABELS };

// Readable snapshot of a client for the audit trail (names, not IDs).
export function clientAuditView(client: ClientValues, names: Map<string, string>) {
  const name = (id: string | null) => (id ? names.get(id) ?? id : null);
  return {
    name: client.name,
    entityType: ENTITY_TYPE_LABELS[client.entityType],
    regNo: client.regNo,
    tin: client.tin,
    fye: formatFye(client.fyeDay, client.fyeMonth),
    incorporationDate: dateOnly(client.incorporationDate),
    owner: name(client.ownerId),
    manager: name(client.managerId),
    partner: name(client.partnerId),
    senior: name(client.seniorId),
    secretarial: name(client.secretarialId),
    secretarialFirm: client.secretarialFirm,
    assignedStaff: client.assignedStaffIds
      .map((id) => name(id) ?? id)
      .sort()
      .join(", "),
    services: client.services.map((service) => SERVICE_LABELS[service]).join(", "),
    dormant: yesNo(client.dormant),
    investmentHolding: client.investmentHolding === undefined ? undefined : client.investmentHolding === null ? "Not recorded" : yesNo(client.investmentHolding),
    status: CLIENT_STATUS_LABELS[client.status],
    paymentStatus: PAYMENT_STATUS_LABELS[client.paymentStatus],
    auditBy: name(client.auditFirmId),
    signingPartners: client.signingPartnerIds
      .map((id) => name(id) ?? id)
      .sort()
      .join(", "),
    contactName: client.contactName,
    contactPhone: client.contactPhone,
    contactEmail: client.contactEmail,
    address: client.address,
  };
}

const AUDIT_VIEW_FIELDS = [
  "name",
  "entityType",
  "regNo",
  "tin",
  "fye",
  "incorporationDate",
  "owner",
  "manager",
  "partner",
  "senior",
  "secretarial",
  "secretarialFirm",
  "assignedStaff",
  "services",
  "dormant",
  "investmentHolding",
  "status",
  "paymentStatus",
  "auditBy",
  "signingPartners",
  "contactName",
  "contactPhone",
  "contactEmail",
  "address",
] as const satisfies readonly (keyof ReturnType<typeof clientAuditView>)[];

// Checks that people chosen for a client hold the right role and are active.
// Only people being newly set are checked, so later role changes do not block edits.
async function checkPeople(
  tx: Tx,
  input: ClientInput,
  before?: {
    ownerId: string | null;
    managerId: string | null;
    partnerId: string | null;
    seniorId: string | null;
    secretarialId: string | null;
    secretarialFirm: string | null;
    auditFirmId: string | null;
    signingPartnerIds: string[];
    assignedStaffIds: string[];
  },
): Promise<{ errors: FieldErrors; names: Map<string, string> }> {
  const ids = new Set(
    [
      input.ownerId,
      input.managerId,
      input.partnerId,
      input.seniorId,
      input.secretarialId,
      ...input.signingPartnerIds,
      ...input.assignedStaffIds,
      before?.ownerId,
      before?.managerId,
      before?.partnerId,
      before?.seniorId,
      before?.secretarialId,
      ...(before?.signingPartnerIds ?? []),
      ...(before?.assignedStaffIds ?? []),
    ].filter((id): id is string => Boolean(id)),
  );
  const staff = await tx.staff.findMany({
    where: { id: { in: [...ids] } },
    select: { id: true, name: true, role: true, active: true },
  });
  const byId = new Map(staff.map((member) => [member.id, member]));
  const names = new Map(staff.map((member) => [member.id, member.name]));
  const errors: FieldErrors = {};
  const isActive = (id: string, roles: readonly Role[]) => {
    const member = byId.get(id);
    return Boolean(member && member.active && roles.includes(member.role));
  };

  if (input.ownerId && input.ownerId !== before?.ownerId && !isActive(input.ownerId, Object.values(Role))) {
    errors.ownerId = ["Sourced by must be an active staff member."];
  }
  if (input.managerId && input.managerId !== before?.managerId && !isActive(input.managerId, MANAGER_ROLES)) {
    errors.managerId = ["Manager must be an active Manager."];
  }
  if (input.partnerId && input.partnerId !== before?.partnerId && !isActive(input.partnerId, ["PARTNER"])) {
    errors.partnerId = ["Partner must be an active Partner."];
  }
  const added = input.signingPartnerIds.filter((id) => !before?.signingPartnerIds.includes(id));
  if (added.some((id) => !isActive(id, ["PARTNER"]))) {
    errors.signingPartnerIds = ["Signing partners must be active Partners."];
  }
  if (input.seniorId && input.seniorId !== before?.seniorId && !isActive(input.seniorId, PIC_ROLES)) {
    errors.seniorId = ["The person in charge must be an active Junior or Senior."];
  }
  if (input.secretarialId && input.secretarialId !== before?.secretarialId && !isActive(input.secretarialId, ["SECRETARIAL"])) {
    errors.secretarialId = ["The Secretarial must be an active Secretarial."];
  }
  const addedStaff = input.assignedStaffIds.filter((id) => !before?.assignedStaffIds.includes(id));
  if (addedStaff.some((id) => !isActive(id, OPERATIONAL_ROLES))) {
    errors.assignedStaffIds = ["Assigned staff must be active Juniors, Seniors or Audit Administrative staff."];
  }

  // Audit firms share the names map so the audit trail shows firm names.
  const firmIds = [input.auditFirmId, before?.auditFirmId].filter((id): id is string => Boolean(id));
  const firms = await tx.auditFirm.findMany({ where: { id: { in: firmIds } }, select: { id: true, name: true, active: true } });
  for (const firm of firms) names.set(firm.id, firm.name);
  const chosenFirm = firms.find((firm) => firm.id === input.auditFirmId);
  if (input.auditFirmId && input.auditFirmId !== before?.auditFirmId && !chosenFirm?.active) {
    errors.auditFirmId = ["Choose an audit firm from the list."];
  }
  return { errors, names };
}

export async function createClient(actor: Actor, input: unknown): Promise<Result & { clientId?: string }> {
  if (!canCreateClient(actor)) return { ok: false, error: "You do not have permission to add a client." };
  const parsed = clientSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const data = parsed.data;
  if (data.paymentStatus && data.paymentStatus !== "NOT_INVOICED" && !canChangePaymentStatus(actor)) {
    return { ok: false, error: "Only Admin can set the payment status." };
  }

  try {
    return await db.$transaction(async (tx) => {
      const { errors, names } = await checkPeople(tx, data);
      if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };

      const { signingPartnerIds, assignedStaffIds, paymentStatus, ...fields } = data;
      const client = await tx.client.create({
        data: {
          ...fields,
          paymentStatus: paymentStatus ?? "NOT_INVOICED",
          signingPartners: { create: signingPartnerIds.map((partnerId) => ({ partnerId })) },
          assignedStaff: { create: assignedStaffIds.map((staffId) => ({ staffId, allocatedById: actor.id, allocatedAt: new Date() })) },
          ...(fields.seniorId ? { seniorAllocatedById: actor.id, seniorAllocatedAt: new Date() } : {}),
        },
      });
      await recordAudit(tx, {
        action: "CLIENT_CREATED",
        actorId: actor.id,
        entityType: "Client",
        entityId: client.id,
        changes: clientAuditView({ ...data, paymentStatus: client.paymentStatus }, names),
      });
      await notifyAssignedTeam(
        tx,
        actor.id,
        client,
        [data.seniorId, ...assignedStaffIds].filter((id): id is string => Boolean(id)),
      );
      return { ok: true, message: `${client.name} has been added.`, clientId: client.id };
    });
  } catch (error) {
    const conflict = uniqueConflict(error);
    if (conflict) return conflict;
    throw error;
  }
}

// Admin changes the payment status and nothing else on a client. It is logged like any other change,
// so the payment history on the company page reads it.
export async function changePaymentStatus(actor: Actor, id: string, status: unknown): Promise<Result> {
  if (!canChangePaymentStatus(actor)) return { ok: false, error: "Only Admin or Master Admin can change the payment status." };
  const next = z.enum(Object.keys(PAYMENT_STATUS_LABELS) as [keyof typeof PAYMENT_STATUS_LABELS, ...(keyof typeof PAYMENT_STATUS_LABELS)[]]).safeParse(status);
  if (!next.success) return { ok: false, fieldErrors: { paymentStatus: ["Choose the payment status."] } };
  return db.$transaction(async (tx) => {
    const current = await tx.client.findUnique({ where: { id }, select: { paymentStatus: true } });
    if (!current) return { ok: false, error: "Client not found." };
    if (current.paymentStatus === next.data) return { ok: true, message: "No changes to save." };
    await tx.client.update({ where: { id }, data: { paymentStatus: next.data } });
    await recordAudit(tx, {
      action: "CLIENT_UPDATED",
      actorId: actor.id,
      entityType: "Client",
      entityId: id,
      changes: { paymentStatus: { from: PAYMENT_STATUS_LABELS[current.paymentStatus], to: PAYMENT_STATUS_LABELS[next.data] } },
    });
    return { ok: true, message: "Payment status saved." };
  });
}

export async function updateClient(actor: Actor, id: string, input: unknown, options: { confirmOutstanding?: boolean; managerChangeReason?: unknown; moveOlderJobs?: boolean } = {}): Promise<Result> {
  const parsed = clientSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const data = parsed.data;

  try {
    return await db.$transaction(async (tx) => {
      const current = await tx.client.findUnique({
        where: { id },
        include: { signingPartners: true, assignedStaff: true, jointManagers: JOINT_NOW },
      });
      if (!current) return { ok: false, error: "Client not found." };
      if (!canEditClient(actor, current)) return { ok: false, error: "You do not have permission to edit this client." };
      if (options.moveOlderJobs && !mayHandOverOlderJobs(actor, current)) return { ok: false, error: HANDOVER_REFUSED };
      // Only some roles change the identity; anyone else's save keeps what is there.
      if (!canEditIdentity(actor)) {
        const { name, entityType, regNo, tin, fyeDay, fyeMonth, incorporationDate, contactName, contactPhone, contactEmail, address } = current;
        Object.assign(data, { name, entityType, regNo, tin, fyeDay, fyeMonth, incorporationDate, contactName, contactPhone, contactEmail, address });
      }

      // A new year end applies from now on: jobs already opened keep the dates they had.
      if (data.fyeDay !== current.fyeDay || data.fyeMonth !== current.fyeMonth) await pinPeriods(tx, id, actor.id);
      // A new team never rewrites who an older unfinished period was worked by: that team is recorded first.
      if (
        data.managerId !== current.managerId ||
        (data.seniorId ?? null) !== current.seniorId ||
        [...(data.assignedStaffIds ?? [])].sort().join() !== current.assignedStaff.filter((row) => !row.retainedForPeriodId).map((row) => row.staffId).sort().join()
      ) {
        await freezeOpenPeriods(tx, id, actor.id);
      }

      if (data.ownerId !== current.ownerId && !canChangeOwner(actor)) {
        return { ok: false, fieldErrors: { ownerId: ["Sourced by is locked after intake. Ask Audit Administrative to change it."] } };
      }
      if ((data.managerId !== current.managerId || data.partnerId !== current.partnerId) && !canChangeClientLeads(actor)) {
        const message = ["Only Audit Administrative, its assistant, a Partner or Master Admin can change the Manager or Partner."];
        return {
          ok: false,
          fieldErrors: {
            ...(data.managerId !== current.managerId ? { managerId: message } : {}),
            ...(data.partnerId !== current.partnerId ? { partnerId: message } : {}),
          },
        };
      }
      // Audit only applies to a Sdn Bhd with the Audit service. Turning it off (or changing the entity
      // type away from Sdn Bhd) must wait until the open audit job is finalised.
      const hadAudit = isAuditable(current);
      const keepsAudit = isAuditable({ entityType: data.entityType, services: data.services });
      if (hadAudit && !keepsAudit) {
        const open = await tx.auditJob.count({
          where: { clientId: id, OR: [{ stage: null }, { stage: { notIn: ["FINALISATION", "PRINTING", "BILL", "DESPATCH"] } }] },
        });
        if (open > 0) {
          const message = ["Finalise the open audit job first, then turn audit off."];
          return {
            ok: false,
            fieldErrors: data.entityType !== current.entityType ? { entityType: message } : { services: message },
          };
        }
      }
      // Changing the primary Manager needs a reason, which is kept with the change.
      const managerChanged = data.managerId !== current.managerId;
      const managerReason = managerChanged ? managerChangeReasonOf(options.managerChangeReason) : null;
      if (managerChanged && !managerReason) return { ok: false, fieldErrors: { managerChangeReason: [MANAGER_CHANGE_REASON_ERROR] } };
      const paymentStatus = data.paymentStatus ?? current.paymentStatus;
      if (paymentStatus !== current.paymentStatus && !canChangePaymentStatus(actor)) {
        return { ok: false, fieldErrors: { paymentStatus: ["Only Admin or Master Admin can change the payment status."] } };
      }

      // Going to another auditor with a bill outstanding: the person saving confirms, and the Manager is told.
      const closing = data.status === "INACTIVE" && current.status !== "INACTIVE";
      const owed = closing ? await outstandingBill(tx, id, paymentStatus) : null;
      if (owed && !options.confirmOutstanding) return { ok: false, fieldErrors: confirmOutstandingError(owed) };

      const before = {
        ...current,
        signingPartnerIds: current.signingPartners.map((row) => row.partnerId),
        // The standing team only: people kept on for an older unfinished period are not shown or saved as part of it.
        assignedStaffIds: current.assignedStaff.filter((row) => !row.retainedForPeriodId).map((row) => row.staffId),
      };
      const { errors, names } = await checkPeople(tx, data, before);
      if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };

      const changes = diffFields(
        clientAuditView(before, names),
        clientAuditView({ ...data, paymentStatus, investmentHolding: data.investmentHolding === undefined ? current.investmentHolding : data.investmentHolding }, names),
        AUDIT_VIEW_FIELDS,
      );
      if (Object.keys(changes).length === 0) {
        // Nothing else changed, but the Manager asked to move the older unfinished jobs to the current team: do only that, recorded.
        if (options.moveOlderJobs) {
          const moved = await handOverOlderPeriods(tx, id, actor.id);
          await syncRetainedAccess(tx, id, actor.id);
          return { ok: true, message: moved > 0 ? `Older unfinished jobs moved to the current team (${moved}).` : "No older unfinished jobs to move." };
        }
        return { ok: true, message: "No changes to save." };
      }

      const { signingPartnerIds, assignedStaffIds, ...fields } = data;
      if (managerChanged && managerReason) await recordManagerChange(tx, actor.id, id, current.managerId, data.managerId ?? null, managerReason);
      await tx.client.update({
        where: { id },
        data: {
          ...fields,
          paymentStatus,
          signingPartners: {
            deleteMany: {},
            create: signingPartnerIds.map((partnerId) => ({ partnerId })),
          },
          // People who stay keep the record of who allocated them.
          assignedStaff: {
            deleteMany: { OR: [{ staffId: { notIn: assignedStaffIds } }, { retainedForPeriodId: { not: null } }] },
            create: assignedStaffIds
              .filter((staffId) => !before.assignedStaffIds.includes(staffId))
              .map((staffId) => ({ staffId, allocatedById: actor.id, allocatedAt: new Date() })),
          },
          ...(fields.seniorId !== current.seniorId
            ? { seniorAllocatedById: fields.seniorId ? actor.id : null, seniorAllocatedAt: fields.seniorId ? new Date() : null }
            : {}),
        },
      });
      if (data.managerId && data.managerId !== current.managerId) await endJointTermIfNowPrimary(tx, id, data.managerId, actor.id);
      await afterTeamChange(tx, id, actor.id, options.moveOlderJobs === true);
      await recordAudit(tx, { action: "CLIENT_UPDATED", actorId: actor.id, entityType: "Client", entityId: id, changes: { ...changes, ...(managerReason ? { managerChangeReason: managerReason } : {}) } });
      const added = [
        ...(data.seniorId && data.seniorId !== current.seniorId ? [data.seniorId] : []),
        ...assignedStaffIds.filter((staffId) => !before.assignedStaffIds.includes(staffId)),
      ];
      await notifyAssignedTeam(tx, actor.id, { id, name: data.name, managerId: data.managerId ?? null }, added);
      if (owed) await notifyOutstandingBill(tx, actor.id, { id, name: data.name, managerId: data.managerId ?? null }, "Change of auditor", owed);
      return { ok: true, message: "Changes saved." };
    });
  } catch (error) {
    const conflict = uniqueConflict(error);
    if (conflict) return conflict;
    throw error;
  }
}

function auditorView(auditor: ExternalAuditorInput) {
  return {
    firmName: auditor.firmName,
    contact: auditor.contact,
    auditDeadline: dateOnly(auditor.auditDeadline),
    status: auditor.status,
  };
}

async function editableClient(tx: Tx, actor: Actor, clientId: string): Promise<Result | null> {
  const client = await tx.client.findUnique({
    where: { id: clientId },
    select: { ownerId: true, managerId: true, jointManagers: JOINT_NOW, partnerId: true },
  });
  if (!client) return { ok: false, error: "Client not found." };
  if (!canEditClient(actor, client)) return { ok: false, error: "You do not have permission to edit this client." };
  return null;
}

export async function addExternalAuditor(actor: Actor, clientId: string, input: unknown): Promise<Result> {
  const parsed = externalAuditorSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  return db.$transaction(async (tx) => {
    const denied = await editableClient(tx, actor, clientId);
    if (denied) return denied;
    await tx.externalAuditor.create({ data: { ...parsed.data, clientId } });
    await recordAudit(tx, {
      action: "EXTERNAL_AUDITOR_ADDED",
      actorId: actor.id,
      entityType: "Client",
      entityId: clientId,
      changes: auditorView(parsed.data),
    });
    return { ok: true, message: `${parsed.data.firmName} added.` };
  });
}

export async function updateExternalAuditor(actor: Actor, auditorId: string, input: unknown): Promise<Result> {
  const parsed = externalAuditorSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  return db.$transaction(async (tx) => {
    const current = await tx.externalAuditor.findUnique({ where: { id: auditorId } });
    if (!current) return { ok: false, error: "External auditor not found." };
    const denied = await editableClient(tx, actor, current.clientId);
    if (denied) return denied;

    const changes = diffFields(auditorView(current), auditorView(parsed.data), [
      "firmName",
      "contact",
      "auditDeadline",
      "status",
    ]);
    if (Object.keys(changes).length === 0) return { ok: true, message: "No changes to save." };

    await tx.externalAuditor.update({ where: { id: auditorId }, data: parsed.data });
    await recordAudit(tx, {
      action: "EXTERNAL_AUDITOR_UPDATED",
      actorId: actor.id,
      entityType: "Client",
      entityId: current.clientId,
      changes,
      detail: current.firmName,
    });
    return { ok: true, message: "Changes saved." };
  });
}

export async function removeExternalAuditor(actor: Actor, auditorId: string): Promise<Result> {
  return db.$transaction(async (tx) => {
    const current = await tx.externalAuditor.findUnique({ where: { id: auditorId } });
    if (!current) return { ok: false, error: "External auditor not found." };
    const denied = await editableClient(tx, actor, current.clientId);
    if (denied) return denied;

    await tx.externalAuditor.delete({ where: { id: auditorId } });
    await recordAudit(tx, {
      action: "EXTERNAL_AUDITOR_REMOVED",
      actorId: actor.id,
      entityType: "Client",
      entityId: current.clientId,
      changes: auditorView(current),
    });
    return { ok: true, message: `${current.firmName} removed.` };
  });
}
