import type { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { isManagerOf, JOINT_NOW, managedBy, withJoint } from "@/lib/clients/manager-of";
import { PICKER_GROUPS } from "@/lib/clients/staff-picker";
import { saveTeam } from "@/lib/clients/team";
import { stillOurClient } from "@/lib/clients/working";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { openAuditJobWhere, stageLabel } from "@/lib/jobs/stages";
import { notifyAssignedTeam } from "@/lib/notifications/service";
import { HANDOVER_REFUSED, handOverOlderPeriods, mayHandOverOlderJobs } from "@/lib/periods/access";
import { newestPeriodTeams } from "@/lib/planning/capacity-service";
import { PIC_ROLES, isManagerRole } from "@/lib/roles";
import { openTaxJobWhere } from "@/lib/tax/forms";
import { lockClient, plansFor } from "@/lib/planning/plans";
import { plansOf } from "@/lib/planning/rollover";
import { syncRetainedAccess } from "@/lib/periods/access";

// Resignation and notice handover (PL-05). The leaver keeps working until the last day. Nothing moves by itself and the system
// never picks a replacement: the company's own Manager chooses a person and the companies to move, sees what that changes, and
// confirms. Older unfinished periods stay with the people recorded for them unless the Manager ticks the deliberate handover.

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const ASSISTANT_ROLES: readonly Role[] = PICKER_GROUPS.map((group) => group.role);

export type LeaverCompany = {
  clientId: string;
  name: string;
  // How the leaver is on the company's standing team, if they are.
  standingRole: "PIC" | "ASSISTANT" | null;
  // Unfinished periods whose newest recorded team names the leaver.
  jobs: { periodId: string; periodEnd: string; label: string; stage: string }[];
  // Saved future plans (draft or ready, not yet used) that name the leaver.
  plans: { id: string; periodEnd: string; status: "DRAFT" | "READY"; as: "PIC" | "ASSISTANT" }[];
  mine: boolean;
};

export type Leavers = { id: string; name: string; role: Role; lastDay: string; companies: number }[];

// Staff on notice (a last day is set and they are still active), with how many companies they are on. Counts only.
export async function leaversOverview(viewer: Actor): Promise<Leavers> {
  const staff = await db.staff.findMany({ where: { active: true, lastDay: { not: null } }, select: { id: true, name: true, role: true, lastDay: true }, orderBy: { lastDay: "asc" } });
  const scope = viewer.role === "PARTNER" || viewer.role === "MASTER_ADMIN" ? {} : managedBy(viewer.id);
  const out: Leavers = [];
  for (const person of staff) {
    const companies = await db.client.count({ where: { AND: [stillOurClient, { status: "ACTIVE" }, scope, { OR: [{ seniorId: person.id }, { assignedStaff: { some: { staffId: person.id, retainedForPeriodId: null } } }] }] } });
    out.push({ id: person.id, name: person.name, role: person.role, lastDay: iso(person.lastDay!), companies });
  }
  return out;
}

export async function leaverWork(viewer: Actor, staffId: string) {
  const person = await db.staff.findUnique({ where: { id: staffId }, select: { id: true, name: true, role: true, lastDay: true, active: true } });
  if (!person) return null;
  const scope = viewer.role === "PARTNER" || viewer.role === "MASTER_ADMIN" ? {} : managedBy(viewer.id);
  const clients = await db.client.findMany({
    where: { AND: [stillOurClient, { status: "ACTIVE" }, scope] },
    select: {
      id: true, name: true, seniorId: true, managerId: true, jointManagers: JOINT_NOW,
      assignedStaff: { where: { retainedForPeriodId: null }, select: { staffId: true } },
      financialPeriods: { where: { OR: [{ auditJobs: { some: openAuditJobWhere } }, { taxJobs: { some: openTaxJobWhere } }] }, select: { id: true, endsOn: true, auditJobs: { where: openAuditJobWhere, select: { stage: true } }, taxJobs: { where: openTaxJobWhere, select: { form: true } } } },
    },
    orderBy: { name: "asc" },
  });
  const periodIds = clients.flatMap((c) => c.financialPeriods.map((p) => p.id));
  const teams = await newestPeriodTeams(periodIds);
  const rows: LeaverCompany[] = [];
  for (const client of clients) {
    const standingRole = client.seniorId === staffId ? "PIC" : client.assignedStaff.some((a) => a.staffId === staffId) ? "ASSISTANT" : null;
    const jobs = client.financialPeriods
      .filter((p) => {
        const t = teams.get(p.id);
        return t ? t.seniorId === staffId || t.assistantIds.includes(staffId) : false;
      })
      .flatMap((p) => [
        ...p.auditJobs.map((a) => ({ periodId: p.id, periodEnd: iso(p.endsOn), label: "Audit", stage: a.stage ? stageLabel(a.stage) : "Not started" })),
        ...p.taxJobs.map((t) => ({ periodId: p.id, periodEnd: iso(p.endsOn), label: String(t.form).replace(/_/g, " "), stage: "Open" })),
      ]);
    // Future plans naming the leaver: only the current plan of each year end counts.
    const saved = await plansFor(db, [client.id]);
    const plans = [...new Set(saved.map((pl) => pl.periodEnd))].flatMap((pe): LeaverCompany["plans"] => {
      const cur = plansOf(saved, pe)[0];
      if (!cur) return [];
      if (cur.seniorId === staffId) return [{ id: cur.id, periodEnd: pe, status: cur.status, as: "PIC" }];
      if (cur.assignedStaffIds.includes(staffId)) return [{ id: cur.id, periodEnd: pe, status: cur.status, as: "ASSISTANT" }];
      return [];
    });
    if (!standingRole && jobs.length === 0 && plans.length === 0) continue;
    rows.push({ clientId: client.id, name: client.name, standingRole, jobs, plans, mine: isManagerRole(viewer.role) && isManagerOf(viewer.id, withJoint(client)) });
  }
  return { person: { id: person.id, name: person.name, role: person.role, lastDay: person.lastDay ? iso(person.lastDay) : null, active: person.active }, companies: rows };
}

// Moves the leaver's place on the chosen companies to the replacement. One transaction: every company passes or nothing changes.
export async function reassignLeaver(actor: Actor, input: { leaverId?: unknown; replacementId?: unknown; clientIds?: unknown; moveOlderJobs?: unknown }, now = new Date()): Promise<Result> {
  const leaverId = typeof input.leaverId === "string" ? input.leaverId : "";
  const replacementId = typeof input.replacementId === "string" ? input.replacementId : "";
  const clientIds = Array.isArray(input.clientIds) ? [...new Set(input.clientIds.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 50))].slice(0, 200) : [];
  const moveOlder = input.moveOlderJobs === true || input.moveOlderJobs === "on";
  if (!leaverId || !replacementId) return { ok: false, error: "Choose the replacement." };
  if (leaverId === replacementId) return { ok: false, error: "The replacement must be someone other than the person leaving." };
  if (clientIds.length === 0) return { ok: false, error: "Choose at least one company." };

  return db.$transaction(async (tx: Prisma.TransactionClient): Promise<Result> => {
    const me = await tx.staff.findUnique({ where: { id: actor.id }, select: { id: true, role: true, active: true } });
    if (!me?.active || !isManagerRole(me.role)) return { ok: false, error: "Only an active Manager can move a leaver's companies." };
    const [leaver, replacement] = await Promise.all([
      tx.staff.findUnique({ where: { id: leaverId }, select: { id: true, name: true } }),
      tx.staff.findUnique({ where: { id: replacementId }, select: { id: true, name: true, role: true, active: true, lastDay: true } }),
    ]);
    if (!leaver) return { ok: false, error: "That person was not found." };
    // Eligibility is checked again here, on the server: active, not themselves leaving.
    if (!replacement?.active) return { ok: false, error: "The replacement is no longer active. Choose someone else." };
    if (replacement.lastDay) return { ok: false, error: `${replacement.name} is leaving on ${iso(replacement.lastDay).split("-").reverse().join("/")}. Choose someone who is staying.` };
    const clients = await tx.client.findMany({
      where: { AND: [{ id: { in: clientIds } }, stillOurClient, { status: "ACTIVE" }] },
      select: { id: true, name: true, seniorId: true, managerId: true, partnerId: true, jointManagers: JOINT_NOW, assignedStaff: { where: { retainedForPeriodId: null }, select: { staffId: true } } },
    });
    if (clients.length !== clientIds.length) return { ok: false, error: "A chosen company can no longer be changed (inactive, removed, or changing auditor)." };
    for (const client of clients) {
      if (!isManagerOf(me.id, withJoint(client))) return { ok: false, error: `${client.name}: only the company's Manager can move its team.` };
      if (moveOlder && !mayHandOverOlderJobs({ id: me.id, role: me.role }, client)) return { ok: false, error: `${client.name}: ${HANDOVER_REFUSED}` };
      const isPic = client.seniorId === leaverId;
      const isAssistant = client.assignedStaff.some((a) => a.staffId === leaverId);
      if (!isPic && !isAssistant) return { ok: false, error: `${client.name}: ${leaver.name} is not on its current team. Refresh the page.` };
      if (isPic && !PIC_ROLES.includes(replacement.role)) return { ok: false, error: `${client.name}: ${replacement.name} cannot be the person in charge (Junior or Senior only).` };
      if (!isPic && !ASSISTANT_ROLES.includes(replacement.role)) return { ok: false, error: `${client.name}: ${replacement.name} cannot be assisting staff here.` };
    }
    let moved = 0;
    for (const client of clients) {
      const isPic = client.seniorId === leaverId;
      const assisting = client.assignedStaff.map((a) => a.staffId).filter((id) => id !== leaverId);
      const seniorId = isPic ? replacementId : client.seniorId;
      const assignedStaffIds = [...new Set([...assisting, ...(isPic ? [] : [replacementId])])].filter((id) => id !== seniorId);
      await saveTeam(tx, me.id, client.id, { seniorId: seniorId ?? "", assignedStaffIds }, { seniorId: client.seniorId, assignedStaff: client.assignedStaff });
      if (moveOlder) await handOverOlderPeriods(tx, client.id, me.id);
      await recordAudit(tx, { action: "RESIGNATION_HANDOVER", actorId: me.id, entityType: "Client", entityId: client.id, changes: { from: leaver.name, to: replacement.name, role: isPic ? "person in charge" : "assisting", olderJobsMoved: moveOlder } });
      await notifyAssignedTeam(tx, me.id, { id: client.id, name: client.name, managerId: client.managerId }, [replacementId], now);
      moved += 1;
    }
    return { ok: true, message: `${moved} ${moved === 1 ? "company" : "companies"} moved from ${leaver.name} to ${replacement.name}.${moveOlder ? " Their older unfinished jobs moved too." : " Older unfinished jobs stay with the people recorded for them."}` };
  });
}



