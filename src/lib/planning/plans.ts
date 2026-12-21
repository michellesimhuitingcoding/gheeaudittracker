import type { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { periodEnds } from "@/lib/calendar-deadlines";
import { JOINT_NOW, isManagerOf, managedBy, withJoint } from "@/lib/clients/manager-of";
import { PICKER_GROUPS } from "@/lib/clients/staff-picker";
import { stillOurClient } from "@/lib/clients/working";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import type { FormState } from "@/lib/form-state";
import { isAuditable } from "@/lib/jobs/service";
import { unfinishedPeriodWhere } from "@/lib/periods/team";
import { plannedLoad, planProblem, plansOf, pendingPeriods, previewRows, unsuitable, withdrawalEffect, type PlanCompany, type PlanStaff, type PlannedLoad, type SavedPlan } from "@/lib/planning/rollover";
import { PIC_ROLES, isManagerRole } from "@/lib/roles";
import { getSettings } from "@/lib/settings/service";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
type Q = Prisma.TransactionClient;
const iso = (date: Date) => date.toISOString().slice(0, 10);
const dmy = (value: string) => value.split("-").reverse().join("/");
const ASSISTANT_ROLES: readonly Role[] = PICKER_GROUPS.map((group) => group.role);
const eligibleWhere = { AND: [stillOurClient, { status: "ACTIVE" as const }] };

// Who may read plans and the preview: the Manager grades (their own companies), Partners and the Master Admin (whole firm,
// read-only). Only the company's own Manager saves or withdraws a plan.
export const canViewPlans = (role: Role) => isManagerRole(role) || role === "PARTNER" || role === "MASTER_ADMIN";
export const canPlanFor = (actor: Actor, client: { managerId: string | null; jointManagers?: { staffId: string }[] }) => isManagerRole(actor.role) && isManagerOf(actor.id, withJoint(client));

const companySelect = {
  id: true,
  name: true,
  entityType: true,
  services: true,
  fyeDay: true,
  fyeMonth: true,
  incorporationDate: true,
  managerId: true,
  partnerId: true,
  seniorId: true,
  jointManagers: JOINT_NOW,
  assignedStaff: { where: { retainedForPeriodId: null }, select: { staffId: true } },
  financialPeriods: { select: { endsOn: true, teams: { select: { id: true }, take: 1 } } },
} as const;

type CompanyRow = Prisma.ClientGetPayload<{ select: typeof companySelect }>;

async function toPlanCompanies(q: Q, rows: CompanyRow[], today: string): Promise<PlanCompany[]> {
  const year = Number(today.slice(0, 4));
  const unfinished = rows.length ? await q.financialPeriod.findMany({ where: { clientId: { in: rows.map((row) => row.id) }, ...unfinishedPeriodWhere }, select: { clientId: true, endsOn: true } }) : [];
  return rows.map((row) => {
    const recorded = row.financialPeriods.map((p) => iso(p.endsOn)).sort();
    return {
      id: row.id,
      name: row.name,
      managerIds: [...new Set([...(row.managerId ? [row.managerId] : []), ...row.jointManagers.map((j) => j.staffId)])],
      partnerId: row.partnerId,
      standing: { seniorId: row.seniorId, assignedStaffIds: row.assignedStaff.map((a) => a.staffId).filter((id) => id !== row.seniorId) },
      fyeDay: row.fyeDay,
      fyeMonth: row.fyeMonth,
      incorporationDate: row.incorporationDate ? iso(row.incorporationDate) : null,
      applicable: isAuditable(row) || row.services.includes("TAX"),
      // Wide enough for the longest horizon (36 months) forwards and the history window (36 months) backwards.
      periodEnds: periodEnds({ fyeDay: row.fyeDay, fyeMonth: row.fyeMonth, periods: recorded }, year - 3, year + 4),
      recordedEnds: row.financialPeriods.filter((p) => p.teams.length > 0).map((p) => iso(p.endsOn)),
      earliestRecorded: recorded[0] ?? null,
      unfinishedEnds: unfinished.filter((u) => u.clientId === row.id).map((u) => iso(u.endsOn)).sort(),
    };
  });
}

async function staffMap(q: Q): Promise<Map<string, PlanStaff>> {
  const rows = await q.staff.findMany({ select: { id: true, name: true, role: true, active: true, lastDay: true, unavailableFrom: true, unavailableTo: true } });
  return new Map(
    rows.map((s) => [s.id, { id: s.id, name: s.name, role: s.role, active: s.active, lastDay: s.lastDay ? iso(s.lastDay) : null, awayFrom: s.unavailableFrom ? iso(s.unavailableFrom) : null, awayTo: s.unavailableTo ? iso(s.unavailableTo) : null }]),
  );
}

type PlanRow = Prisma.JobPlanGetPayload<{ include: { authorisedBy: { select: { name: true } } } }>;
const toSaved = (p: PlanRow): SavedPlan & { clientId: string } => ({
  id: p.id,
  clientId: p.clientId,
  periodEnd: iso(p.periodEnd),
  seniorId: p.seniorId,
  assignedStaffIds: p.assignedStaffIds,
  note: p.note,
  authorisedById: p.authorisedById,
  authorisedByName: p.authorisedBy.name,
  authorisedAt: p.authorisedAt.toISOString(),
});

async function plansFor(q: Q, clientIds: string[]) {
  const rows = clientIds.length ? await q.jobPlan.findMany({ where: { clientId: { in: clientIds }, withdrawnAt: null }, include: { authorisedBy: { select: { name: true } } } }) : [];
  return rows.map(toSaved);
}

async function loadPreview(where: object, now: Date) {
  const today = todayInMyt(now);
  const settings = await getSettings();
  const rows = await db.client.findMany({ where: { AND: [eligibleWhere, where] }, select: companySelect, orderBy: { name: "asc" } });
  const [companies, staff, plans] = await Promise.all([toPlanCompanies(db, rows, today), staffMap(db), plansFor(db, rows.map((r) => r.id))]);
  return { today, horizon: settings.planningHorizonMonths, rows, staff, plans, preview: previewRows(companies, plans, staff, today, settings.planningHorizonMonths) };
}

// The preview for the viewer's companies: a Manager's own (primary or joint), or the whole firm for Partners and the Master Admin.
// It reads only. Nothing is recorded, opened or assigned.
// `unusable` lists saved plans whose company is no longer eligible (inactive, removed, changing auditor): they are never dropped silently.
export async function rolloverPreview(viewer: Actor, now = new Date()) {
  const scope = viewer.role === "PARTNER" || viewer.role === "MASTER_ADMIN" ? {} : managedBy(viewer.id);
  const loaded = await loadPreview(scope, now);
  const unusable = await db.jobPlan.findMany({
    where: { withdrawnAt: null, client: { AND: [scope, { NOT: eligibleWhere }] } },
    include: { authorisedBy: { select: { name: true } }, client: { select: { name: true, status: true } } },
    orderBy: [{ periodEnd: "asc" }],
  });
  return {
    today: loaded.today,
    horizon: loaded.horizon,
    staff: loaded.staff,
    rows: loaded.preview,
    canPlan: new Map(loaded.rows.map((r) => [r.id, canPlanFor(viewer, r)])),
    unusable: unusable.map((p) => ({ id: p.id, clientId: p.clientId, clientName: p.client.name, periodEnd: iso(p.periodEnd), authorisedByName: p.authorisedBy.name })),
  };
}

// How many companies each person would lead or assist within the planning horizon, firm-wide. Counts only: no company, plan or
// fee is returned. For Staff Capacity, beside what each person carries now.
export async function firmPlannedLoad(now = new Date()): Promise<Map<string, PlannedLoad>> {
  return plannedLoad((await loadPreview({}, now)).preview);
}

// ---- server-side checks, repeated on every save and again before any future activation ----

// The actor as the database has them now, never as the session remembers them.
async function freshManager(q: Q, actorId: string): Promise<{ id: string; role: Role } | null> {
  const row = await q.staff.findUnique({ where: { id: actorId }, select: { id: true, role: true, active: true } });
  return row?.active && isManagerRole(row.role) ? { id: row.id, role: row.role } : null;
}

async function lockClient(tx: Q, clientId: string) {
  await tx.$queryRaw`SELECT id FROM "Client" WHERE id = ${clientId} FOR UPDATE`;
}

// Is this a period the company is expected to have and a plan may be made for? Returns the reason if not.
function plannable(pending: ReturnType<typeof pendingPeriods>[number] | undefined): string | null {
  if (!pending) return "That year end is not one the company is expected to have in the planning horizon. Refresh the page.";
  if (pending.planOnly) return "That year end is no longer one of the company's expected year ends. Withdraw the old plan, then plan the expected year end.";
  if (pending.bucket === "HISTORICAL") return "That period ended more than 12 months ago. It is for review only: nothing is planned or opened automatically for it.";
  return null;
}

// Saves a plan for one of the company's coming (or just ended, unopened) periods. A new version each time; older ones stay as history.
// `expectedPlanId` is the plan the Manager was looking at ("" when there was none). If someone saved or withdrew in between, it is refused.
export async function savePlan(
  actor: Actor,
  clientId: string,
  input: { periodEnd?: unknown; seniorId?: unknown; assignedStaffIds?: unknown; note?: unknown; expectedPlanId?: unknown },
  now = new Date(),
): Promise<Result> {
  const today = todayInMyt(now);
  const periodEnd = typeof input.periodEnd === "string" ? input.periodEnd : "";
  const expected = typeof input.expectedPlanId === "string" ? input.expectedPlanId : "";
  const seniorId = typeof input.seniorId === "string" && input.seniorId ? input.seniorId : null;
  const list = Array.isArray(input.assignedStaffIds) ? input.assignedStaffIds.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 50) : [];
  const assignedStaffIds = [...new Set(list)].filter((id) => id !== seniorId).slice(0, 50);
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 500) || null : null;
  const settings = await getSettings();

  return db.$transaction(async (tx) => {
    // One save or withdrawal per company at a time.
    await lockClient(tx, clientId);
    const me = await freshManager(tx, actor.id);
    if (!me) return { ok: false, error: "Only an active Manager can save a plan." };
    const client = await tx.client.findFirst({ where: { AND: [{ id: clientId }, eligibleWhere] }, select: companySelect });
    if (!client) return { ok: false, error: "This company can no longer be planned (it is inactive, removed, or changing auditor)." };
    if (!canPlanFor(me, client)) return { ok: false, error: "Only the company's Manager can save its plan." };
    const [company] = await toPlanCompanies(tx, [client], today);
    if (!company.applicable) return { ok: false, error: "The company has no Audit or Tax service that applies." };
    const existing = (await plansFor(tx, [clientId])).filter((p) => p.periodEnd === periodEnd);
    const target = pendingPeriods(company, existing.map((p) => p.periodEnd), today, settings.planningHorizonMonths).find((p) => p.periodEnd === periodEnd);
    const notPlannable = plannable(target);
    if (notPlannable) return { ok: false, error: notPlannable };

    const current = plansOf(existing, periodEnd)[0] ?? null;
    if ((current?.id ?? "") !== expected) {
      return { ok: false, error: current ? `Someone else saved a plan for this year end (${current.authorisedByName}, ${dmy(current.authorisedAt.slice(0, 10))}) after you opened it. Refresh to see it before saving again.` : "The plan you were looking at was withdrawn. Refresh before saving again." };
    }
    const problem = planProblem({ seniorId, assignedStaffIds }, await staffMap(tx), PIC_ROLES, ASSISTANT_ROLES);
    if (problem) return { ok: false, error: problem };

    const plan = await tx.jobPlan.create({ data: { clientId, periodEnd: new Date(`${periodEnd}T00:00:00Z`), seniorId, assignedStaffIds, note, authorisedById: me.id } });
    await recordAudit(tx, { action: "JOB_PLAN_SAVED", actorId: me.id, entityType: "Client", entityId: clientId, changes: { planId: plan.id, periodEnd, supersedes: current?.id ?? null, seniorId, assignedStaffIds, ...(note ? { note } : {}) } });
    return { ok: true, message: `Plan saved for the year end ${dmy(periodEnd)}. It changes nothing today: it is used when that period's team is recorded.` };
  });
}

