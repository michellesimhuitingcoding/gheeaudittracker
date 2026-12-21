import type { Role } from "@/generated/prisma/enums";

// Job Planning: saved plans and the rollover PREVIEW. Pure functions, no database.
//
// Rules (approved 21/12/2026):
//  - The next period takes the authorised saved plan for that period. With no plan, the eligible standing team is carried
//    forward. A Manager does not approve an unchanged portfolio every year.
//  - A period that already has a recorded team is never overwritten. Unfinished older jobs stay with their recorded team.
//  - Inactive or resigned staff, and staff serving notice, are never given work: they are dropped from the proposal and flagged.
//  - The system never picks a replacement. Missing or unsuitable assignments stay visible to the Manager and Partner.
//  - Confirmed Away dates are a warning only.
//  - Automatic rollover is OFF. This module only describes what would happen.

export type PlanTeam = { seniorId: string | null; assignedStaffIds: string[] };
export type SavedPlan = PlanTeam & { id: string; periodEnd: string; note: string | null; authorisedById: string; authorisedByName: string; authorisedAt: string };
export type PlanStaff = { id: string; name: string; role: Role; active: boolean; lastDay: string | null; awayFrom: string | null; awayTo: string | null };

export type PlanCompany = {
  id: string;
  name: string;
  managerIds: string[];
  partnerId: string | null;
  standing: PlanTeam;
  fyeDay: number;
  fyeMonth: number;
  // Every period end the company has or will have, sorted (recorded periods and the FYE).
  periodEnds: string[];
  // Period ends that already have a team record.
  recordedEnds: string[];
  // Older periods with unfinished work (their recorded teams stay).
  unfinishedEnds: string[];
};

export type FlagKind = "NO_PIC" | "PIC_UNSUITABLE" | "ASSISTANT_UNSUITABLE" | "NO_MANAGER" | "AWAY";
export type PlanFlag = { kind: FlagKind; text: string; blocking: boolean };

export type Source = "PLAN" | "CARRY_FORWARD" | "ALREADY_RECORDED";
export type PreviewRow = {
  company: PlanCompany;
  periodEnd: string | null;
  source: Source;
  plan: SavedPlan | null;
  now: PlanTeam;
  // What rollover would record for the period (unsuitable people already left out). Null when already recorded.
  proposed: PlanTeam | null;
  flags: PlanFlag[];
  needsDecision: boolean;
  olderUnfinished: string[];
};

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

// The period a plan is for: the earliest period, from the latest one already ended onwards, that has no team recorded yet.
// Example: FYE 31/12, today 21/12/2026, FY2025 recorded: FY2026 (31/12/2026), whose jobs open after it ends.
export function targetPeriodEnd(company: Pick<PlanCompany, "periodEnds" | "recordedEnds">, today: string): string | null {
  const ended = company.periodEnds.filter((end) => end < today);
  const from = ended.at(-1) ?? company.periodEnds[0];
  return company.periodEnds.find((end) => end >= (from ?? "") && !company.recordedEnds.includes(end)) ?? null;
}

// Why a person cannot be given the work, or null. Serving notice counts: future work is never planned for a leaver.
export function unsuitable(person: PlanStaff | undefined): string | null {
  if (!person) return "not found";
  if (!person.active) return "no longer active";
  if (person.lastDay) return `leaving on ${dmy(person.lastDay)}`;
  return null;
}

export function currentPlan(plans: readonly SavedPlan[], periodEnd: string | null): SavedPlan | null {
  if (!periodEnd) return null;
  return [...plans].filter((plan) => plan.periodEnd === periodEnd).sort((a, b) => b.authorisedAt.localeCompare(a.authorisedAt))[0] ?? null;
}