// Selective handover (PL-05). For each company the Manager chooses exactly which parts move to the replacement: the standing team
// (future work), individual unfinished jobs by period, and individual saved future plans. Anything not chosen stays where it is.
// One transaction: every chosen part passes its checks or nothing changes. The system never picks a replacement.
export type Selection = { clientId: string; standing: boolean; periodIds: string[]; planIds: string[] };

export async function reassignSelected(actor: Actor, input: { leaverId?: unknown; replacementId?: unknown; selections?: unknown }, now = new Date()): Promise<Result> {
  const leaverId = typeof input.leaverId === "string" ? input.leaverId : "";
  const replacementId = typeof input.replacementId === "string" ? input.replacementId : "";
  const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 50))].slice(0, 200) : []);
  const selections: Selection[] = (Array.isArray(input.selections) ? input.selections : []).slice(0, 200).map((raw) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return { clientId: typeof r.clientId === "string" ? r.clientId : "", standing: r.standing === true, periodIds: ids(r.periodIds), planIds: ids(r.planIds) };
  }).filter((sel) => sel.clientId && (sel.standing || sel.periodIds.length > 0 || sel.planIds.length > 0));
  if (!leaverId || !replacementId) return { ok: false, error: "Choose the replacement." };
  if (leaverId === replacementId) return { ok: false, error: "The replacement must be someone other than the person leaving." };
  if (selections.length === 0) return { ok: false, error: "Tick at least one thing to move." };

  // A refusal inside the transaction throws so that everything written before it is rolled back: all or nothing.
  return db.$transaction(async (tx: Prisma.TransactionClient): Promise<Result> => {
    const result = await reassignInside(tx, actor, { leaverId, replacementId, selections }, now);
    if (!result.ok) throw new Refused(result);
    return result;
  }).catch((error: unknown) => {
    if (error instanceof Refused) return error.result;
    throw error;
  });
}

