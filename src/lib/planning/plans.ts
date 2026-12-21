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
import { isAuditable, type PlanAdopter } from "@/lib/jobs/service";
import { unfinishedPeriodWhere } from "@/lib/periods/team";
import { periodEndFor, mainFormFor } from "@/lib/tax/forms";
import { plannedLoad, planProblem, plansOf, pendingPeriods, previewRows, replacementFor, unsuitable, withdrawalEffect, type PlanCompany, type PlanStaff, type PlannedLoad, type PreviewRow, type SavedPlan, type Service } from "@/lib/planning/rollover";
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
  // The real job records: which services are opened, and for which financial period.
  auditJobs: { select: { year: true, period: { select: { endsOn: true } } } },
  taxJobs: { select: { form: true, periodEnd: true, period: { select: { endsOn: true } } } },
} as const;

type CompanyRow = Prisma.ClientGetPayload<{ select: typeof companySelect }>;

async function toPlanCompanies(q: Q, rows: CompanyRow[], today: string): Promise<PlanCompany[]> {
  const year = Number(today.slice(0, 4));
  const unfinished = rows.length ? await q.financialPeriod.findMany({ where: { clientId: { in: rows.map((row) => row.id) }, ...unfinishedPeriodWhere }, select: { clientId: true, endsOn: true } }) : [];
  return rows.map((row) => {
    const recorded = row.financialPeriods.map((p) => iso(p.endsOn)).sort();
    const required: Service[] = isAuditable(row) ? ["AUDIT"] : row.services.includes("TAX") ? ["TAX"] : [];
    // A job is matched on its financial period (its year end). An audit not yet linked to a period falls back to its year.
    const opened: Record<string, Service[]> = {};
    const mark = (end: string, service: Service) => {
      opened[end] = [...new Set([...(opened[end] ?? []), service])];
    };
    for (const job of row.auditJobs) mark(job.period ? iso(job.period.endsOn) : periodEndFor("FORM_C", job.year, row), "AUDIT");
    const main = mainFormFor(row.entityType);
    for (const job of row.taxJobs) if (job.form === main) mark(job.period ? iso(job.period.endsOn) : iso(job.periodEnd), "TAX");
    return {
      id: row.id,
      name: row.name,
      managerIds: [...new Set([...(row.managerId ? [row.managerId] : []), ...row.jointManagers.map((j) => j.staffId)])],
      partnerId: row.partnerId,
      standing: { seniorId: row.seniorId, assignedStaffIds: row.assignedStaff.map((a) => a.staffId).filter((id) => id !== row.seniorId) },
      fyeDay: row.fyeDay,
      fyeMonth: row.fyeMonth,
      incorporationDate: row.incorporationDate ? iso(row.incorporationDate) : null,
      applicable: required.length > 0,
      required,
      opened,
      knownEnds: recorded,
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
  status: p.status === "DRAFT" ? "DRAFT" : "READY",
});

export async function plansFor(q: Q, clientIds: string[]) {
  const rows = clientIds.length ? await q.jobPlan.findMany({ where: { clientId: { in: clientIds }, withdrawnAt: null, status: { not: "ACTIVATED" } }, include: { authorisedBy: { select: { name: true } } } }) : [];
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
  const ineligible = await db.jobPlan.findMany({
    where: { withdrawnAt: null, status: { not: "ACTIVATED" }, client: { AND: [scope, { NOT: eligibleWhere }] } },
    include: { authorisedBy: { select: { name: true } }, client: { select: { name: true, status: true } } },
    orderBy: [{ periodEnd: "asc" }],
  });
  // A plan whose period is no longer pending (its job was opened by hand, or the service was removed) is never dropped silently.
  const listed = new Set(loaded.preview.map((row) => `${row.company.id}|${row.periodEnd}`));
  const names = new Map(loaded.rows.map((r) => [r.id, r.name]));
  const orphan = loaded.plans.filter((plan) => !listed.has(`${plan.clientId}|${plan.periodEnd}`));
  return {
    today: loaded.today,
    horizon: loaded.horizon,
    staff: loaded.staff,
    rows: loaded.preview,
    canPlan: new Map(loaded.rows.map((r) => [r.id, canPlanFor(viewer, r)])),
    unusable: [
      ...ineligible.map((p) => ({ id: p.id, clientId: p.clientId, clientName: p.client.name, periodEnd: iso(p.periodEnd), authorisedByName: p.authorisedBy.name, reason: "The company is no longer eligible (inactive, removed, or changing auditor)." })),
      ...orphan.map((p) => ({ id: p.id, clientId: p.clientId, clientName: names.get(p.clientId) ?? "Company", periodEnd: p.periodEnd, authorisedByName: p.authorisedByName, reason: "This period is already opened, or no longer expected, so the plan is not used. Withdraw it." })),
    ],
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
  if (pending.bucket === "HISTORICAL" || pending.bucket === "EXCEPTION") return "That period ended more than 12 months ago. It is for review only: nothing is planned or opened automatically for it.";
  return null;
}

// Saves a plan for one of the company's coming (or just ended, unopened) periods. A new version each time; older ones stay as history.
// `expectedPlanId` is the plan the Manager was looking at ("" when there was none). If someone saved or withdrew in between, it is refused.
export async function savePlan(
  actor: Actor,
  clientId: string,
  input: { periodEnd?: unknown; seniorId?: unknown; assignedStaffIds?: unknown; note?: unknown; expectedPlanId?: unknown; status?: unknown },
  now = new Date(),
): Promise<Result> {
  const today = todayInMyt(now);
  const periodEnd = typeof input.periodEnd === "string" ? input.periodEnd : "";
  const expected = typeof input.expectedPlanId === "string" ? input.expectedPlanId : "";
  const seniorId = typeof input.seniorId === "string" && input.seniorId ? input.seniorId : null;
  const list = Array.isArray(input.assignedStaffIds) ? input.assignedStaffIds.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 50) : [];
  const assignedStaffIds = [...new Set(list)].filter((id) => id !== seniorId).slice(0, 50);
  const status = input.status === "DRAFT" ? ("DRAFT" as const) : ("READY" as const);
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

    const plan = await tx.jobPlan.create({ data: { clientId, periodEnd: new Date(`${periodEnd}T00:00:00Z`), seniorId, assignedStaffIds, note, authorisedById: me.id, status } });
    await recordAudit(tx, { action: "JOB_PLAN_SAVED", actorId: me.id, entityType: "Client", entityId: clientId, changes: { planId: plan.id, periodEnd, status, supersedes: current?.id ?? null, seniorId, assignedStaffIds, ...(note ? { note } : {}) } });
    return { ok: true, message: status === "DRAFT" ? `Draft saved for the year end ${dmy(periodEnd)}. A draft is never used: mark it ready when you are sure. Nothing is opened for this period automatically until you do.` : `Plan saved and ready for the year end ${dmy(periodEnd)}. It changes nothing today: it is used when that period is opened.` };
  });
}

