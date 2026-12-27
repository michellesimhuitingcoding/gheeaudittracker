import type { EntityType } from "@/generated/prisma/enums";
import { JOINT_NOW } from "@/lib/clients/manager-of";
import { stillOurClient } from "@/lib/clients/working";
import { db } from "@/lib/db";
import { isoDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { openAuditJobWhere } from "@/lib/jobs/stages";
import { jobsToOpen } from "@/lib/jobs/to-open";
import { companiesToOpenFor } from "@/lib/jobs/to-open-service";
import { getSettings } from "@/lib/settings/service";
import { ssmDue } from "@/lib/ssm/dates";
import { historicallyLodged } from "@/lib/status/lodgement";
import { openTaxJobWhere } from "@/lib/tax/forms";
import { taxFormName } from "@/lib/tax/summary";
import { periodFirstDay, pickInForce, serviceTeamRows } from "@/lib/teams/service-team";
import { buildCapacity, isTaxAudit, type CapClient, type CapJob, type Team } from "@/lib/planning/capacity";

// The newest team recorded for each period. Periods with no record are left out, so callers fall back to the standing team.
export async function newestPeriodTeams(ids: (string | null)[]): Promise<Map<string, Team>> {
  const periodIds = [...new Set(ids.filter((id): id is string => !!id))];
  const records = periodIds.length > 0 ? await db.periodTeam.findMany({ where: { periodId: { in: periodIds } }, orderBy: { recordedAt: "desc" } }) : [];
  const newest = new Map<string, Team>();
  for (const r of records) {
    if (!newest.has(r.periodId)) newest.set(r.periodId, { managerIds: [...new Set([...(r.managerId ? [r.managerId] : []), ...r.jointManagerIds])], seniorId: r.seniorId, assistantIds: r.assignedStaffIds.filter((id) => id !== r.seniorId) });
  }
  return newest;
}

const lastYearEnd = (fyeDay: number, fyeMonth: number, today: string) => {
  const year = Number(today.slice(0, 4));
  const on = (y: number) => {
    const last = new Date(Date.UTC(y, fyeMonth, 0)).getUTCDate();
    return new Date(Date.UTC(y, fyeMonth - 1, Math.min(fyeDay, last))).toISOString().slice(0, 10);
  };
  return on(year) <= today ? on(year) : on(year - 1);
};

// Reads the firm's current workload for Staff Capacity. Company list, open audit and tax jobs, their period teams and the
// jobs not yet opened. Nothing is written.
// With "types", the counts cover only those company types. The attention list always covers every company.
export async function loadCapacity(now = new Date(), types: readonly EntityType[] | null = null) {
  const today = todayInMyt(now);
  const [staff, clients, auditJobs, taxJobs, settings, extensions, toOpenCompanies] = await Promise.all([
    db.staff.findMany({ select: { id: true, name: true, role: true, active: true, lastDay: true, unavailableFrom: true, unavailableTo: true, unavailableReason: true }, orderBy: { name: "asc" } }),
    db.client.findMany({
      where: { AND: [stillOurClient, { status: "ACTIVE" }] },
      select: {
        id: true,
        name: true,
        entityType: true,
        dormant: true,
        investmentHolding: true,
        fyeDay: true,
        fyeMonth: true,
        partnerId: true,
        seniorId: true,
        managerId: true,
        jointManagers: JOINT_NOW,
        assignedStaff: { where: { retainedForPeriodId: null }, select: { staffId: true } },
        financialPeriods: { select: { endsOn: true } },
      },
    }),
    db.auditJob.findMany({
      where: { AND: [openAuditJobWhere, { archivedAt: null }, { client: { AND: [stillOurClient, { status: "ACTIVE" }] } }] },
      select: { id: true, clientId: true, year: true, periodId: true, mbrsSubmittedAt: true, period: { select: { endsOn: true } } },
    }),
    db.taxJob.findMany({
      where: { AND: [openTaxJobWhere, { client: { AND: [stillOurClient, { status: "ACTIVE" }] } }] },
      select: { id: true, clientId: true, form: true, title: true, periodEnd: true, periodId: true, dueDate: true, calculatedDueDate: true },
    }),
    getSettings(),
    db.ssmExtension.findMany({ where: { kind: "FINANCIAL_STATEMENTS" }, select: { clientId: true, forDate: true, newDue: true } }),
    companiesToOpenFor({ id: "", role: "MASTER_ADMIN" }),
  ]);

  const recorded = await historicallyLodged();
  const newest = await newestPeriodTeams([...auditJobs.map((j) => j.periodId), ...taxJobs.map((j) => j.periodId)]);
  const extended = new Map(extensions.map((e) => [`${e.clientId}|${isoDate(e.forDate)}`, isoDate(e.newDue)]));

  const capClients: CapClient[] = clients.map((c) => ({
    id: c.id,
    name: c.name,
    dormant: c.dormant,
    investmentHolding: c.investmentHolding,
    partnerId: c.partnerId,
    standing: {
      managerIds: [...new Set([...(c.managerId ? [c.managerId] : []), ...c.jointManagers.map((j) => j.staffId)])],
      seniorId: c.seniorId,
      assistantIds: c.assignedStaff.map((a) => a.staffId).filter((id) => id !== c.seniorId),
    },
    periodEnds: c.financialPeriods.map((p) => isoDate(p.endsOn)),
    computedLastYearEnd: lastYearEnd(c.fyeDay, c.fyeMonth, today),
  }));

  const jobs: CapJob[] = [
    ...auditJobs.map((j) => {
      const end = j.period ? isoDate(j.period.endsOn) : null;
      return {
        kind: "audit" as const,
        id: j.id,
        clientId: j.clientId,
        label: `Audit ${end ? `FYE ${end.slice(8, 10)}/${end.slice(5, 7)}/${end.slice(0, 4)}` : j.year}`,
        periodEnd: end,
        periodLinked: !!j.periodId,
        due: end && !j.mbrsSubmittedAt && !recorded.has(`${j.clientId}|${end}`) ? (extended.get(`${j.clientId}|${end}`) ?? ssmDue("FINANCIAL_STATEMENTS", end, settings)) : null,
        periodTeam: j.periodId ? (newest.get(j.periodId) ?? null) : null,
      };
    }),
    ...taxJobs.map((j) => {
      const due = j.dueDate ?? j.calculatedDueDate;
      return {
        kind: "tax" as const,
        id: j.id,
        taxAudit: isTaxAudit(j),
        clientId: j.clientId,
        label: `${taxFormName(j)} ${isoDate(j.periodEnd).slice(0, 4)}`,
        periodEnd: isoDate(j.periodEnd),
        periodLinked: !!j.periodId,
        due: due ? isoDate(due) : null,
        periodTeam: j.periodId ? (newest.get(j.periodId) ?? null) : null,
      };
    }),
  ];

  // Optional separate Audit or Tax team: the job counts for the team in force on its period's first day instead of the shared team.
  const sep = await serviceTeamRows([...new Set(jobs.map((j) => j.clientId))]);
  for (const j of jobs) {
    const rows = sep.map.get(`${j.clientId}|${j.kind === "audit" ? "AUDIT" : "TAX"}`);
    if (!rows || !j.periodEnd) continue;
    const team = pickInForce(rows, periodFirstDay(new Date(`${j.periodEnd}T00:00:00Z`), null), sep.today);
    if (team) j.periodTeam = { managerIds: [...new Set([...(team.managerId ? [team.managerId] : []), ...team.jointManagerIds])], seniorId: team.seniorId, assistantIds: team.assignedStaffIds.filter((id) => id !== team.seniorId) };
  }

  const toOpenClients = toOpenCompanies.map((company) => ({ ...company, auditJobs: company.auditJobs.map((job) => ({ ...job, endsOn: job.period?.endsOn.toISOString().slice(0, 10) })) }));
  const unopened = jobsToOpen(toOpenClients, today, settings)
    .filter((r) => r.status !== "plan")
    .map((r) => ({ clientId: r.clientId, label: r.label, due: r.due, overdue: r.status === "overdue" }));

  const input = {
    today,
    staff: staff.map((s) => ({
      id: s.id,
      name: s.name,
      role: s.role,
      active: s.active,
      lastDay: s.lastDay ? isoDate(s.lastDay) : null,
      awayFrom: s.unavailableFrom ? isoDate(s.unavailableFrom) : null,
      awayTo: s.unavailableTo ? isoDate(s.unavailableTo) : null,
      awayReason: s.unavailableReason,
    })),
    clients: capClients,
    jobs,
    unopened,
  };
  const all = buildCapacity(input);
  if (!types) return { today, ...all };
  const ids = new Set(clients.filter((c) => types.includes(c.entityType)).map((c) => c.id));
  const only = buildCapacity({ ...input, clients: capClients.filter((c) => ids.has(c.id)), jobs: jobs.filter((j) => ids.has(j.clientId)), unopened: unopened.filter((u) => ids.has(u.clientId)) });
  return { today, rows: only.rows, attention: all.attention };
}