class Refused extends Error {
  constructor(readonly result: Result) {
    super("refused");
  }
}

async function reassignInside(tx: Prisma.TransactionClient, actor: Actor, { leaverId, replacementId, selections }: { leaverId: string; replacementId: string; selections: Selection[] }, now: Date): Promise<Result> {
  {
    const me = await tx.staff.findUnique({ where: { id: actor.id }, select: { id: true, role: true, active: true } });
    if (!me?.active || !isManagerRole(me.role)) return { ok: false, error: "Only an active Manager can move a leaver's work." };
    const [leaver, replacement] = await Promise.all([
      tx.staff.findUnique({ where: { id: leaverId }, select: { id: true, name: true } }),
      tx.staff.findUnique({ where: { id: replacementId }, select: { id: true, name: true, role: true, active: true, lastDay: true } }),
    ]);
    if (!leaver) return { ok: false, error: "That person was not found." };
    if (!replacement?.active) return { ok: false, error: "The replacement is no longer active. Choose someone else." };
    if (replacement.lastDay) return { ok: false, error: `${replacement.name} is leaving on ${iso(replacement.lastDay).split("-").reverse().join("/")}. Choose someone who is staying.` };
    const picOk = PIC_ROLES.includes(replacement.role);
    const assistOk = ASSISTANT_ROLES.includes(replacement.role);
    const counts = { standing: 0, jobs: 0, plans: 0 };
    for (const sel of [...selections].sort((a, b) => a.clientId.localeCompare(b.clientId))) {
      await lockClient(tx, sel.clientId);
      const client = await tx.client.findFirst({
        where: { AND: [{ id: sel.clientId }, stillOurClient, { status: "ACTIVE" }] },
        select: { id: true, name: true, seniorId: true, managerId: true, partnerId: true, jointManagers: JOINT_NOW, assignedStaff: { where: { retainedForPeriodId: null }, select: { staffId: true } } },
      });
      if (!client) return { ok: false, error: "A chosen company can no longer be changed (inactive, removed, or changing auditor)." };
      if (!isManagerOf(me.id, withJoint(client))) return { ok: false, error: `${client.name}: only the company's Manager can move its work.` };

      // 1. Individual unfinished jobs, by period. Each must be unfinished and its newest recorded team must still name the leaver.
      if (sel.periodIds.length > 0) {
        const open = await tx.financialPeriod.findMany({ where: { id: { in: sel.periodIds }, clientId: client.id, OR: [{ auditJobs: { some: openAuditJobWhere } }, { taxJobs: { some: openTaxJobWhere } }] }, select: { id: true, endsOn: true } });
        if (open.length !== sel.periodIds.length) return { ok: false, error: `${client.name}: a chosen job is no longer open. Refresh the page.` };
        for (const period of open) {
          const team = await tx.periodTeam.findFirst({ where: { periodId: period.id }, orderBy: { recordedAt: "desc" } });
          const wasPic = team?.seniorId === leaverId;
          const wasAssistant = team?.assignedStaffIds.includes(leaverId) ?? false;
          if (!team || (!wasPic && !wasAssistant)) return { ok: false, error: `${client.name}, year end ${iso(period.endsOn).split("-").reverse().join("/")}: ${leaver.name} is no longer on this job. Refresh the page.` };
          if (wasPic && !picOk) return { ok: false, error: `${client.name}: ${replacement.name} cannot be the person in charge (Junior or Senior only).` };
          if (!wasPic && !assistOk) return { ok: false, error: `${client.name}: ${replacement.name} cannot be assisting staff here.` };
          const seniorId = wasPic ? replacementId : team.seniorId;
          const assignedStaffIds = [...new Set([...team.assignedStaffIds.filter((id) => id !== leaverId), ...(wasPic ? [] : [replacementId])])].filter((id) => id !== seniorId);
          await tx.periodTeam.create({ data: { periodId: period.id, managerId: team.managerId, seniorId, jointManagerIds: team.jointManagerIds, assignedStaffIds, origin: "HANDOVER", recordedById: me.id } });
          counts.jobs += 1;
        }
        await syncRetainedAccess(tx, client.id, me.id);
      }

      // 2. Saved future plans: a new plan supersedes the old one, which stays as history.
      if (sel.planIds.length > 0) {
        const saved = await plansFor(tx, [client.id]);
        for (const planId of sel.planIds) {
          const plan = saved.find((pl) => pl.id === planId);
          const cur = plan ? plansOf(saved, plan.periodEnd)[0] : null;
          if (!plan || !cur || cur.id !== plan.id) return { ok: false, error: `${client.name}: a chosen plan was changed or withdrawn. Refresh the page.` };
          const wasPic = plan.seniorId === leaverId;
          if (!wasPic && !plan.assignedStaffIds.includes(leaverId)) return { ok: false, error: `${client.name}: ${leaver.name} is no longer named in the plan for ${iso(new Date(`${plan.periodEnd}T00:00:00Z`)).split("-").reverse().join("/")}.` };
          if (wasPic && !picOk) return { ok: false, error: `${client.name}: ${replacement.name} cannot be the person in charge of a plan (Junior or Senior only).` };
          if (!wasPic && !assistOk) return { ok: false, error: `${client.name}: ${replacement.name} cannot be assisting staff in a plan.` };
          const seniorId = wasPic ? replacementId : plan.seniorId;
          const assignedStaffIds = [...new Set([...plan.assignedStaffIds.filter((id) => id !== leaverId), ...(wasPic ? [] : [replacementId])])].filter((id) => id !== seniorId);
          const made = await tx.jobPlan.create({ data: { clientId: client.id, periodEnd: new Date(`${plan.periodEnd}T00:00:00Z`), seniorId, assignedStaffIds, note: `Handover from ${leaver.name}`, authorisedById: me.id, status: plan.status } });
          await recordAudit(tx, { action: "JOB_PLAN_SAVED", actorId: me.id, entityType: "Client", entityId: client.id, changes: { planId: made.id, periodEnd: plan.periodEnd, supersedes: plan.id, handoverFrom: leaver.name, to: replacement.name } });
          counts.plans += 1;
        }
      }

      // 3. The standing team (future work), only when ticked.
      if (sel.standing) {
        const isPic = client.seniorId === leaverId;
        const isAssistant = client.assignedStaff.some((a) => a.staffId === leaverId);
        if (!isPic && !isAssistant) return { ok: false, error: `${client.name}: ${leaver.name} is not on its standing team. Refresh the page.` };
        if (isPic && !picOk) return { ok: false, error: `${client.name}: ${replacement.name} cannot be the person in charge (Junior or Senior only).` };
        if (!isPic && !assistOk) return { ok: false, error: `${client.name}: ${replacement.name} cannot be assisting staff here.` };
        const assisting = client.assignedStaff.map((a) => a.staffId).filter((id) => id !== leaverId);
        const seniorId = isPic ? replacementId : client.seniorId;
        const assignedStaffIds = [...new Set([...assisting, ...(isPic ? [] : [replacementId])])].filter((id) => id !== seniorId);
        await saveTeam(tx, me.id, client.id, { seniorId: seniorId ?? "", assignedStaffIds }, { seniorId: client.seniorId, assignedStaff: client.assignedStaff });
        await syncRetainedAccess(tx, client.id, me.id);
        counts.standing += 1;
      }
      await recordAudit(tx, { action: "RESIGNATION_HANDOVER", actorId: me.id, entityType: "Client", entityId: client.id, changes: { from: leaver.name, to: replacement.name, standingTeam: sel.standing, jobs: sel.periodIds.length, plans: sel.planIds.length } });
      await notifyAssignedTeam(tx, me.id, { id: client.id, name: client.name, managerId: client.managerId }, [replacementId], now);
    }
    const parts = [counts.standing ? `${counts.standing} standing ${counts.standing === 1 ? "team" : "teams"}` : "", counts.jobs ? `${counts.jobs} unfinished ${counts.jobs === 1 ? "job" : "jobs"}` : "", counts.plans ? `${counts.plans} future ${counts.plans === 1 ? "plan" : "plans"}` : ""].filter(Boolean);
    return { ok: true, message: `Moved ${parts.join(", ")} from ${leaver.name} to ${replacement.name}. Anything not ticked stayed where it was.` };
  }
}
