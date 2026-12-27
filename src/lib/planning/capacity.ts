import type { Role } from "@/generated/prisma/enums";

// Staff Capacity: what each person carries now, read-only. It never holds salaries, rates, commission or payment status.
//
// Responsibility for a job comes from the team recorded for that job's financial period (PeriodTeam), so a later change
// of the standing team does not move older work on screen. A job with no period record (calendar-year tax forms, CP204B,
// or a period opened before team records existed) uses the company's standing team. Audit and tax jobs are both counted.

export type ClientMix = {
  companies: number;
  // Dormant and investment holding are separate classifications: a company can be both, either or neither.
  dormant: number;
  investmentHolding: number;
  // Active = not dormant.
  active: number;
};

type MixClient = { dormant: boolean; investmentHolding: boolean | null };

export function mixOf(clients: readonly MixClient[]): ClientMix {
  return {
    companies: clients.length,
    dormant: clients.filter((c) => c.dormant).length,
    investmentHolding: clients.filter((c) => c.investmentHolding === true).length,
    active: clients.filter((c) => !c.dormant).length,
  };
}

export type Team = { managerIds: string[]; seniorId: string | null; assistantIds: string[] };

export type CapClient = MixClient & {
  id: string;
  name: string;
  partnerId: string | null;
  standing: Team;
  // Year ends of the company's recorded financial periods, ISO dates.
  periodEnds: string[];
  // The year end the company's current FYE gives for the latest date on or before today, ISO.
  computedLastYearEnd: string;
};

export type CapJob = {
  kind: "audit" | "tax";
  id: string;
  clientId: string;
  label: string;
  // The period end the job is for, ISO. Null when unknown.
  periodEnd: string | null;
  // An LHDN tax audit or investigation: counted on its own, not under open tax.
  taxAudit?: boolean;
  // Only jobs tied to a financial period can be backlog: calendar-year forms are judged by due date alone.
  periodLinked: boolean;
  // The date the work is due (tax due date; audited accounts lodgement for audit, after any SSM extension). ISO or null.
  due: string | null;
  // Team recorded for the job's period, if any.
  periodTeam: Team | null;
};

export type CapUnopened = { clientId: string; label: string; due: string | null; overdue: boolean };

export type CapStaff = {
  id: string;
  name: string;
  role: Role;
  active: boolean;
  lastDay: string | null;
  awayFrom: string | null;
  awayTo: string | null;
  awayReason: string | null;
};

export type AttentionKind = "NO_PIC" | "INACTIVE_ON_JOB" | "NO_MANAGER" | "HANDOVER_OPEN_JOB" | "HANDOVER_UNOPENED" | "HANDOVER_STANDING";

export type Attention = {
  kind: AttentionKind;
  clientId: string;
  clientName: string;
  label: string;
  // Who it concerns, when it is about a person.
  staffName?: string;
  lastDay?: string;
  due?: string | null;
  // The company's Manager(s) and Partner: who must see it.
  responsibleIds: string[];
};

export type CapacityRow = {
  id: string;
  name: string;
  role: Role;
  asPic: ClientMix;
  asAssistant: ClientMix;
  asManager: ClientMix;
  auditJobs: number;
  taxJobs: number;
  taxAudits: number;
  backlog: number;
  overdue: number;
  unopened: number;
  unopenedOverdue: number;
  lastDay: string | null;
  away: { from: string; to: string; reason: string | null } | null;
};

export type CapacityInput = {
  today: string;
  staff: CapStaff[];
  clients: CapClient[];
  jobs: CapJob[];
  unopened: CapUnopened[];
};