// Marks the CURRENT plan of a period ready, so rollover may use it. Refused if it is no longer the current plan.
export async function markPlanReady(actor: Actor, planId: string): Promise<Result> {
  const found = await db.jobPlan.findUnique({ where: { id: planId }, select: { clientId: true } });
  if (!found) return { ok: false, error: "Plan not found." };
  return db.$transaction(async (tx) => {
    await lockClient(tx, found.clientId);
    const me = await freshManager(tx, actor.id);
    if (!me) return { ok: false, error: "Only an active Manager can mark a plan ready." };
    const plan = await tx.jobPlan.findUnique({ where: { id: planId }, include: { client: { select: { managerId: true, jointManagers: JOINT_NOW } } } });
    if (!plan || plan.withdrawnAt || plan.status === "ACTIVATED") return { ok: false, error: "This plan was withdrawn or already used. Refresh the page." };
    if (!canPlanFor(me, plan.client)) return { ok: false, error: "Only the company's Manager can mark its plan ready." };
    if (plan.status === "READY") return { ok: true, message: "This plan is already ready." };
    const periodEnd = iso(plan.periodEnd);
    const live = (await plansFor(tx, [plan.clientId])).filter((p) => p.periodEnd === periodEnd);
    if (plansOf(live, periodEnd)[0]?.id !== planId) return { ok: false, error: "A newer plan has been saved for this year end since you opened it. Refresh to see it." };
    // The people are checked again now: a draft made weeks ago may name someone who has since left.
    const problem = planProblem({ seniorId: plan.seniorId, assignedStaffIds: plan.assignedStaffIds }, await staffMap(tx), PIC_ROLES, ASSISTANT_ROLES);
    if (problem) return { ok: false, error: problem };
    await tx.jobPlan.update({ where: { id: planId }, data: { status: "READY" } });
    await recordAudit(tx, { action: "JOB_PLAN_READY", actorId: me.id, entityType: "Client", entityId: plan.clientId, changes: { planId, periodEnd } });
    return { ok: true, message: `Plan marked ready for the year end ${dmy(periodEnd)}.` };
  });
}

