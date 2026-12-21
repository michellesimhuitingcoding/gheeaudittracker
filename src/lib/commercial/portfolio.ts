import type { Role } from "@/generated/prisma/enums";
import { JOINT_NOW, managerIdsOf, withJoint } from "@/lib/clients/manager-of";
import { stillOurClient } from "@/lib/clients/working";
import { db } from "@/lib/db";
import { baselineRows } from "@/lib/commercial/planning";
import { summarise, type BaselineRow, type Summary } from "@/lib/commercial/rules";

// `companies` and `dormant` are the person's whole workload, whoever may see their fees. `withFigures` is how many of them the
// viewer may see sales or fees for, and `summary` covers only those.
export type Portfolio = { companies: number; dormant: number; withFigures: number; summary: Summary };
export type PersonPortfolios = { pic: Portfolio; assisting: Portfolio; managing: Portfolio };

export type CommercialOverview = {
  year: number;
  // Every company the viewer may see a figure for, once each.
  firm: Portfolio;
  byClient: Map<string, BaselineRow>;
  byPerson: Map<string, PersonPortfolios>;
};

const visible = (row: BaselineRow) => Boolean(row.sales || row.audit || row.tax);

// The commercial baseline for the companies we act for, for the period ending in `year`. One row per company; a person's
// portfolios (as PIC, as assistant, as primary or joint Manager) each count a company once, and the firm total counts it
// once overall. A person's totals therefore do not add up to the firm total. Company counts are the whole workload; only the
// sales and fee figures are limited to what the viewer may see.
export async function commercialOverview(viewer: { id: string; role: Role }, year: number): Promise<CommercialOverview> {
  const clients = await db.client.findMany({
    where: { AND: [stillOurClient, { status: "ACTIVE" }] },
    select: { id: true, fyeDay: true, fyeMonth: true, dormant: true, managerId: true, jointManagers: JOINT_NOW, seniorId: true, assignedStaff: { select: { staffId: true } } },
  });
  const teams = clients.map((client) => ({ ...client, team: { ...withJoint(client), assignedStaffIds: client.assignedStaff.map((row) => row.staffId) } }));
  const rows = await baselineRows(viewer, teams.map((client) => ({ id: client.id, fyeDay: client.fyeDay, fyeMonth: client.fyeMonth, team: client.team })), year);
  const rowOf = new Map(rows.filter(visible).map((row) => [row.clientId, row]));

  const portfolio = (list: typeof teams): Portfolio => {
    const inView = list.filter((client) => rowOf.has(client.id));
    return { companies: list.length, dormant: list.filter((client) => client.dormant).length, withFigures: inView.length, summary: summarise(inView.map((client) => rowOf.get(client.id)!)) };
  };
  const people = new Set(teams.flatMap((client) => [client.seniorId, ...client.team.assignedStaffIds, ...managerIdsOf(client.team)]).filter((id): id is string => Boolean(id)));
  const byPerson = new Map<string, PersonPortfolios>();
  for (const id of people) {
    byPerson.set(id, {
      pic: portfolio(teams.filter((client) => client.seniorId === id)),
      assisting: portfolio(teams.filter((client) => client.team.assignedStaffIds.includes(id))),
      managing: portfolio(teams.filter((client) => managerIdsOf(client.team).includes(id))),
    });
  }
  return { year, firm: portfolio(teams), byClient: rowOf, byPerson };
}
