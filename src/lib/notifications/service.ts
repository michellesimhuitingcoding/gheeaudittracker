import { withFyLabel } from "@/lib/periods/label";
import { stillOurClient } from "@/lib/clients/working";
import { JOINT_NOW, isManagerOf, managerIdsOf } from "@/lib/clients/manager-of";
import { managersToTell } from "@/lib/clients/managers";
import type { Prisma } from "@/generated/prisma/client";
import type { AuditStage, NotificationKind, Role } from "@/generated/prisma/enums";
import { daysSince, lastActivity } from "@/lib/checkin/activity";
import { db } from "@/lib/db";
import { BILLING_ROLES, PRINTING_ROLES, SECRETARIAL_ROLES, stageLabel } from "@/lib/jobs/stages";
import { availability } from "@/lib/away/status";
import { ROLE_LABELS, isOperationalRole } from "@/lib/roles";
import { DEADLINE_KINDS,
  type JobPeople,
  KINDS_BY_TAB,
  type NotificationTab,
  TURN_KINDS,
  groupByClient,
  popupFor,
  turnKind,
  turnRecipients,
} from "@/lib/notifications/rules";
import type { Settings } from "@/lib/settings/schema";
import { getSettings } from "@/lib/settings/service";

type Tx = Prisma.TransactionClient;
type Job = { id: string; year: number; clientId: string; clientName: string };

const jobName = (job: Job) => `FY ${job.year}`;

async function notify(tx: Tx, job: Job, kind: NotificationKind, recipientIds: string[], message: string) {
  if (recipientIds.length === 0) return;
  // Two audits in one calendar year are told apart by their year end.
  const text = await withFyLabel(tx, job, message);
  return tx.notification.createMany({
    data: [...new Set(recipientIds)].map((recipientId) => ({ recipientId, clientId: job.clientId, jobId: job.id, kind, message: text })),
  });
}

function close(tx: Tx, jobId: string, kinds: NotificationKind[], now = new Date()) {
  return tx.notification.updateMany({
    where: { jobId, kind: { in: kinds }, closedAt: null },
    data: { closedAt: now },
  });
}

// Secretarial's own turn notices are closed only by Secretarial recording their dates, not by a stage move.
function closeTurns(tx: Tx, jobId: string, now = new Date()) {
  return tx.notification.updateMany({
    where: { jobId, kind: { in: TURN_KINDS }, closedAt: null, recipient: { role: { notIn: [...SECRETARIAL_ROLES] } } },
    data: { closedAt: now },
  });
}

// Secretarial have recorded a date (the report and XBRL acknowledged, or the MBRS submitted): the client's team is told, with the date and who recorded it.
// The same goes for the acknowledgement of the report and XBRL. The team is the person in charge, the Manager and the assigned staff.
export async function notifySecretarialRecorded(
  tx: Tx,
  actorId: string,
  job: Job,
  kind: "MBRS_SUBMITTED" | "REPORT_ACKNOWLEDGED",
  people: { seniorId: string | null; managerId: string | null; jointManagerIds?: string[]; assignedStaffIds: string[] },
  text: string,
) {
  const ids = [people.seniorId, people.managerId, ...(people.jointManagerIds ?? []), ...people.assignedStaffIds].filter((id): id is string => Boolean(id) && id !== actorId);
  await notify(tx, job, kind, [...new Set(ids)], `${jobName(job)}: ${text}`);
}

// Printing is done but the XBRL is not: the people doing the job and the Manager are told.
export async function notifyXbrlWaiting(tx: Tx, job: Job, people: JobPeople) {
  const ids = [...turnRecipients("IN_PROGRESS", people), ...(people.managerId ? [people.managerId] : []), ...(people.jointManagerIds ?? [])];
  await notify(tx, job, "XBRL_WAITING", [...new Set(ids)], `${jobName(job)} has been printed — generate the XBRL so Secretarial can submit the MBRS.`);
}