// Withdraws the CURRENT plan of a period, and says what becomes effective. Refused if the plan is no longer the current one, or if what
// would take over is not what the Manager was shown (`expectedReplacement`: the key the screen carried). The replacement team is checked
// again here and any problem is returned, so the Manager is never told a team is fine when it is not.
export async function withdrawPlan(actor: Actor, planId: string, expectedReplacement?: unknown): Promise<Result> {
  const found = await db.jobPlan.findUnique({ where: { id: planId }, select: { clientId: true } });
  if (!found) return { ok: false, error: "Plan not found." };
  return db.$transaction(async (tx) => {
    await lockClient(tx, found.clientId);
    const me = await freshManager(tx, actor.id);
    if (!me) return { ok: false, error: "Only an active Manager can withdraw a plan." };
    const plan = await tx.jobPlan.findUnique({ where: { id: planId }, include: { client: { select: { managerId: true, jointManagers: JOINT_NOW } } } });
    if (!plan || plan.withdrawnAt || plan.status === "ACTIVATED") return { ok: false, error: "This plan was already withdrawn or used. Refresh to see what is effective now." };
    if (!canPlanFor(me, plan.client)) return { ok: false, error: "Only the company's Manager can withdraw its plan." };
    const periodEnd = iso(plan.periodEnd);
    const live = (await plansFor(tx, [plan.clientId])).filter((p) => p.periodEnd === periodEnd);
    const [newest, earlier = null] = plansOf(live, periodEnd);
    if (newest?.id !== planId) return { ok: false, error: "A newer plan has been saved for this year end since you opened it. Refresh to see it." };
    const client = await tx.client.findUnique({ where: { id: plan.clientId }, select: companySelect });
    const [company] = client ? await toPlanCompanies(tx, [client], todayInMyt()) : [];
    const replacement = replacementFor({ plan: newest, fallback: earlier, company: company ?? { standing: { seniorId: null, assignedStaffIds: [] } } }, await staffMap(tx));
    if (typeof expectedReplacement === "string" && expectedReplacement !== replacement.key) {
      return { ok: false, error: `What would take over has changed since you opened this page (now ${replacement.label}). Refresh to see it before withdrawing.` };
    }
    await tx.jobPlan.update({ where: { id: planId }, data: { withdrawnAt: new Date(), withdrawnById: me.id } });
    await recordAudit(tx, { action: "JOB_PLAN_WITHDRAWN", actorId: me.id, entityType: "Client", entityId: plan.clientId, changes: { planId, periodEnd, nowEffective: earlier?.id ?? "standing team", replacementProblems: replacement.problems } });
    const named = [replacement.picName ? `person in charge ${replacement.picName}` : "no person in charge", ...(replacement.assistantNames.length ? [`assisted by ${replacement.assistantNames.join(", ")}`] : [])].join(", ");
    const warn = replacement.problems.length ? ` Check it: ${replacement.problems.join(" ")} The period will need a decision.` : "";
    return {
      ok: true,
      message: `Plan withdrawn. ${replacement.kind === "PLAN" ? `The earlier ${replacement.draft ? "draft " : ""}plan saved by ${earlier!.authorisedByName} on ${dmy(earlier!.authorisedAt.slice(0, 10))}` : "The company's standing team"} is now effective for the year end ${dmy(periodEnd)}: ${named}.${warn}`,
    };
  });
}

