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
//
// Periods with no recorded team are kept in three separate groups, so none hides another:
//  - FUTURE:     year end today or later, within the planning horizon (18 months unless Settings says otherwise). Plannable.
//  - CURRENT:    year end in the last 12 months, jobs not yet opened. Open them from "Jobs to open". Plannable until opened.
//  - HISTORICAL: year end 12 to 36 months back, still unopened. Review only: never planned, never opened automatically.
// A saved plan is always listed, whatever its date, until its period is recorded or the plan is withdrawn.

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
  // The incorporation date, when recorded. No period ends before it.
  incorporationDate: string | null;
  // False when the company has neither an applicable Audit nor a Tax service: nothing is expected for it.
  applicable: boolean;
  // The period ends the company has or is expected to have (recorded periods, and the year end for the years around today), sorted.
  periodEnds: string[];
  // Period ends that already have a team record.
  recordedEnds: string[];
  // The earliest recorded period end: history before it is unknown and is never invented.
  earliestRecorded: string | null;
  // Older periods with unfinished work (their recorded teams stay).
  unfinishedEnds: string[];
};

export type Bucket = "FUTURE" | "CURRENT" | "HISTORICAL";
export type Pending = { periodEnd: string; bucket: Bucket; planOnly: boolean };

export type FlagKind = "NO_PIC" | "PIC_UNSUITABLE" | "ASSISTANT_UNSUITABLE" | "NO_MANAGER" | "AWAY" | "PLAN_OFF_CALENDAR" | "NOT_APPLICABLE";
export type PlanFlag = { kind: FlagKind; text: string; blocking: boolean };

export type Source = "PLAN" | "CARRY_FORWARD" | "REVIEW_ONLY";
export type PreviewRow = {
  company: PlanCompany;
  periodEnd: string;
  bucket: Bucket;
  source: Source;
  plan: SavedPlan | null;
  // What becomes effective if the current plan is withdrawn: an earlier plan, or null for the standing team.
  fallback: SavedPlan | null;
  now: PlanTeam;
  // What rollover would record for the period (unsuitable people already left out). Null for the review-only group.
  proposed: PlanTeam | null;
  flags: PlanFlag[];
  needsDecision: boolean;
  olderUnfinished: string[];
};

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

// The same day some months on (or back), cut to the end of a shorter month: 31/08 + 6 months is 28/02.
export function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

export const HISTORY_MONTHS = 36;
export const CURRENT_MONTHS = 12;

function bucketOf(periodEnd: string, today: string): Bucket {
  if (periodEnd >= today) return "FUTURE";
  return periodEnd >= addMonthsIso(today, -CURRENT_MONTHS) ? "CURRENT" : "HISTORICAL";
}

// Every period with no recorded team that is expected for the company, plus every period a saved plan names.
// - Never before the incorporation date. With no incorporation date, never before the earliest recorded period (history
//   before it is unknown and is not manufactured).
// - FUTURE only within the planning horizon.
// - HISTORICAL no further back than 36 months.
// - A company with no applicable service has nothing expected; its plans still show.
export function pendingPeriods(company: PlanCompany, planEnds: readonly string[], today: string, horizonMonths: number): Pending[] {
  const limit = addMonthsIso(today, horizonMonths);
  const oldest = addMonthsIso(today, -HISTORY_MONTHS);
  const recorded = new Set(company.recordedEnds);
  const out = new Map<string, Pending>();
  if (company.applicable) {
    for (const end of company.periodEnds) {
      if (recorded.has(end)) continue;
      if (company.incorporationDate && end < company.incorporationDate) continue;
      const bucket = bucketOf(end, today);
      if (bucket === "FUTURE" && end > limit) continue;
      if (bucket === "HISTORICAL" && (end < oldest || (!company.incorporationDate && (!company.earliestRecorded || end < company.earliestRecorded)))) continue;
      out.set(end, { periodEnd: end, bucket, planOnly: false });
    }
  }
  // A saved plan never disappears: not when the year changes, and not when the year end it was made for no longer applies.
  for (const end of planEnds) {
    if (recorded.has(end) || out.has(end)) continue;
    out.set(end, { periodEnd: end, bucket: bucketOf(end, today), planOnly: true });
  }
  return [...out.values()].sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
}

// Why a person cannot be given the work, or null. Serving notice counts: future work is never planned for a leaver.
export function unsuitable(person: PlanStaff | undefined): string | null {
  if (!person) return "not found";
  if (!person.active) return "no longer active";
  if (person.lastDay) return `leaving on ${dmy(person.lastDay)}`;
  return null;
}

const newestFirst = (a: SavedPlan, b: SavedPlan) => b.authorisedAt.localeCompare(a.authorisedAt) || b.id.localeCompare(a.id);

