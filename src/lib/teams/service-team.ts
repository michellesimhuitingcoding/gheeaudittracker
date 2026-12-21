import type { Prisma } from "@/generated/prisma/client";
import type { Role, Service } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form-state";
import { PIC_ROLES, isManagerRole } from "@/lib/roles";
import { todayInMyt } from "@/lib/format";

// Optional separate Audit and Tax teams (PL-06). The shared team stays the default: a company with no record here works exactly
// as before. A record is never edited; a change is a new record. The newest record whose date has arrived counts, and a record
// with `separate = false` returns the service to the shared team. Only the Partner or Master Admin sets it. Nobody gains a
// signing right from it: signing authority, delegation and the three-Manager limit are decided where they were before.

type Q = Prisma.TransactionClient | typeof db;
type Actor = { id: string; role: Role };
type Result = Exclude<FormState, null>;
export type SeparableService = "AUDIT" | "TAX";
export const SEPARABLE: readonly SeparableService[] = ["AUDIT", "TAX"];
export const MAY_SET_SERVICE_TEAMS: readonly Role[] = ["PARTNER", "MASTER_ADMIN"];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const DAY = 86_400_000;
const todayDate = () => new Date(`${todayInMyt()}T00:00:00Z`);

export type InForce = { id: string; partnerId: string | null; managerId: string | null; jointManagerIds: string[]; seniorId: string | null; assignedStaffIds: string[]; effectiveFrom: Date; includesOpenJobs: boolean };

// The first day of a period: the recorded start, else the day after the year end a year before.
export function periodFirstDay(endsOn: Date, startsOn: Date | null | undefined): Date {
  if (startsOn) return startsOn;
  const d = new Date(endsOn.getTime());
  d.setUTCFullYear(d.getUTCFullYear() - 1);
  return new Date(d.getTime() + DAY);
}

type Row = { id: string; effectiveFrom: Date; recordedAt: Date; separate: boolean; includesOpenJobs: boolean; partnerId: string | null; managerId: string | null; jointManagerIds: string[]; seniorId: string | null; assignedStaffIds: string[] };

// Pure: from a service's records (any order), the separate team in force for a period starting on `onDay`, or null (shared team).
export function pickInForce(rows: readonly Row[], onDay: Date, openJobToday: Date | null = null): InForce | null {
  const sorted = [...rows].sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime() || b.recordedAt.getTime() - a.recordedAt.getTime());
  // A record counts for a period that starts on or after its date. A record that also covers open jobs counts for any period once its date has arrived.
  const hit = sorted.find((row) => row.effectiveFrom <= onDay || (row.includesOpenJobs && openJobToday !== null && row.effectiveFrom <= openJobToday));
  if (!hit || !hit.separate) return null;
  return { id: hit.id, partnerId: hit.partnerId, managerId: hit.managerId, jointManagerIds: hit.jointManagerIds, seniorId: hit.seniorId, assignedStaffIds: hit.assignedStaffIds, effectiveFrom: hit.effectiveFrom, includesOpenJobs: hit.includesOpenJobs };
}

// The separate team in force for a service on a day, or null when the shared team applies.
export async function serviceTeamInForce(q: Q, clientId: string, service: SeparableService, onDay: Date, openJobToday: Date | null = null): Promise<InForce | null> {
  return pickInForce(await q.serviceTeam.findMany({ where: { clientId, service } }), onDay, openJobToday);
}

// Prisma filter: companies where this person is on any separate service team (so they can see the company they work on).
export function onServiceTeamWhere(staffId: string): Prisma.ClientWhereInput {
  return { serviceTeams: { some: { separate: true, OR: [{ partnerId: staffId }, { managerId: staffId }, { seniorId: staffId }, { jointManagerIds: { has: staffId } }, { assignedStaffIds: { has: staffId } }] } } };
}

type Overlayable = { id?: string; managerId?: string | null; seniorId?: string | null; partnerId?: string | null; jointManagers?: unknown[]; assignedStaff: unknown[] };
export function overlayTeam(client: Overlayable, team: InForce): void {
  if ("managerId" in client) client.managerId = team.managerId;
  if ("seniorId" in client) client.seniorId = team.seniorId;
  if ("partnerId" in client && team.partnerId) client.partnerId = team.partnerId;
  if ("jointManagers" in client) client.jointManagers = team.jointManagerIds.map((staffId) => ({ staffId, staff: { name: "" } }));
  client.assignedStaff = team.assignedStaffIds.map((staffId) => ({ staffId, retainedForPeriodId: null }));
}

// Called by scopeJob: narrows a loaded job's company team to the service team in force for that job's period, if there is one.
export async function applyServiceTeamToJob(tx: Prisma.TransactionClient, job: { periodId: string | null; client: Overlayable }, service: SeparableService): Promise<boolean> {
  const clientId = job.client.id ?? (job as { clientId?: string }).clientId;
  if (!clientId || !job.periodId) return false;
  if (!(await tx.serviceTeam.count({ where: { clientId, service } }))) return false;
  const period = await tx.financialPeriod.findUnique({ where: { id: job.periodId }, select: { endsOn: true, startsOn: true } });
  if (!period) return false;
  const team = await serviceTeamInForce(tx, clientId, service, periodFirstDay(period.endsOn, period.startsOn), todayDate());
  if (team) overlayTeam(job.client, team);
  return !!team;
}