// Withdraws the CURRENT plan of a period, and says what becomes effective. Refused if the plan is no longer the current one.
export async function withdrawPlan(actor: Actor, planId: string): Promise<Result> {
  const found = await db.jobPlan.findUnique({ where: { id: planId }, select: { clientId: true } });
  if (!found) return { ok: false, error: "Plan not found." };
  return db.$transaction(async (tx) => {
    await lockClient(tx, found.clientId);
    const me = await freshManager(tx, actor.id);
    if (!me) return { ok: false, error: "Only an active Manager can withdraw a plan." };
    const plan = await tx.jobPlan.findUnique({ where: { id: planId }, include: { client: { select: { managerId: true, jointManagers: JOINT_NOW } } } });
    if (!plan || plan.withdrawnAt) return { ok: false, error: "This plan was already withdrawn. Refresh to see what is effective now." };
    if (!canPlanFor(me, plan.client)) return { ok: false, error: "Only the company's Manager can withdraw its plan." };
    const periodEnd = iso(plan.periodEnd);
    const live = (await plansFor(tx, [plan.clientId])).filter((p) => p.periodEnd === periodEnd);
    const [newest, earlier = null] = plansOf(live, periodEnd);
    if (newest?.id !== planId) return { ok: false, error: "A newer plan has been saved for this year end since you opened it. Refresh to see it." };
    await tx.jobPlan.update({ where: { id: planId }, data: { withdrawnAt: new Date(), withdrawnById: me.id } });
    await recordAudit(tx, { action: "JOB_PLAN_WITHDRAWN", actorId: me.id, entityType: "Client", entityId: plan.clientId, changes: { planId, periodEnd, nowEffective: earlier?.id ?? "standing team" } });
    return {
      ok: true,
      message: earlier
        ? `Plan withdrawn. The earlier plan saved by ${earlier.authorisedByName} on ${dmy(earlier.authorisedAt.slice(0, 10))} is now effective for the year end ${dmy(periodEnd)}.`
        : `Plan withdrawn. No plan is left for the year end ${dmy(periodEnd)}, so the company's standing team will be carried forward.`,
    };
  });
}

