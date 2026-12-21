import type { Role } from "@/generated/prisma/enums";
import { periodEnds } from "@/lib/calendar-deadlines";
import { JOINT_NOW, isManagerOf, managedBy, withJoint } from "@/lib/clients/manager-of";
import { PICKER_GROUPS } from "@/lib/clients/staff-picker";
import { stillOurClient } from "@/lib/clients/working";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import type { FormState } from "@/lib/form-state";
import { unfinishedPeriodWhere } from "@/lib/periods/team";
import { planProblem, previewRows, targetPeriodEnd, type PlanCompany, type PlanStaff, type SavedPlan } from "@/lib/planning/rollover";
import { PIC_ROLES, isManagerRole } from "@/lib/roles";

type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
const iso = (date: Date) => date.toISOString().slice(0, 10);
const ASSISTANT_ROLES: readonly Role[] = PICKER_GROUPS.map((group) => group.role);

// Who may read plans and the preview: the Manager grades (their own companies), Partners and the Master Admin (whole firm,
// read-only). Only the company's own Manager saves or withdraws a plan.
export const canViewPlans = (role: Role) => isManagerRole(role) || role === "PARTNER" || role === "MASTER_ADMIN";
export const canPlanFor = (actor: Actor, client: { managerId: string | null; jointManagers?: { staffId: string }[] }) => isManagerRole(actor.role) && isManagerOf(actor.id, withJoint(client));

const companySelect = {
  id: true,
  name: true,
  fyeDay: true,
  fyeMonth: true,
  managerId: true,
  partnerId: true,
  seniorId: true,
  jointManagers: JOINT_NOW,
  assignedStaff: { where: { retainedForPeriodId: null }, select: { staffId: true } },
  financialPeriods: { select: { endsOn: true, teams: { select: { id: true }, take: 1 } } },
} as const;

type CompanyRow = Awaited<ReturnType<typeof readCompanies>>[number];
async function readCompanies(where: object) {
  return db.client.findMany({ where: { AND: [stillOurClient, { status: "ACTIVE" }, where] }, select: companySelect, orderBy: { name: "asc" } });
}

async function toPlanCompanies(rows: CompanyRow[], today: string): Promise<PlanCompany[]> {
  const year = Number(today.slice(0, 4));
  const unfinished = rows.length
    ? await db.financialPeriod.findMany({ where: { clientId: { in: rows.map((row) => row.id) }, ...unfinishedPeriodWhere }, select: { clientId: true, endsOn: true } })
    : [];
  return rows.map((row) => {
    const recorded = row.financialPeriods.map((p) => iso(p.endsOn));
    return {
      id: row.id,
      name: row.name,
      managerIds: [...new Set([...(row.managerId ? [row.managerId] : []), ...row.jointManagers.map((j) => j.staffId)])],
      partnerId: row.partnerId,
      standing: { seniorId: row.seniorId, assignedStaffIds: row.assignedStaff.map((a) => a.staffId).filter((id) => id !== row.seniorId) },
      fyeDay: row.fyeDay,
      fyeMonth: row.fyeMonth,
      periodEnds: periodEnds({ fyeDay: row.fyeDay, fyeMonth: row.fyeMonth, periods: recorded }, year - 1, year + 2),
      recordedEnds: row.financialPeriods.filter((p) => p.teams.length > 0).map((p) => iso(p.endsOn)),
      unfinishedEnds: unfinished.filter((u) => u.clientId === row.id).map((u) => iso(u.endsOn)).sort(),
    };
  });
}

async function staffMap(): Promise<Map<string, PlanStaff>> {
  const rows = await db.staff.findMany({ select: { id: true, name: true, role: true, active: true, lastDay: true, unavailableFrom: true, unavailableTo: true } });
  return new Map(
    rows.map((s) => [s.id, { id: s.id, name: s.name, role: s.role, active: s.active, lastDay: s.lastDay ? iso(s.lastDay) : null, awayFrom: s.unavailableFrom ? iso(s.unavailableFrom) : null, awayTo: s.unavailableTo ? iso(s.unavailableTo) : null }]),
  );
}