// For a job page: show and check the team that applies to this job (the separate Audit or Tax team when there is one), names included.
export async function applyServiceTeamToPage(job: { periodId: string | null; client: Overlayable }, service: SeparableService): Promise<void> {
  const c = job.client as unknown as { managerId?: string | null; seniorId?: string | null; manager?: { name: string } | null; senior?: { name: string } | null; jointManagers: { staffId: string; staff: { name: string } }[]; assignedStaff: { staffId: string; staff?: { name: string } }[] };
  if (!(await applyServiceTeamToJob(db, job, service))) return;
  const ids = [c.managerId, c.seniorId, ...c.jointManagers.map((j) => j.staffId), ...c.assignedStaff.map((a) => a.staffId)].filter((x): x is string => !!x);
  const names = new Map((await db.staff.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((r) => [r.id, r.name]));
  c.manager = c.managerId ? { name: names.get(c.managerId) ?? "" } : null;
  c.senior = c.seniorId ? { name: names.get(c.seniorId) ?? "" } : null;
  for (const j of c.jointManagers) j.staff = { name: names.get(j.staffId) ?? "" };
  for (const a of c.assignedStaff) a.staff = { name: names.get(a.staffId) ?? "" };
}

export type TeamInput = { clientId: string; service: SeparableService; effectiveFrom: string; reason: string; partnerId: string; managerId: string; jointManagerIds: string[]; seniorId: string; assignedStaffIds: string[]; includesOpenJobs: boolean };

export async function setServiceTeam(actor: Actor, input: TeamInput): Promise<Result> {
  if (!MAY_SET_SERVICE_TEAMS.includes(actor.role)) return { ok: false, error: "Only a Partner or the Master Admin can set a separate Audit or Tax team." };
  if (!SEPARABLE.includes(input.service)) return { ok: false, error: "Choose Audit or Tax." };
  const reason = input.reason.trim();
  if (reason.length < 3) return { ok: false, error: "A reason is needed." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveFrom) || Number.isNaN(Date.parse(input.effectiveFrom))) return { ok: false, error: "Enter the date the team starts." };
  const joint = [...new Set(input.jointManagerIds.filter(Boolean))];
  if (!input.managerId) return { ok: false, error: "Choose the Manager for this service." };
  if (joint.length > 2) return { ok: false, error: "A company can have one primary Manager and at most two joint Managers." };
  if (joint.includes(input.managerId)) return { ok: false, error: "A joint Manager must be a different person from the primary Manager." };
  const assisting = [...new Set(input.assignedStaffIds.filter(Boolean))];
  const people = [input.partnerId, input.managerId, ...joint, input.seniorId, ...assisting].filter(Boolean);
  return db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({ where: { id: input.clientId }, select: { id: true, name: true } });
    if (!client) return { ok: false, error: "Company not found." };
    const staff = await tx.staff.findMany({ where: { id: { in: people } }, select: { id: true, role: true, active: true, name: true } });
    const byId = new Map(staff.map((row) => [row.id, row]));
    for (const id of people) if (!byId.get(id)?.active) return { ok: false, error: "Everyone on the team must be an active staff member." };
    if (input.partnerId && byId.get(input.partnerId)!.role !== "PARTNER") return { ok: false, error: "The Partner must be a Partner." };
    for (const id of [input.managerId, ...joint]) if (!isManagerRole(byId.get(id)!.role)) return { ok: false, error: `${byId.get(id)!.name} is not a Manager.` };
    if (input.seniorId && !PIC_ROLES.includes(byId.get(input.seniorId)!.role)) return { ok: false, error: "The person in charge must be a Senior or Junior." };
    for (const id of assisting) if (!PIC_ROLES.includes(byId.get(id)!.role) && byId.get(id)!.role !== "AUDIT_ADMINISTRATIVE") return { ok: false, error: `${byId.get(id)!.name} cannot be assisting staff.` };
    const row = await tx.serviceTeam.create({ data: { clientId: input.clientId, service: input.service, effectiveFrom: new Date(`${input.effectiveFrom}T00:00:00Z`), separate: true, includesOpenJobs: input.includesOpenJobs, partnerId: input.partnerId || null, managerId: input.managerId, jointManagerIds: joint, seniorId: input.seniorId || null, assignedStaffIds: assisting, reason, recordedById: actor.id } });
    await recordAudit(tx, { action: "SERVICE_TEAM_SET", actorId: actor.id, entityType: "Client", entityId: input.clientId, changes: { service: input.service, effectiveFrom: input.effectiveFrom, includesOpenJobs: input.includesOpenJobs, recordId: row.id }, detail: reason });
    return { ok: true, message: `${input.service === "AUDIT" ? "Audit" : "Tax"} team saved for ${client.name} from ${input.effectiveFrom.split("-").reverse().join("/")}.` };
  });
}