export function previewRow(company: PlanCompany, plans: readonly SavedPlan[], staff: ReadonlyMap<string, PlanStaff>, today: string): PreviewRow {
  const periodEnd = targetPeriodEnd(company, today);
  const olderUnfinished = company.unfinishedEnds.filter((end) => !periodEnd || end < periodEnd);
  if (!periodEnd) {
    return { company, periodEnd, source: "ALREADY_RECORDED", plan: null, now: company.standing, proposed: null, flags: [], needsDecision: false, olderUnfinished };
  }
  const plan = currentPlan(plans, periodEnd);
  const base = plan ?? company.standing;
  const flags: PlanFlag[] = [];
  const name = (id: string) => staff.get(id)?.name ?? "Someone";

  let seniorId = base.seniorId;
  if (seniorId) {
    const why = unsuitable(staff.get(seniorId));
    if (why) {
      flags.push({ kind: "PIC_UNSUITABLE", text: `Person in charge ${name(seniorId)} is ${why}. Choose who takes over.`, blocking: true });
      seniorId = null;
    }
  } else flags.push({ kind: "NO_PIC", text: "No person in charge.", blocking: true });

  const assignedStaffIds: string[] = [];
  for (const id of base.assignedStaffIds.filter((id) => id !== base.seniorId)) {
    const why = unsuitable(staff.get(id));
    if (why) flags.push({ kind: "ASSISTANT_UNSUITABLE", text: `${name(id)} is ${why} and is left out.`, blocking: true });
    else assignedStaffIds.push(id);
  }
  const managers = company.managerIds.filter((id) => !unsuitable(staff.get(id)));
  if (managers.length === 0) flags.push({ kind: "NO_MANAGER", text: "No active Manager.", blocking: true });

  for (const id of [seniorId, ...assignedStaffIds].filter((id): id is string => !!id)) {
    const person = staff.get(id);
    if (person?.awayFrom && person.awayTo && person.awayTo >= today) flags.push({ kind: "AWAY", text: `${person.name} away ${dmy(person.awayFrom)} to ${dmy(person.awayTo)} (warning only).`, blocking: false });
  }
  return {
    company,
    periodEnd,
    source: plan ? "PLAN" : "CARRY_FORWARD",
    plan,
    now: company.standing,
    proposed: { seniorId, assignedStaffIds },
    flags,
    needsDecision: flags.some((flag) => flag.blocking),
    olderUnfinished,
  };
}

// Rows needing a decision first, then by period end, then A to Z.
export function previewRows(companies: readonly PlanCompany[], plans: readonly (SavedPlan & { clientId: string })[], staff: ReadonlyMap<string, PlanStaff>, today: string): PreviewRow[] {
  const byClient = new Map<string, SavedPlan[]>();
  for (const plan of plans) byClient.set(plan.clientId, [...(byClient.get(plan.clientId) ?? []), plan]);
  return companies
    .map((company) => previewRow(company, byClient.get(company.id) ?? [], staff, today))
    .sort((a, b) => Number(b.needsDecision) - Number(a.needsDecision) || (a.periodEnd ?? "9999").localeCompare(b.periodEnd ?? "9999") || a.company.name.localeCompare(b.company.name, "en", { sensitivity: "base" }));
}

// Checks a plan before it is saved. Returns what to tell the Manager, or null.
export function planProblem(team: PlanTeam, staff: ReadonlyMap<string, PlanStaff>, picRoles: readonly Role[], assistantRoles: readonly Role[]): string | null {
  if (team.seniorId) {
    const person = staff.get(team.seniorId);
    const why = unsuitable(person);
    if (why) return `The person in charge is ${why}. Choose someone else.`;
    if (!picRoles.includes(person!.role)) return "The person in charge must be a Junior or Senior.";
  }
  for (const id of team.assignedStaffIds) {
    const person = staff.get(id);
    const why = unsuitable(person);
    if (why) return `${person?.name ?? "A chosen person"} is ${why}. Leave them out.`;
    if (!assistantRoles.includes(person!.role)) return "Choose assisting staff from the list.";
  }
  return null;
}