export { withdrawalEffect };

export type Assessment = {
  ok: boolean;
  problems: string[];
  // The service-specific job already exists for this period: nothing to do, and not a fault.
  alreadyOpen: boolean;
  missing: Service[];
  plan: SavedPlan | null;
  team: { seniorId: string | null; assignedStaffIds: string[] };
  // The Manager the opening is done on behalf of: the plan's author, or the company's active Manager for a carried-forward team.
  openAs: { id: string; role: Role } | null;
  bucket: PreviewRow["bucket"] | null;
};

// Every check that must still hold before a plan (or a carried-forward team) is activated. It re-reads everything from the database,
// never from a saved plan or an earlier screen. The rollover run calls it INSIDE its own transaction, after locking the company, so
// what it decides on is what is committed; the same function backs the public revalidateForActivation.
export async function assessActivation(q: Q, clientId: string, periodEnd: string, now: Date): Promise<Assessment> {
  const today = todayInMyt(now);
  const settings = await getSettings();
  const problems: string[] = [];
  const empty = { alreadyOpen: false, missing: [] as Service[], plan: null, team: { seniorId: null, assignedStaffIds: [] }, openAs: null, bucket: null };
  const client = await q.client.findFirst({ where: { AND: [{ id: clientId }, eligibleWhere] }, select: companySelect });
  if (!client) return { ok: false, problems: ["The company is no longer eligible (inactive, removed, or changing auditor)."], ...empty };
  const [company] = await toPlanCompanies(q, [client], today);
  if (!company.applicable) problems.push("The company has no Audit or Tax service that applies.");
  const plans = (await plansFor(q, [clientId])).filter((p) => p.periodEnd === periodEnd);
  const pending = pendingPeriods(company, plans.map((p) => p.periodEnd), today, settings.planningHorizonMonths).find((p) => p.periodEnd === periodEnd);
  const missing = company.applicable ? company.required.filter((service) => !(company.opened[periodEnd] ?? []).includes(service)) : [];
  const alreadyOpen = company.applicable && missing.length === 0;
  if (alreadyOpen) problems.push("This period is already opened.");
  else if (!pending) problems.push("This is not an expected year end for the company in the planning horizon.");
  else if (pending.planOnly) problems.push("This year end is no longer one of the company's expected year ends.");
  else if (pending.bucket === "HISTORICAL" || pending.bucket === "EXCEPTION") problems.push("This period ended more than 12 months ago and is for review only.");
  if (!alreadyOpen && company.recordedEnds.includes(periodEnd)) problems.push("A team is already recorded for this period. It is never overwritten.");
  const staff = await staffMap(q);
  const plan = plansOf(plans, periodEnd)[0] ?? null;
  if (plan?.status === "DRAFT") problems.push("The newest plan is still a draft. The Manager must mark it ready or withdraw it.");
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
  if (plan && !activeManagers.includes(plan.authorisedById)) problems.push("The Manager who saved this plan is no longer the company's active Manager. The current Manager must save it again.");
  const openerId = plan ? plan.authorisedById : company.managerIds.find((id) => activeManagers.includes(id));
  const opener = openerId && activeManagers.includes(openerId) ? staff.get(openerId) : undefined;
  return { ok: problems.length === 0, problems, alreadyOpen, missing, plan, team: { seniorId: team.seniorId, assignedStaffIds: team.assignedStaffIds }, openAs: opener ? { id: opener.id, role: opener.role } : null, bucket: pending?.bucket ?? null };
}