// The report is printed and the XBRL ready: the active Secretarial staff are told to acknowledge the report and XBRL, and submit the MBRS.
// Skipped when they have already recorded both.
export async function notifySecretarial(
  tx: Tx,
  actorId: string,
  job: Job,
  dates: { reportAcknowledgedAt: Date | null; mbrsSubmittedAt: Date | null },
) {
  if (dates.reportAcknowledgedAt && dates.mbrsSubmittedAt) return;
  // When the secretarial work is with another firm, the client's own team records the two dates.
  const client = await tx.client.findUnique({
    where: { id: job.clientId },
    select: { services: true, managerId: true, jointManagers: JOINT_NOW, seniorId: true, assignedStaff: { select: { staffId: true } } },
  });
  if (client && !client.services.includes("SECRETARIAL")) {
    const team = [client.seniorId, ...managerIdsOf(client), ...client.assignedStaff.map((row) => row.staffId)].filter((id): id is string => Boolean(id) && id !== actorId);
    await notify(
      tx,
      job,
      "YOUR_TURN",
      [...new Set(team)],
      `${jobName(job)} has been printed — the secretarial work is with another firm, so please record when the report and XBRL were acknowledged and when the MBRS was submitted.`,
    );
    return;
  }
  const staff = await tx.staff.findMany({ where: { active: true, role: { in: [...SECRETARIAL_ROLES] } }, select: { id: true } });
  await notify(
    tx,
    job,
    "YOUR_TURN",
    staff.map((row) => row.id).filter((id) => id !== actorId),
    `${jobName(job)} has been printed — the auditor's report and XBRL are ready. Please acknowledge both and submit the MBRS.`,
  );
}

// One closing step is done (printing by Audit Admin, billing by Admin): that role's open turn notices are
// closed, and the other role's stay open.
export function closeClosingTurns(tx: Tx, jobId: string, roles: readonly Role[], now = new Date()) {
  return tx.notification.updateMany({
    where: { jobId, kind: { in: TURN_KINDS }, closedAt: null, recipient: { role: { in: [...roles] } } },
    data: { closedAt: now },
  });
}

// Activity on a job (check-in or stage move) clears its no-update alerts.
export function closeNoUpdateAlerts(tx: Tx, jobId: string) {
  return close(tx, jobId, ["NO_UPDATE_MANAGER", "NO_UPDATE_PARTNER"]);
}

// The client's Manager and the staff on the job.
function jobTeam(people: JobPeople): string[] {
  const staff = people.assignedStaff.filter((row) => isOperationalRole(row.role)).map((row) => row.staffId);
  return [...new Set([people.managerId, ...(people.jointManagerIds ?? []), people.seniorId, ...staff].filter((id): id is string => Boolean(id)))];
}

export async function notifyNote(tx: Tx, actorId: string, job: Job, people: JobPeople, author: string, body: string) {
  const text = body.length > 120 ? `${body.slice(0, 117)}…` : body;
  await notify(tx, job, "NOTE_ADDED", jobTeam(people).filter((id) => id !== actorId), `${jobName(job)} note from ${author}: ${text}`);
}

export async function notifyJobCreated(tx: Tx, actorId: string, job: Job, people: JobPeople) {
  const ids = turnRecipients(null, people).filter((id) => id !== actorId);
  await notify(tx, job, "YOUR_TURN", ids, `New audit job ${jobName(job)} — waiting for documents received.`);
}