export { withdrawalEffect };

// Every check that must still hold before a plan (or a carried-forward team) could ever be activated. Nothing calls this to activate
// anything: automatic rollover does not exist and is off. It re-reads everything from the database, not from the saved plan.
export async function revalidateForActivation(clientId: string, periodEnd: string, now = new Date()): Promise<{ ok: boolean; problems: string[] }> {
  const today = todayInMyt(now);
  const settings = await getSettings();
  const problems: string[] = [];
  const client = await db.client.findFirst({ where: { AND: [{ id: clientId }, eligibleWhere] }, select: companySelect });
  if (!client) return { ok: false, problems: ["The company is no longer eligible (inactive, removed, or changing auditor)."] };
  const [company] = await toPlanCompanies(db, [client], today);
  if (!company.applicable) problems.push("The company has no Audit or Tax service that applies.");
  const plans = (await plansFor(db, [clientId])).filter((p) => p.periodEnd === periodEnd);
  const pending = pendingPeriods(company, plans.map((p) => p.periodEnd), today, settings.planningHorizonMonths).find((p) => p.periodEnd === periodEnd);
  if (company.recordedEnds.includes(periodEnd)) problems.push("This period already has a recorded team. It is never overwritten.");
  else if (!pending) problems.push("This is not an expected year end for the company in the planning horizon.");
  else if (pending.planOnly) problems.push("This year end is no longer one of the company's expected year ends.");
  else if (pending.bucket === "HISTORICAL") problems.push("This period ended more than 12 months ago and is for review only.");
  const staff = await staffMap(db);
  const plan = plansOf(plans, periodEnd)[0] ?? null;
  const team = plan ?? company.standing;
  if (!team.seniorId) problems.push("No person in charge.");
  const people = [...(team.seniorId ? [team.seniorId] : []), ...team.assignedStaffIds];
  for (const id of people) {
    const why = unsuitable(staff.get(id));
    if (why) problems.push(`${staff.get(id)?.name ?? "A chosen person"} is ${why}.`);
  }
  const problem = planProblem({ seniorId: team.seniorId, assignedStaffIds: team.assignedStaffIds }, staff, PIC_ROLES, ASSISTANT_ROLES);
  // planProblem covers wrong roles and the like; the loop above already names anyone leaving or inactive.
  if (problem && problems.length === 0) problems.push(problem);
  const activeManagers = company.managerIds.filter((id) => staff.get(id)?.active && staff.get(id) && isManagerRole(staff.get(id)!.role));
  if (activeManagers.length === 0) problems.push("The company has no active Manager.");
  // A plan stays valid only while its author is still an active Manager of the company; otherwise the current Manager authorises it again.
  if (plan && !(activeManagers.includes(plan.authorisedById))) problems.push("The Manager who saved this plan is no longer the company's active Manager. The current Manager must save it again.");
  return { ok: problems.length === 0, problems };
}