// The latest year end that has passed for the company. A computed FYE counts only when it is later than every recorded
// period end, so an extended or changed period that is already recorded is not overridden by the FYE on the company.
export function latestEndedYearEnd(client: Pick<CapClient, "periodEnds" | "computedLastYearEnd">, today: string): string | null {
  const ended = client.periodEnds.filter((d) => d < today).sort();
  const known = [...client.periodEnds].sort().at(-1) ?? null;
  const fromPeriods = ended.at(-1) ?? null;
  const computed = client.computedLastYearEnd <= today && (!known || client.computedLastYearEnd > known) ? client.computedLastYearEnd : null;
  return [fromPeriods, computed].filter((d): d is string => !!d).sort().at(-1) ?? null;
}

// Backlog: unfinished work for a period older than the latest period that has already ended. Whether the newer job is
// open, finished, not yet opened or with another person does not matter.
export function isBacklog(job: Pick<CapJob, "periodEnd" | "periodLinked">, latestEnded: string | null): boolean {
  return job.periodLinked && !!job.periodEnd && !!latestEnded && job.periodEnd < latestEnded;
}

export const isOverdue = (job: Pick<CapJob, "due">, today: string) => !!job.due && job.due < today;

const teamOf = (job: CapJob, client: CapClient | undefined): Team => job.periodTeam ?? client?.standing ?? { managerIds: [], seniorId: null, assistantIds: [] };
const peopleOf = (team: Team) => [...new Set([...team.managerIds, ...(team.seniorId ? [team.seniorId] : []), ...team.assistantIds])];

