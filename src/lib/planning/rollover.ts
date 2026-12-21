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
//  - EXCEPTION:  year end more than 36 months back, but KNOWN to be unopened (a recorded financial period, or a saved plan names it).
//                Kept for review so a known unresolved obligation is never dropped by the display window. Nothing is manufactured:
//                a year end that no record shows is never listed.
// "Opened" means the service-specific job exists for that financial period: the audit for an audited company, the main tax return
// otherwise. A team record alone does not count. A saved plan is listed, whatever its date, until its period is opened or it is withdrawn.

export type PlanTeam = { seniorId: string | null; assignedStaffIds: string[] };
export type PlanStatus = "DRAFT" | "READY";
export type SavedPlan = PlanTeam & { id: string; periodEnd: string; note: string | null; authorisedById: string; authorisedByName: string; authorisedAt: string; status: PlanStatus };
export type Service = "AUDIT" | "TAX";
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
  // Period ends that already have a team record (a recorded team is never overwritten).
  recordedEnds: string[];
  // The services the company is expected to open each period for: the audit when audited, otherwise the main tax return.
  required: Service[];
  // Per period end, the services whose job really exists for that financial period (matched on period identity, not on a team record).
  opened: Record<string, Service[]>;
  // Every financial period the company has on record. These are KNOWN: the only way a period older than 36 months is ever listed.
  knownEnds: string[];
  // The earliest recorded period end: history before it is unknown and is never invented.
  earliestRecorded: string | null;
  // Older periods with unfinished work (their recorded teams stay).
  unfinishedEnds: string[];
};

export type Bucket = "FUTURE" | "CURRENT" | "HISTORICAL" | "EXCEPTION";
export type Pending = { periodEnd: string; bucket: Bucket; planOnly: boolean; missing: Service[]; known: boolean };

export type FlagKind = "NO_PIC" | "PIC_UNSUITABLE" | "ASSISTANT_UNSUITABLE" | "NO_MANAGER" | "AWAY" | "PLAN_OFF_CALENDAR" | "NOT_APPLICABLE" | "PLAN_DRAFT" | "TEAM_WITHOUT_JOB";
export type PlanFlag = { kind: FlagKind; text: string; blocking: boolean };

export type Source = "PLAN" | "DRAFT_PLAN" | "CARRY_FORWARD" | "REVIEW_ONLY";
export type PreviewRow = {
  company: PlanCompany;
  periodEnd: string;
  bucket: Bucket;
  source: Source;
  // The services still to open for this period.
  missing: Service[];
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
  if (periodEnd >= addMonthsIso(today, -CURRENT_MONTHS)) return "CURRENT";
  return periodEnd >= addMonthsIso(today, -HISTORY_MONTHS) ? "HISTORICAL" : "EXCEPTION";
}

// The services still to open for a period: the company's required services whose job does not exist for it.
export const missingServices = (company: Pick<PlanCompany, "required" | "opened">, periodEnd: string): Service[] => company.required.filter((service) => !(company.opened[periodEnd] ?? []).includes(service));