// The plans of one period, newest first. Withdrawn plans are not passed in.
export function plansOf(plans: readonly SavedPlan[], periodEnd: string): SavedPlan[] {
  return [...plans].filter((plan) => plan.periodEnd === periodEnd).sort(newestFirst);
}

export const currentPlan = (plans: readonly SavedPlan[], periodEnd: string | null): SavedPlan | null => (periodEnd ? (plansOf(plans, periodEnd)[0] ?? null) : null);

export function previewRow(company: PlanCompany, plans: readonly SavedPlan[], staff: ReadonlyMap<string, PlanStaff>, today: string, pending: Pending): PreviewRow {
  const { periodEnd, bucket } = pending;
  const olderUnfinished = company.unfinishedEnds.filter((end) => end < periodEnd);
  const [plan = null, fallback = null] = plansOf(plans, periodEnd);
  const flags: PlanFlag[] = [];
  const name = (id: string) => staff.get(id)?.name ?? "Someone";

  if (pending.planOnly && plan) {
    flags.push({
      kind: company.applicable ? "PLAN_OFF_CALENDAR" : "NOT_APPLICABLE",
      text: company.applicable
        ? `This year end is no longer one of the company's expected year ends (was the year end changed?). Check the plan, then save it again or withdraw it.`
        : "The company has no Audit or Tax service that applies. Withdraw this plan or restore the service.",
      blocking: true,
    });
  }

  // History is for review only: nothing is planned or carried forward for it.
  if (bucket === "HISTORICAL") {
    return { company, periodEnd, bucket, source: "REVIEW_ONLY", plan, fallback, now: company.standing, proposed: null, flags, needsDecision: true, olderUnfinished };
  }

  const base = plan ?? company.standing;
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
    bucket,
    source: plan ? "PLAN" : "CARRY_FORWARD",
    plan,
    fallback,
    now: company.standing,
    proposed: { seniorId, assignedStaffIds },
    flags,
    needsDecision: flags.some((flag) => flag.blocking),
    olderUnfinished,
  };
}

// Rows needing a decision first, then by period end, then A to Z.
export function previewRows(companies: readonly PlanCompany[], plans: readonly (SavedPlan & { clientId: string })[], staff: ReadonlyMap<string, PlanStaff>, today: string, horizonMonths: number): PreviewRow[] {
  const byClient = new Map<string, SavedPlan[]>();
  for (const plan of plans) byClient.set(plan.clientId, [...(byClient.get(plan.clientId) ?? []), plan]);
  return companies
    .flatMap((company) => {
      const own = byClient.get(company.id) ?? [];
      return pendingPeriods(company, [...new Set(own.map((plan) => plan.periodEnd))], today, horizonMonths).map((pending) => previewRow(company, own, staff, today, pending));
    })
    .sort((a, b) => Number(b.needsDecision) - Number(a.needsDecision) || a.periodEnd.localeCompare(b.periodEnd) || a.company.name.localeCompare(b.company.name, "en", { sensitivity: "base" }));
}

// Checks a plan's people before it is saved. Returns what to tell the Manager, or null.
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

// What happens to a period when its current plan is withdrawn, in words for the Manager.
export function withdrawalEffect(row: Pick<PreviewRow, "plan" | "fallback" | "periodEnd">): string {
  if (!row.plan) return "";
  if (row.fallback) return `If you withdraw this plan, the earlier plan saved by ${row.fallback.authorisedByName} on ${dmy(row.fallback.authorisedAt.slice(0, 10))} becomes effective for the year end ${dmy(row.periodEnd)}.`;
  return `If you withdraw this plan, no plan is left for the year end ${dmy(row.periodEnd)}, and the company's standing team will be carried forward.`;
}

// Planned load per person from the FUTURE rows: how many companies each person would lead or assist in the planning horizon.
// A company counts once per person however many of its periods are in the horizon.
export type PlannedLoad = { pic: number; assistant: number; fromPlan: number };
export function plannedLoad(rows: readonly PreviewRow[]): Map<string, PlannedLoad> {
  const seen = new Map<string, { pic: Set<string>; assistant: Set<string>; fromPlan: Set<string> }>();
  const of = (id: string) => seen.get(id) ?? seen.set(id, { pic: new Set(), assistant: new Set(), fromPlan: new Set() }).get(id)!;
  for (const row of rows) {
    if (row.bucket !== "FUTURE" || !row.proposed) continue;
    if (row.proposed.seniorId) {
      of(row.proposed.seniorId).pic.add(row.company.id);
      if (row.source === "PLAN") of(row.proposed.seniorId).fromPlan.add(row.company.id);
    }
    for (const id of row.proposed.assignedStaffIds) {
      of(id).assistant.add(row.company.id);
      if (row.source === "PLAN") of(id).fromPlan.add(row.company.id);
    }
  }
  return new Map([...seen].map(([id, s]) => [id, { pic: s.pic.size, assistant: s.assistant.size, fromPlan: s.fromPlan.size }]));
}