// The old turn is done; only whoever works the new stage gets an action.
// The client's Manager hears about the move as FYI unless it is their turn.
export async function notifyStageChange(
  tx: Tx,
  actorId: string,
  job: Job,
  people: JobPeople,
  from: AuditStage | null,
  to: AuditStage,
) {
  await closeTurns(tx, job.id);
  await closeNoUpdateAlerts(tx, job.id);
  // Fieldwork has started, so the pre-audit deadline has been met.
  if (to === "IN_PROGRESS") await close(tx, job.id, DEADLINE_KINDS);

  // Printing is Audit Admin's and billing is Admin's, at the same time: the active people in each role hear it is their turn.
  const activeIn = async (roles: readonly Role[]) =>
    (await tx.staff.findMany({ where: { active: true, role: { in: [...roles] } }, select: { id: true } })).map((row) => row.id);
  const printers = to === "PRINTING" ? await activeIn(PRINTING_ROLES) : [];
  const billers = to === "PRINTING" ? await activeIn(BILLING_ROLES) : [];
  // When the Manager finishes the final review, the team is told to send the report for printing,
  // and Audit Admin is told printing is waiting.
  const team = to === "PRINTING" ? turnRecipients("IN_PROGRESS", people).filter((id) => id !== actorId) : [];
  if (team.length > 0) {
    await notify(tx, job, "YOUR_TURN", team, `Final review is done for ${jobName(job)} — please send the report for printing.`);
  }
  if (to === "PRINTING") {
    await notify(tx, job, "YOUR_TURN", printers.filter((id) => id !== actorId), `${jobName(job)} is ready for printing — your turn.`);
    await notify(tx, job, "YOUR_TURN", billers.filter((id) => id !== actorId), `${jobName(job)} is ready for billing — your turn.`);
  }
  const turn = to === "PRINTING" ? [...printers, ...billers].filter((id) => id !== actorId) : turnRecipients(to, people).filter((id) => id !== actorId);
  if (to !== "PRINTING" && to !== "DESPATCH") await notify(tx, job, turnKind(to), turn, `${jobName(job)} is at ${stageLabel(to)} — your turn.`);

  // The Manager approved the pre-audit in the Partner's place: the Partner hears it, as information only.
  if (from === "PRE_AUDIT" && isManagerOf(actorId, people)) {
    await notify(tx, job, "STAGE_CHANGED", [people.partnerId, ...people.signingPartnerIds].filter((id): id is string => Boolean(id)), `${jobName(job)} pre-audit was approved by the Manager.`);
  }

  const managers = [people.managerId, ...(people.jointManagerIds ?? [])].filter((id): id is string => Boolean(id));
  const manager = managers.filter((id) => id !== actorId && !turn.includes(id));
  // The staff on the job hear of the move too, unless they have already been told it is their turn.
  const others = jobTeam(people).filter((id) => id !== actorId && !managers.includes(id) && !turn.includes(id) && !team.includes(id));
  await notify(tx, job, "STAGE_CHANGED", others, `${jobName(job)} moved from ${stageLabel(from)} to ${stageLabel(to)}.`);
  // Documents in with nobody assigned yet is the Manager's cue to assign staff.
  const unassigned = !people.seniorId && people.assignedStaff.length === 0;
  if (to === "DOCUMENTS_RECEIVED" && unassigned) {
    await notify(tx, job, "DOCS_RECEIVED", manager, `Documents received for ${jobName(job)} — no staff assigned yet. Please assign.`);
  } else {
    await notify(tx, job, "STAGE_CHANGED", manager, `${jobName(job)} moved from ${stageLabel(from)} to ${stageLabel(to)}.`);
  }
}

// WORKFLOW.md §8/§12: no update for 7 days → Manager, 21 days → Partner.
// One open alert per job and level; activity closes it.
export async function raiseNoUpdateAlerts(now = new Date(), settings?: Settings): Promise<number> {
  const rules = settings ?? (await getSettings());
  const jobs = await db.auditJob.findMany({
    select: {
      id: true,
      year: true,
      createdAt: true,
      client: { select: { id: true, name: true, managerId: true, jointManagers: JOINT_NOW, partnerId: true } },
      checkIns: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
      stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
      notifications: {
        where: { kind: { in: ["NO_UPDATE_MANAGER", "NO_UPDATE_PARTNER"] }, closedAt: null },
        select: { kind: true },
      },
    },
    // A complete audit is not chased.
    where: { OR: [{ stage: null }, { stage: { not: "DESPATCH" } }], client: stillOurClient },
  });

  let raised = 0;
  for (const row of jobs) {
    const last = lastActivity([row.createdAt, row.checkIns[0]?.createdAt, row.stageChanges[0]?.at]) ?? row.createdAt;
    const days = daysSince(last, now);
    const open = new Set(row.notifications.map((n) => n.kind));
    const job = { id: row.id, year: row.year, clientId: row.client.id, clientName: row.client.name };
    const message = `${jobName(job)} has had no update for ${days} days.`;
    // Both Managers hear of a quiet job; the Partner too.
    const levels: [NotificationKind, number, string[]][] = [
      ["NO_UPDATE_MANAGER", rules.noUpdateManagerDays, managerIdsOf(row.client)],
      ["NO_UPDATE_PARTNER", rules.noUpdatePartnerDays, row.client.partnerId ? [row.client.partnerId] : []],
    ];
    for (const [kind, threshold, recipientIds] of levels) {
      if (!threshold || days < threshold || recipientIds.length === 0 || open.has(kind)) continue;
      for (const recipientId of recipientIds) await db.notification.create({ data: { recipientId, clientId: job.clientId, jobId: job.id, kind, message } });
      raised++;
    }
  }
  return raised;
}

const openFor = (viewerId: string, tab: NotificationTab) => ({
  recipientId: viewerId,
  kind: { in: KINDS_BY_TAB[tab] },
  closedAt: null,
});

export async function openCounts(viewerId: string): Promise<Record<NotificationTab, number>> {
  const [action, fyi] = await Promise.all([
    db.notification.count({ where: openFor(viewerId, "ACTION_REQUIRED") }),
    db.notification.count({ where: openFor(viewerId, "FYI") }),
  ]);
  return { ACTION_REQUIRED: action, FYI: fyi };
}