// Every period with no recorded team that is expected for the company, plus every period a saved plan names.
// - Never before the incorporation date. With no incorporation date, never before the earliest recorded period (history
//   before it is unknown and is not manufactured).
// - FUTURE only within the planning horizon.
// - HISTORICAL no further back than 36 months.
// - A company with no applicable service has nothing expected; its plans still show.
export function pendingPeriods(company: PlanCompany, planEnds: readonly string[], today: string, horizonMonths: number): Pending[] {
  const limit = addMonthsIso(today, horizonMonths);
  const known = new Set(company.knownEnds);
  const planned = new Set(planEnds);
  const generated = new Set(company.periodEnds);
  const out = new Map<string, Pending>();
  for (const end of new Set([...company.periodEnds, ...company.knownEnds, ...planEnds])) {
    const missing = company.applicable ? missingServices(company, end) : [];
    // Opened (every required service has its job) or not expected at all: nothing pending. A plan for an expected period still shows.
    if (company.applicable && missing.length === 0) continue;
    const isKnown = known.has(end);
    const bucket = bucketOf(end, today);
    const expected = company.applicable && (generated.has(end) || isKnown);
    if (expected) {
      if (bucket === "FUTURE" && end > limit && !planned.has(end)) continue;
      // Years the firm never recorded are not invented: a generated year end must fall on or after the incorporation date, or, with
      // no incorporation date, on or after the earliest recorded period. A recorded period is always kept.
      if (!isKnown && company.incorporationDate && end < company.incorporationDate) continue;
      if (!isKnown && !company.incorporationDate && (bucket === "HISTORICAL" || bucket === "EXCEPTION") && (!company.earliestRecorded || end < company.earliestRecorded)) continue;
      // Beyond the 36-month display window only what is on record is kept, under the historical exceptions.
      if (bucket === "EXCEPTION" && !isKnown && !planned.has(end)) continue;
      if (bucket === "HISTORICAL" && !isKnown && end < addMonthsIso(today, -HISTORY_MONTHS)) continue;
    }
    if (!expected && !planned.has(end)) continue;
    out.set(end, { periodEnd: end, bucket, planOnly: !expected, missing: expected ? missing : company.required, known: isKnown });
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

const orNames = (ids: string[], staff: ReadonlyMap<string, PlanStaff>) => ids.map((id) => staff.get(id)?.name ?? "Someone");

// What takes over if the current plan is withdrawn, shown to the Manager before they confirm, with the same eligibility checks the
// rollover uses. `key` identifies exactly what was shown, so the server can refuse the withdrawal if it has changed since.
export type Replacement = { kind: "PLAN" | "STANDING"; label: string; key: string; team: PlanTeam; picName: string | null; assistantNames: string[]; problems: string[]; draft: boolean };
export function replacementFor(row: Pick<PreviewRow, "plan" | "fallback"> & { company: { standing: PlanTeam } }, staff: ReadonlyMap<string, PlanStaff>): Replacement {
  const fallback = row.fallback;
  const team = fallback ?? row.company.standing;
  const problems: string[] = [];
  if (!team.seniorId) problems.push("No person in charge.");
  for (const id of [...(team.seniorId ? [team.seniorId] : []), ...team.assignedStaffIds]) {
    const why = unsuitable(staff.get(id));
    if (why) problems.push(`${staff.get(id)?.name ?? "Someone"} is ${why}.`);
  }
  if (fallback?.status === "DRAFT") problems.push("That earlier plan is only a draft. Nothing is opened automatically until it is made ready or withdrawn.");
  return {
    kind: fallback ? "PLAN" : "STANDING",
    label: fallback ? `the earlier plan saved by ${fallback.authorisedByName} on ${dmy(fallback.authorisedAt.slice(0, 10))}` : "the company's standing team",
    key: fallback ? fallback.id : `standing:${team.seniorId ?? ""}:${[...team.assignedStaffIds].sort().join(",")}`,
    team,
    picName: team.seniorId ? (staff.get(team.seniorId)?.name ?? "Someone") : null,
    assistantNames: orNames(team.assignedStaffIds, staff),
    problems,
    draft: fallback?.status === "DRAFT",
  };
}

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

  // A recorded team with no job behind it: never overwritten, and not a normal unopened period either. For the Manager to look at.
  if (company.recordedEnds.includes(periodEnd)) {
    flags.push({ kind: "TEAM_WITHOUT_JOB", text: "A team is already recorded for this period but its job is not open. The recorded team is never overwritten: open the job from Jobs to open, or ask the Master Admin to check.", blocking: true });
  }

  // History is for review only: nothing is planned or carried forward for it.
  if (bucket === "HISTORICAL" || bucket === "EXCEPTION") {
    return { company, periodEnd, bucket, source: "REVIEW_ONLY", missing: pending.missing, plan, fallback, now: company.standing, proposed: null, flags, needsDecision: true, olderUnfinished };
  }

  // A draft is not used: the Manager has not confirmed it. Rollover holds the period until the draft is made ready or withdrawn.
  if (plan?.status === "DRAFT") {
    flags.push({ kind: "PLAN_DRAFT", text: "The newest plan is still a draft. Mark it ready, or withdraw it. Until then nothing is opened for this period automatically.", blocking: true });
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
    source: plan ? (plan.status === "DRAFT" ? "DRAFT_PLAN" : "PLAN") : "CARRY_FORWARD",
    missing: pending.missing,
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
  if (row.fallback) return `If you withdraw this plan, the earlier ${row.fallback.status === "DRAFT" ? "draft plan" : "plan"} saved by ${row.fallback.authorisedByName} on ${dmy(row.fallback.authorisedAt.slice(0, 10))} becomes effective for the year end ${dmy(row.periodEnd)}.`;
  return `If you withdraw this plan, no plan is left for the year end ${dmy(row.periodEnd)}, and the company's standing team will be carried forward.`;
}

// Planned load per person from the FUTURE rows: how many companies each person would lead or assist in the planning horizon.
// A company counts once per person however many of its periods are in the horizon.
//  - pic, assistant: CONFIRMED work only: a ready plan, or the standing team carried forward, with nothing needing a decision.
//  - fromPlan: how much of the confirmed work comes from ready plans.
//  - undecided: companies where the person is named but the row needs a decision (a draft, someone leaving, no Manager...). Not firm.
export type PlannedLoad = { pic: number; assistant: number; fromPlan: number; undecided: number };
export function plannedLoad(rows: readonly PreviewRow[]): Map<string, PlannedLoad> {
  const seen = new Map<string, { pic: Set<string>; assistant: Set<string>; fromPlan: Set<string>; undecided: Set<string> }>();
  const of = (id: string) => seen.get(id) ?? seen.set(id, { pic: new Set(), assistant: new Set(), fromPlan: new Set(), undecided: new Set() }).get(id)!;
  for (const row of rows) {
    if (row.bucket !== "FUTURE") continue;
    // A draft is shown as what it names; the other rows as what rollover would record.
    const team = row.source === "DRAFT_PLAN" && row.plan ? { seniorId: row.plan.seniorId, assignedStaffIds: row.plan.assignedStaffIds } : row.proposed;
    if (!team) continue;
    const people = [...(team.seniorId ? [team.seniorId] : []), ...team.assignedStaffIds];
    if (row.needsDecision) {
      for (const id of people) of(id).undecided.add(row.company.id);
      continue;
    }
    if (team.seniorId) {
      of(team.seniorId).pic.add(row.company.id);
      if (row.source === "PLAN") of(team.seniorId).fromPlan.add(row.company.id);
    }
    for (const id of team.assignedStaffIds) {
      of(id).assistant.add(row.company.id);
      if (row.source === "PLAN") of(id).fromPlan.add(row.company.id);
    }
  }
  return new Map([...seen].map(([id, v]) => [id, { pic: v.pic.size, assistant: v.assistant.size, fromPlan: v.fromPlan.size, undecided: v.undecided.size }]));
}