export async function revalidateForActivation(clientId: string, periodEnd: string, now = new Date()): Promise<{ ok: boolean; problems: string[] }> {
  const { ok, problems } = await assessActivation(db, clientId, periodEnd, now);
  return { ok, problems };
}

export { lockClient };

// The periods automatic rollover would consider: expected, unopened, current or future. Reads only.
export async function rolloverCandidates(now = new Date()): Promise<{ clientId: string; periodEnd: string; missing: Service[] }[]> {
  const { preview } = await loadPreview({}, now);
  return preview.filter((row) => row.bucket === "FUTURE" || row.bucket === "CURRENT").map((row) => ({ clientId: row.company.id, periodEnd: row.periodEnd, missing: row.missing }));
}


// Manual opening meets a READY plan (RO-01/PL-02). When a Manager opens the main job of a period that has a current READY plan:
//  - if they chose no team, the plan's team is used (after the same eligibility check rollover makes, so a plan naming someone who has
//    since left is not used and the standing team applies);
//  - if they chose a team, theirs is used;
//  - either way the plan is then marked ACTIVATED in the same transaction, so rollover does not treat it as still waiting and it is
//    not left behind as a ready plan for a job that already exists. A DRAFT plan is never used and never marked.
export function readyPlanAdopter(actor: { id: string }, clientId: string, kind: "AUDIT" | "TAX", form?: string): PlanAdopter {
  let used: { id: string; periodEnd: string; teamUsed: boolean } | null = null;
  return {
    async prepare(tx, input) {
      used = null;
      await lockClient(tx, clientId);
      const raw = (input ?? {}) as { year?: unknown; periodEnd?: unknown; team?: unknown };
      const client = await tx.client.findUnique({ where: { id: clientId }, select: { entityType: true, services: true } });
      if (!client) return input;
      // Only the job that carries the period: the audit of an auditable company, else the company's main return.
      if (kind === "AUDIT" ? !isAuditable(client) : isAuditable(client) || form !== mainFormFor(client.entityType)) return input;
      const saved = await plansFor(tx, [clientId]);
      const year = Number(raw.year);
      const ends = typeof raw.periodEnd === "string" && raw.periodEnd ? [raw.periodEnd] : [...new Set(saved.map((p) => p.periodEnd))].filter((pe) => Number(pe.slice(0, 4)) === year);
      if (ends.length !== 1) return input;
      const plan = plansOf(saved, ends[0])[0];
      if (!plan || plan.status !== "READY") return input;
      const hasTeam = typeof raw.team === "object" && raw.team !== null && typeof (raw.team as { seniorId?: unknown }).seniorId === "string";
      if (hasTeam) { used = { id: plan.id, periodEnd: plan.periodEnd, teamUsed: false }; return input; }
      if (planProblem({ seniorId: plan.seniorId, assignedStaffIds: plan.assignedStaffIds }, await staffMap(tx), PIC_ROLES, ASSISTANT_ROLES)) { used = { id: plan.id, periodEnd: plan.periodEnd, teamUsed: false }; return input; }
      used = { id: plan.id, periodEnd: plan.periodEnd, teamUsed: true };
      return { ...raw, team: { seniorId: plan.seniorId ?? "", assignedStaffIds: plan.assignedStaffIds } };
    },
    async done(tx, result) {
      if (!result.ok || !used) return;
      const marked = await tx.jobPlan.updateMany({ where: { id: used.id, status: "READY", withdrawnAt: null }, data: { status: "ACTIVATED", activatedAt: new Date() } });
      if (marked.count === 1) await recordAudit(tx, { action: "JOB_PLAN_ACTIVATED", actorId: actor.id, entityType: "Client", entityId: clientId, changes: { planId: used.id, periodEnd: used.periodEnd, manual: true, planTeamUsed: used.teamUsed } });
    },
  };
}