export function buildCapacity(input: CapacityInput): { rows: CapacityRow[]; attention: Attention[] } {
  const { today } = input;
  const clientById = new Map(input.clients.map((c) => [c.id, c]));
  const staffById = new Map(input.staff.map((s) => [s.id, s]));
  const latest = new Map(input.clients.map((c) => [c.id, latestEndedYearEnd(c, today)]));
  const responsible = (c: CapClient | undefined) => (c ? [...new Set([...c.standing.managerIds, ...(c.partnerId ? [c.partnerId] : [])])] : []);
  const gone = (id: string) => {
    const s = staffById.get(id);
    return !s || !s.active;
  };

  const attention: Attention[] = [];
  const push = (a: Omit<Attention, "clientName" | "responsibleIds">) => {
    const c = clientById.get(a.clientId);
    attention.push({ ...a, clientName: c?.name ?? "", responsibleIds: responsible(c) });
  };

  for (const job of input.jobs) {
    const client = clientById.get(job.clientId);
    const team = teamOf(job, client);
    if (!team.seniorId || gone(team.seniorId)) push({ kind: "NO_PIC", clientId: job.clientId, label: job.label, due: job.due, ...(team.seniorId ? { staffName: staffById.get(team.seniorId)?.name } : {}) });
    for (const id of team.assistantIds.filter(gone)) push({ kind: "INACTIVE_ON_JOB", clientId: job.clientId, label: job.label, staffName: staffById.get(id)?.name });
    if (team.managerIds.filter((id) => !gone(id)).length === 0) push({ kind: "NO_MANAGER", clientId: job.clientId, label: job.label });
    // Serving notice: existing work may continue, but anything due after the last day needs a handover.
    for (const id of peopleOf(team)) {
      const s = staffById.get(id);
      if (s?.active && s.lastDay && (!job.due || job.due > s.lastDay)) push({ kind: "HANDOVER_OPEN_JOB", clientId: job.clientId, label: job.label, staffName: s.name, lastDay: s.lastDay, due: job.due });
    }
  }
  for (const u of input.unopened) {
    const client = clientById.get(u.clientId);
    if (!client) continue;
    for (const id of peopleOf(client.standing)) {
      const s = staffById.get(id);
      if (s?.active && s.lastDay && (!u.due || u.due > s.lastDay)) push({ kind: "HANDOVER_UNOPENED", clientId: u.clientId, label: u.label, staffName: s.name, lastDay: s.lastDay, due: u.due });
    }
  }
  // Future periods carry the standing team forward. A leaver or inactive person on it must be replaced by a person, never by the system.
  for (const client of input.clients) {
    for (const id of peopleOf(client.standing)) {
      const s = staffById.get(id);
      if (!s) continue;
      if (!s.active || s.lastDay) push({ kind: "HANDOVER_STANDING", clientId: client.id, label: "Standing team for future periods", staffName: s.name, ...(s.lastDay ? { lastDay: s.lastDay } : {}) });
    }
  }

  // One pass over companies, jobs and unopened items, indexed by person, so the page stays quick for a large firm.
  const add = <T,>(map: Map<string, T[]>, id: string, item: T) => {
    const list = map.get(id);
    if (list) list.push(item);
    else map.set(id, [item]);
  };
  const picOf = new Map<string, CapClient[]>();
  const assistOf = new Map<string, CapClient[]>();
  const manageOf = new Map<string, CapClient[]>();
  for (const c of input.clients) {
    if (c.standing.seniorId) add(picOf, c.standing.seniorId, c);
    for (const id of new Set(c.standing.assistantIds)) if (id !== c.standing.seniorId) add(assistOf, id, c);
    for (const id of new Set(c.standing.managerIds)) add(manageOf, id, c);
  }
  const jobsOf = new Map<string, CapJob[]>();
  for (const j of input.jobs) for (const id of peopleOf(teamOf(j, clientById.get(j.clientId)))) add(jobsOf, id, j);
  const unopenedOf = new Map<string, CapUnopened[]>();
  for (const u of input.unopened) {
    const c = clientById.get(u.clientId);
    if (c) for (const id of peopleOf(c.standing)) add(unopenedOf, id, u);
  }

  const rows: CapacityRow[] = input.staff
    .filter((s) => s.active)
    .map((s) => {
      const mine = jobsOf.get(s.id) ?? [];
      const unopened = unopenedOf.get(s.id) ?? [];
      const away = s.awayFrom && s.awayTo && s.awayTo >= today ? { from: s.awayFrom, to: s.awayTo, reason: s.awayReason } : null;
      return {
        id: s.id,
        name: s.name,
        role: s.role,
        asPic: mixOf(picOf.get(s.id) ?? []),
        asAssistant: mixOf(assistOf.get(s.id) ?? []),
        asManager: mixOf(manageOf.get(s.id) ?? []),
        auditJobs: mine.filter((j) => j.kind === "audit").length,
        taxJobs: mine.filter((j) => j.kind === "tax" && !j.taxAudit).length,
        taxAudits: mine.filter((j) => j.taxAudit).length,
        backlog: mine.filter((j) => isBacklog(j, latest.get(j.clientId) ?? null)).length,
        overdue: mine.filter((j) => isOverdue(j, today)).length,
        unopened: unopened.length,
        unopenedOverdue: unopened.filter((u) => u.overdue).length,
        lastDay: s.lastDay,
        away,
      };
    });
  return { rows, attention };
}

// Who may read the reason for someone's time away: the person, the Manager grades and Partners, and the Master Admin.
// Everyone else sees only the dates.
export function mayReadAwayReason(viewer: { id: string; role: Role }, personId: string, isLeader: (role: Role) => boolean): boolean {
  return viewer.id === personId || viewer.role === "MASTER_ADMIN" || isLeader(viewer.role);
}

// There is no separate tax audit form: it is an "Other tax service" named by hand.
export const isTaxAudit = (job: { form: string; title: string }) => job.form === "OTHER" && /tax\s*audit|investigation|audit\s*cukai|siasatan/i.test(job.title);

// Which attention items a viewer sees: the company's own Manager(s) and Partner; Partners and the Master Admin see the
// whole firm (firm-wide monitoring). Others see none.
export function attentionFor(viewer: { id: string; role: Role }, items: readonly Attention[], isManager: (role: Role) => boolean): Attention[] {
  if (viewer.role === "MASTER_ADMIN" || viewer.role === "PARTNER") return [...items];
  if (!isManager(viewer.role)) return [];
  return items.filter((a) => a.responsibleIds.includes(viewer.id));
}