async function plansFor(clientIds: string[]) {
  const rows = clientIds.length
    ? await db.jobPlan.findMany({ where: { clientId: { in: clientIds }, withdrawnAt: null }, include: { authorisedBy: { select: { name: true } } } })
    : [];
  return rows.map((p) => ({
    id: p.id,
    clientId: p.clientId,
    periodEnd: iso(p.periodEnd),
    seniorId: p.seniorId,
    assignedStaffIds: p.assignedStaffIds,
    note: p.note,
    authorisedById: p.authorisedById,
    authorisedByName: p.authorisedBy.name,
    authorisedAt: p.authorisedAt.toISOString(),
  })) satisfies (SavedPlan & { clientId: string })[];
}

// The preview for the viewer's companies: a Manager's own (primary or joint), or the whole firm for Partners and the Master Admin.
// It reads only. Nothing is recorded, opened or assigned.
export async function rolloverPreview(viewer: Actor, now = new Date()) {
  const today = todayInMyt(now);
  const where = viewer.role === "PARTNER" || viewer.role === "MASTER_ADMIN" ? {} : managedBy(viewer.id);
  const rows = await readCompanies(where);
  const [companies, staff, plans] = await Promise.all([toPlanCompanies(rows, today), staffMap(), plansFor(rows.map((r) => r.id))]);
  return { today, staff, rows: previewRows(companies, plans, staff, today), canPlan: new Map(rows.map((r) => [r.id, canPlanFor(viewer, r)])) };
}

// Saves a plan for the company's next period. A new version each time; the older ones stay as history.
export async function savePlan(actor: Actor, clientId: string, input: { periodEnd?: unknown; seniorId?: unknown; assignedStaffIds?: unknown; note?: unknown }, now = new Date()): Promise<Result> {
  const today = todayInMyt(now);
  const client = await db.client.findUnique({ where: { id: clientId }, select: companySelect });
  if (!client) return { ok: false, error: "Company not found." };
  if (!canPlanFor(actor, client)) return { ok: false, error: "Only the company's Manager can save its plan." };
  const [company] = await toPlanCompanies([client], today);
  const target = targetPeriodEnd(company, today);
  const periodEnd = typeof input.periodEnd === "string" ? input.periodEnd : "";
  if (!target) return { ok: false, error: "Every coming period already has its team. Change it on the job instead." };
  if (periodEnd !== target) return { ok: false, error: `Plans are for the next period to be recorded (year end ${target.split("-").reverse().join("/")}). Refresh and try again.` };
  const seniorId = typeof input.seniorId === "string" && input.seniorId ? input.seniorId : null;
  const list = Array.isArray(input.assignedStaffIds) ? input.assignedStaffIds.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 50) : [];
  const assignedStaffIds = [...new Set(list)].filter((id) => id !== seniorId).slice(0, 50);
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 500) || null : null;
  const problem = planProblem({ seniorId, assignedStaffIds }, await staffMap(), PIC_ROLES, ASSISTANT_ROLES);
  if (problem) return { ok: false, error: problem };

  return db.$transaction(async (tx) => {
    const plan = await tx.jobPlan.create({ data: { clientId, periodEnd: new Date(`${target}T00:00:00Z`), seniorId, assignedStaffIds, note, authorisedById: actor.id } });
    await recordAudit(tx, { action: "JOB_PLAN_SAVED", actorId: actor.id, entityType: "Client", entityId: clientId, changes: { planId: plan.id, periodEnd: target, seniorId, assignedStaffIds, ...(note ? { note } : {}) } });
    return { ok: true, message: "Plan saved. It changes nothing today: it is used when that period's team is recorded." };
  });
}

// Withdraws the current plan; the period then carries the standing team forward. The plan stays in the history.
export async function withdrawPlan(actor: Actor, planId: string): Promise<Result> {
  return db.$transaction(async (tx) => {
    const plan = await tx.jobPlan.findUnique({ where: { id: planId }, include: { client: { select: { managerId: true, jointManagers: JOINT_NOW } } } });
    if (!plan || plan.withdrawnAt) return { ok: false, error: "Plan not found." };
    if (!canPlanFor(actor, plan.client)) return { ok: false, error: "Only the company's Manager can withdraw its plan." };
    await tx.jobPlan.update({ where: { id: planId }, data: { withdrawnAt: new Date(), withdrawnById: actor.id } });
    await recordAudit(tx, { action: "JOB_PLAN_WITHDRAWN", actorId: actor.id, entityType: "Client", entityId: plan.clientId, changes: { planId, periodEnd: iso(plan.periodEnd) } });
    return { ok: true, message: "Plan withdrawn. The standing team will be carried forward." };
  });
}