export async function returnToSharedTeam(actor: Actor, clientId: string, service: SeparableService, effectiveFrom: string, reasonRaw: string): Promise<Result> {
  if (!MAY_SET_SERVICE_TEAMS.includes(actor.role)) return { ok: false, error: "Only a Partner or the Master Admin can change a separate team." };
  if (!SEPARABLE.includes(service)) return { ok: false, error: "Choose Audit or Tax." };
  const reason = reasonRaw.trim();
  if (reason.length < 3) return { ok: false, error: "A reason is needed." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) return { ok: false, error: "Enter the date." };
  return db.$transaction(async (tx) => {
    const current = await serviceTeamInForce(tx, clientId, service, new Date(`${effectiveFrom}T00:00:00Z`));
    if (!current) return { ok: false, error: "That service already uses the shared team." };
    await tx.serviceTeam.create({ data: { clientId, service, effectiveFrom: new Date(`${effectiveFrom}T00:00:00Z`), separate: false, includesOpenJobs: true, reason, recordedById: actor.id } });
    await recordAudit(tx, { action: "SERVICE_TEAM_CLEARED", actorId: actor.id, entityType: "Client", entityId: clientId, changes: { service, effectiveFrom }, detail: reason });
    return { ok: true, message: "Back to the shared team." };
  });
}

// For the screens: what is in force today and the history, per service.
export async function serviceTeamsOverview(clientId: string) {
  const today = todayDate();
  const rows = await db.serviceTeam.findMany({ where: { clientId }, orderBy: [{ recordedAt: "desc" }] });
  const ids = [...new Set(rows.flatMap((r) => [r.partnerId, r.managerId, r.seniorId, r.recordedById, ...r.jointManagerIds, ...r.assignedStaffIds]).filter((x): x is string => Boolean(x)))];
  const names = new Map((await db.staff.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
  const nm = (id: string | null) => (id ? names.get(id) ?? "Former staff" : null);
  const per = Object.fromEntries(await Promise.all(SEPARABLE.map(async (service) => {
    const now = await serviceTeamInForce(db, clientId, service, today, today);
    return [service, now ? { since: iso(now.effectiveFrom), partner: nm(now.partnerId), manager: nm(now.managerId), joint: now.jointManagerIds.map(nm), pic: nm(now.seniorId), assisting: now.assignedStaffIds.map(nm) } : null];
  }))) as Record<SeparableService, { since: string; partner: string | null; manager: string | null; joint: (string | null)[]; pic: string | null; assisting: (string | null)[] } | null>;
  const history = rows.map((r) => ({ id: r.id, service: r.service as Service, from: iso(r.effectiveFrom), separate: r.separate, reason: r.reason, by: nm(r.recordedById) ?? "", at: iso(r.recordedAt) }));
  return { per, history };
}

export type NamedTeam = { partner: string | null; manager: string | null; joint: string[]; pic: string | null; assisting: string[] };
// For the Monitor: the separate teams in force today for a list of companies (companies on the shared team are absent).
export async function separateTeamsToday(clientIds: string[]): Promise<Map<string, Partial<Record<SeparableService, NamedTeam>>>> {
  const out = new Map<string, Partial<Record<SeparableService, NamedTeam>>>();
  if (clientIds.length === 0) return out;
  const withRows = await db.serviceTeam.findMany({ where: { clientId: { in: clientIds } }, select: { clientId: true }, distinct: ["clientId"] });
  const today = todayDate();
  const forced = await Promise.all(withRows.flatMap((r) => SEPARABLE.map(async (service) => ({ clientId: r.clientId, service, team: await serviceTeamInForce(db, r.clientId, service, today, today) }))));
  const hits = forced.filter((f) => f.team);
  const ids = [...new Set(hits.flatMap((h) => [h.team!.partnerId, h.team!.managerId, h.team!.seniorId, ...h.team!.jointManagerIds, ...h.team!.assignedStaffIds]).filter((x): x is string => Boolean(x)))];
  const names = new Map((await db.staff.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
  const nm = (id: string | null) => (id ? names.get(id) ?? null : null);
  for (const h of hits) {
    const t = h.team!;
    const entry = out.get(h.clientId) ?? {};
    entry[h.service] = { partner: nm(t.partnerId), manager: nm(t.managerId), joint: t.jointManagerIds.map(nm).filter((x): x is string => Boolean(x)), pic: nm(t.seniorId), assisting: t.assignedStaffIds.map(nm).filter((x): x is string => Boolean(x)) };
    out.set(h.clientId, entry);
  }
  return out;
}

// For capacity: every record of the given companies, grouped, so each job can be resolved without a query.
export async function serviceTeamRows(clientIds: string[]) {
  const rows = clientIds.length ? await db.serviceTeam.findMany({ where: { clientId: { in: clientIds } } }) : [];
  const map = new Map<string, Row[]>();
  for (const row of rows) { const k = `${row.clientId}|${row.service}`; map.set(k, [...(map.get(k) ?? []), row]); }
  return { map, today: todayDate() };
}
