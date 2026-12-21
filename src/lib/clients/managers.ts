import type { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { activeTermWhere } from "@/lib/clients/manager-of";
import { todayInMyt } from "@/lib/format";
import type { FormState } from "@/lib/form-state";
import { CHANGE_CLIENT_LEADS_ROLES } from "@/lib/clients/permissions";
import { MANAGER_ROLES } from "@/lib/roles";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
type Tx = Prisma.TransactionClient;

// A company has one primary Manager (Client.managerId) and joint Managers. At most three Managers in total: the primary
// and two joint Managers. Normally it is one primary and one joint Manager. The database holds any number, so this one
// line is the only thing to change if the firm ever needs more.
export const MAX_MANAGERS = 3;
export const MAX_JOINT_MANAGERS = MAX_MANAGERS - 1;

export { isManagerOf, managedBy, activeTermWhere, type ClientManagers } from "@/lib/clients/manager-of";

const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`);
const MAX_DAYS_AHEAD = 366;

// Terms that are in force now, or have been agreed for a later date and not ended. They all count towards the limit.
const openTermWhere = (today = todayInMyt()): Prisma.ClientJointManagerWhereInput => ({ OR: [{ endsOn: null }, { endsOn: { gt: dayOf(today) } }] });

// Who is a joint Manager of this company today. A term that starts later, or has ended, does not count.
export async function currentJointManagerIds(tx: Pick<Tx, "clientJointManager">, clientId: string): Promise<string[]> {
  const rows = await tx.clientJointManager.findMany({ where: { clientId, ...activeTermWhere() }, select: { staffId: true } });
  return rows.map((row) => row.staffId);
}

const reasonOf = (value: unknown): string | null => {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length >= 3 && text.length <= 200 ? text : null;
};

// An effective date from a form: blank means today. It cannot be in the past (history is not rewritten) or more than a
// year ahead.
function effectiveDate(value: unknown, minimum: string): { iso: string } | { error: string } {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return { iso: minimum };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(dayOf(text).getTime())) return { error: "Enter a valid date." };
  if (text < minimum) return { error: minimum === todayInMyt() ? "The date cannot be in the past." : "The date cannot be before the appointment starts." };
  const limit = new Date(dayOf(todayInMyt()).getTime() + MAX_DAYS_AHEAD * 86_400_000).toISOString().slice(0, 10);
  if (text > limit) return { error: "The date is too far ahead (up to one year)." };
  return { iso: text };
}

// Only the people who may change a client's Manager or Partner may add or end a joint Manager.
export const canChangeJointManagers = (role: Role): boolean => CHANGE_CLIENT_LEADS_ROLES.includes(role);

// Two people saving at the same moment (for example both filling the last place) are handled by the database: one
// is told to look again, nothing is half saved.
const busy: Result = { ok: false, error: "Someone else changed the Managers of this company at the same moment. Refresh the page and check, then try again." };
const isBusy = (error: unknown) => typeof error === "object" && error !== null && "code" in error && ["P2034", "P2002"].includes(String((error as { code: unknown }).code));

export async function addJointManager(actor: Actor, clientId: string, staffId: string, reasonInput: unknown, startsOnInput?: unknown): Promise<Result> {
  if (!canChangeJointManagers(actor.role)) return { ok: false, error: "Only a Partner, Audit Administrative or Master Admin can appoint a joint Manager." };
  const reason = reasonOf(reasonInput);
  if (!reason) return { ok: false, fieldErrors: { reason: ["Give a reason (3 to 200 characters)."] } };
  const today = todayInMyt();
  const start = effectiveDate(startsOnInput, today);
  if ("error" in start) return { ok: false, fieldErrors: { startsOn: [start.error] } };

  try {
    return await db.$transaction(
      async (tx) => {
        const client = await tx.client.findUnique({ where: { id: clientId }, select: { name: true, managerId: true, removedAt: true } });
        if (!client) return { ok: false, error: "Client not found." };
        if (client.removedAt) return { ok: false, error: "This company has been removed from the listing." };
        if (!client.managerId) return { ok: false, error: "Appoint the primary Manager first." };
        if (client.managerId === staffId) return { ok: false, error: "This person is already the primary Manager." };
        const person = await tx.staff.findUnique({ where: { id: staffId }, select: { name: true, role: true, active: true } });
        if (!person || !person.active || !MANAGER_ROLES.includes(person.role)) return { ok: false, error: "A joint Manager must be an active Manager." };
        const open = await tx.clientJointManager.findMany({ where: { clientId, ...openTermWhere(today) }, select: { staffId: true } });
        if (open.some((row) => row.staffId === staffId)) return { ok: false, error: "This person is already a joint Manager of this company, or is already due to become one." };
        if (open.length >= MAX_JOINT_MANAGERS) {
          return { ok: false, error: `A company can have up to ${MAX_MANAGERS} Managers: one primary and ${MAX_JOINT_MANAGERS} joint. End a joint Manager first.` };
        }

        await tx.clientJointManager.create({ data: { clientId, staffId, startsOn: dayOf(start.iso), reason, addedById: actor.id } });
        await recordAudit(tx, {
          action: "JOINT_MANAGER_ADDED",
          actorId: actor.id,
          entityType: "Client",
          entityId: clientId,
          changes: { company: client.name, jointManager: person.name, from: start.iso, reason },
        });
        const later = start.iso > today;
        await tx.notification.create({
          data: {
            recipientId: staffId,
            clientId,
            kind: "JOB_ASSIGNED",
            message: later ? `${client.name}: you will be joint Manager from ${start.iso.split("-").reverse().join("/")}.` : `${client.name}: you have been appointed joint Manager.`,
          },
        });
        return {
          ok: true,
          message: later ? `${person.name} will become a joint Manager of ${client.name} on ${start.iso.split("-").reverse().join("/")}. No access before then.` : `${person.name} is now a joint Manager of ${client.name}.`,
        };
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    if (isBusy(error)) return busy;
    throw error;
  }
}

// `endsOnInput` is the first day the person no longer has access (blank means today, so access stops now).
export async function endJointManager(actor: Actor, clientId: string, staffId: string, reasonInput: unknown, endsOnInput?: unknown): Promise<Result> {
  if (!canChangeJointManagers(actor.role)) return { ok: false, error: "Only a Partner, Audit Administrative or Master Admin can end a joint Manager." };
  const reason = reasonOf(reasonInput);
  if (!reason) return { ok: false, fieldErrors: { reason: ["Give a reason (3 to 200 characters)."] } };
  const today = todayInMyt();

  try {
    return await db.$transaction(
      async (tx) => {
        const term = await tx.clientJointManager.findFirst({
          where: { clientId, staffId, ...openTermWhere(today) },
          include: { client: { select: { name: true } }, staff: { select: { name: true } } },
        });
        if (!term) return { ok: false, error: "This person is not a joint Manager of this company." };
        // An appointment that has not started yet is withdrawn: it ends today, before it ever began, so it never gives
        // access and no longer holds a place.
        const startIso = term.startsOn.toISOString().slice(0, 10);
        const withdrawing = startIso > today;
        const end = withdrawing ? { iso: today } : effectiveDate(endsOnInput, today);
        if ("error" in end) return { ok: false, fieldErrors: { endsOn: [end.error] } };
        // The term is kept, with its end date, so the history stays.
        await tx.clientJointManager.update({ where: { id: term.id }, data: { endsOn: dayOf(end.iso), endedById: actor.id, endReason: reason } });
        await recordAudit(tx, {
          action: "JOINT_MANAGER_ENDED",
          actorId: actor.id,
          entityType: "Client",
          entityId: clientId,
          changes: { company: term.client.name, jointManager: term.staff.name, until: end.iso, reason },
        });
        const later = end.iso > today;
        return {
          ok: true,
          message: withdrawing
            ? `The appointment of ${term.staff.name} as joint Manager of ${term.client.name} has been withdrawn.`
            : later
            ? `${term.staff.name} stays a joint Manager of ${term.client.name} until ${end.iso.split("-").reverse().join("/")}, then access stops.`
            : `${term.staff.name} is no longer a joint Manager of ${term.client.name}.`,
        };
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    if (isBusy(error)) return busy;
    throw error;
  }
}

// When someone becomes the primary Manager they stop being a joint Manager of the same company: one person, one
// place. Called wherever the primary Manager is changed. Only the joint term is closed: the Senior or Junior in charge
// and the rest of the team are not touched.
export async function endJointTermIfNowPrimary(tx: Tx, clientId: string, newPrimaryId: string | null, actorId: string): Promise<void> {
  if (!newPrimaryId) return;
  const today = todayInMyt();
  const terms = await tx.clientJointManager.findMany({ where: { clientId, staffId: newPrimaryId, ...openTermWhere(today) } });
  for (const term of terms) {
    await tx.clientJointManager.update({ where: { id: term.id }, data: { endsOn: dayOf(today), endedById: actorId, endReason: "Became the primary Manager" } });
  }
}

// The primary Manager and the current joint Managers of a company: everyone who is told about its work.
export async function managersToTell(tx: Pick<Tx, "clientJointManager">, client: { id: string; managerId: string | null }): Promise<string[]> {
  const joint = await currentJointManagerIds(tx, client.id);
  return [client.managerId, ...joint].filter((id, index, all): id is string => Boolean(id) && all.indexOf(id) === index);
}

// A Manager who leaves (deactivated, or last day passed) stops being a joint Manager of every company straight away,
// including appointments that had not started. The terms are kept, with the end date and reason, so the history shows
// who was a joint Manager and when.
export async function endJointTermsOfLeaver(tx: Tx, staffId: string, actorId: string | null): Promise<number> {
  // Someone kept on for an older unfinished job loses that access with the account.
  await tx.clientAssignedStaff.deleteMany({ where: { staffId, retainedForPeriodId: { not: null } } });
  const today = todayInMyt();
  const terms = await tx.clientJointManager.findMany({ where: { staffId, ...openTermWhere(today) }, select: { id: true, clientId: true } });
  if (terms.length === 0) return 0;
  for (const term of terms) {
    await tx.clientJointManager.update({ where: { id: term.id }, data: { endsOn: dayOf(today), endedById: actorId, endReason: "Left the firm or was deactivated" } });
    await recordAudit(tx, { action: "JOINT_MANAGER_ENDED", actorId: actorId ?? undefined, entityType: "Client", entityId: term.clientId, changes: { reason: "Left the firm or was deactivated" } });
  }
  return terms.length;
}

// ---- Changing the primary Manager ----

const changeReasonSchema = (value: unknown) => {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length >= 3 && text.length <= 200 ? text : null;
};
export const managerChangeReasonOf = changeReasonSchema;
export const MANAGER_CHANGE_REASON_ERROR = "Give a reason for changing the Manager (3 to 200 characters).";

// Keeps the record of a change of primary Manager: who, when it took effect, why, and the team as it stood just before.
// The change takes effect the day it is saved. Called inside the transaction that changes `Client.managerId`, before it.
export async function recordManagerChange(tx: Tx, actorId: string, clientId: string, fromId: string | null, toId: string | null, reason: string): Promise<void> {
  const [client, joint] = await Promise.all([
    tx.client.findUnique({
      where: { id: clientId },
      select: { senior: { select: { name: true } }, partner: { select: { name: true } }, assignedStaff: { select: { staff: { select: { name: true } } } } },
    }),
    tx.clientJointManager.findMany({ where: { clientId, ...activeTermWhere() }, select: { staff: { select: { name: true } } } }),
  ]);
  await tx.clientManagerChange.create({
    data: {
      clientId,
      fromId,
      toId,
      effectiveOn: dayOf(todayInMyt()),
      reason,
      changedById: actorId,
      team: {
        personInCharge: client?.senior?.name ?? null,
        assignedStaff: client?.assignedStaff.map((row) => row.staff.name) ?? [],
        partner: client?.partner?.name ?? null,
        jointManagers: joint.map((row) => row.staff.name),
      },
    },
  });
}