export async function openNotifications(viewerId: string, tab: NotificationTab) {
  const rows = await db.notification.findMany({
    where: openFor(viewerId, tab),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
    select: {
      id: true,
      clientId: true,
      jobId: true,
      taxJobId: true,
      kind: true,
      message: true,
      createdAt: true,
      client: { select: { name: true } },
    },
  });
  return groupByClient(rows.map(({ client, ...row }) => ({ ...row, clientName: client.name })));
}

// FYI items close when read. Action items close only when the work is done.
export async function markFyiRead(viewerId: string, clientId?: string) {
  await db.notification.updateMany({
    where: { ...openFor(viewerId, "FYI"), ...(clientId ? { clientId } : {}) },
    data: { closedAt: new Date() },
  });
}

// ---- Assignments and away conflicts ----

type ClientRef = { id: string; name: string; managerId: string | null };

// People newly assigned to a client hear about it; if any of them is away (now or soon),
// the client's Manager hears about that. Assigning staff answers a "Documents received" prompt.
export async function notifyAssignedTeam(tx: Tx, actorId: string, client: ClientRef, addedIds: string[], now = new Date()) {
  const ids = [...new Set(addedIds)];
  if (ids.length === 0) return;
  const people = await tx.staff.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, unavailableFrom: true, unavailableTo: true, unavailableReason: true },
  });

  const actor = await tx.staff.findUnique({ where: { id: actorId }, select: { name: true, role: true } });
  const assignedBy = actor ? `${actor.name} (${ROLE_LABELS[actor.role]}) - ` : "";
  await tx.notification.createMany({
    data: people
      .filter((person) => person.id !== actorId)
      .map((person) => ({
        recipientId: person.id,
        clientId: client.id,
        kind: "JOB_ASSIGNED" as const,
        message: `${assignedBy}you have been assigned to ${client.name}`,
      })),
  });

  const managersTold = (await managersToTell(tx, client)).filter((id) => id !== actorId);
  if (managersTold.length > 0) {
    const conflicts = people.flatMap((person) => {
      const { period } = availability(person, now);
      return period ? [`${person.name} is away (${period}) but is assigned to this client.`] : [];
    });
    if (conflicts.length > 0) {
      await tx.notification.createMany({
        data: managersTold.flatMap((recipientId) => conflicts.map((message) => ({ recipientId, clientId: client.id, kind: "AWAY_CONFLICT" as const, message }))),
      });
    }
  }

  await tx.notification.updateMany({
    where: { clientId: client.id, kind: "DOCS_RECEIVED", closedAt: null },
    data: { closedAt: now },
  });
}

// Someone is marked away: each Manager whose client they work on hears about it.
export async function notifyAwayStarted(
  tx: Tx,
  actorId: string,
  person: { id: string; name: string },
  period: string,
) {
  const clients = await tx.client.findMany({
    where: { ...stillOurClient, managerId: { not: null }, OR: [{ seniorId: person.id }, { assignedStaff: { some: { staffId: person.id } } }] },
    select: { id: true, name: true, managerId: true, jointManagers: JOINT_NOW },
  });
  await tx.notification.createMany({
    data: clients
      .flatMap((client) => managerIdsOf(client).filter((id) => id !== actorId).map((id) => ({ client, id })))
      .map(({ client, id }) => ({
        recipientId: id,
        clientId: client.id,
        kind: "AWAY_CONFLICT" as const,
        message: `${person.name} is away (${period}) but is assigned to this client.`,
      })),
  });
}

// ---- Popups ----

// Open notifications not yet shown as a popup, newest first.
export async function unreadPopups(viewerId: string) {
  // Popups switched off: the bell and the Notifications page still show everything.
  if (!(await getSettings()).popups) return [];
  const rows = await db.notification.findMany({
    where: { recipientId: viewerId, closedAt: null, shownAt: null },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 10,
    select: {
      id: true,
      kind: true,
      message: true,
      clientId: true,
      createdAt: true,
      client: { select: { name: true } },
      job: { select: { year: true } },
      taxJob: { select: { id: true } },
    },
  });
  return rows.map(popupFor);
}

// A popup is shown once: only the viewer's own notifications can be marked.
export async function markShown(viewerId: string, ids: string[]) {
  if (ids.length === 0) return 0;
  const result = await db.notification.updateMany({
    where: { id: { in: ids.slice(0, 50) }, recipientId: viewerId, shownAt: null },
    data: { shownAt: new Date() },
  });
  return result.count;
}
