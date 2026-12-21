import type { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { canChangeJointManagers, MAX_JOINT_MANAGERS } from "@/lib/clients/managers";
import { MANAGER_ROLES } from "@/lib/roles";

export type TermRow = {
  staffId: string;
  name: string;
  from: string;
  until: string | null;
  // "now": has access today. "later": agreed, not started. "ended": no access.
  state: "now" | "later" | "ended";
  // An appointment withdrawn before it started.
  withdrawn: boolean;
  // Only filled in for people who may change Managers. Everyone else gets null: the reasons are not sent to them.
  reason: string | null;
  endReason: string | null;
  addedBy: string | null;
  endedBy: string | null;
};
export type TeamAtChange = { personInCharge: string | null; assignedStaff: string[]; partner: string | null; jointManagers: string[] };
export type PrimaryRow = {
  at: string;
  from: string | null;
  to: string | null;
  // Reason, who made the change and the team at the time: only for those who may change Managers, and only where it was
  // recorded. Changes made before reasons were required show no reason (none is made up).
  by: string | null;
  reason: string | null;
  team: TeamAtChange | null;
  recorded: boolean;
};

export type ManagerCard = {
  primary: string | null;
  canManage: boolean;
  terms: TermRow[];
  primaryChanges: PrimaryRow[];
  openPlaces: number;
  candidates: { id: string; name: string }[];
};

const iso = (date: Date) => date.toISOString().slice(0, 10);

// What the Managers card shows. Dates, names and who is in force are for every staff member who can open the client;
// the reasons for an appointment or an ending, and who recorded them, are sent only to those who may change Managers.
export async function loadManagerCard(viewer: { role: Role }, client: { id: string; managerId: string | null; manager: { name: string } | null }): Promise<ManagerCard> {
  const canManage = canChangeJointManagers(viewer.role);
  const today = todayInMyt();
  const rows = await db.clientJointManager.findMany({
    where: { clientId: client.id },
    orderBy: [{ startsOn: "asc" }, { addedAt: "asc" }],
    include: { staff: { select: { name: true } }, addedBy: { select: { name: true } }, endedBy: { select: { name: true } } },
  });
  const terms: TermRow[] = rows.map((row) => {
    const from = iso(row.startsOn);
    const until = row.endsOn ? iso(row.endsOn) : null;
    const state = until && until <= today ? "ended" : from > today ? "later" : "now";
    return {
      staffId: row.staffId,
      name: row.staff.name,
      from,
      until,
      state,
      withdrawn: state === "ended" && until !== null && until < from,
      reason: canManage ? row.reason : null,
      endReason: canManage ? row.endReason : null,
      addedBy: canManage ? (row.addedBy?.name ?? null) : null,
      endedBy: canManage ? (row.endedBy?.name ?? null) : null,
    };
  });

  // Changes since reasons were required are kept in full. Older changes come from the audit log, which has no reason.
  const kept = await db.clientManagerChange.findMany({
    where: { clientId: client.id },
    orderBy: [{ changedAt: "desc" }, { id: "desc" }],
    include: { from: { select: { name: true } }, to: { select: { name: true } }, changedBy: { select: { name: true } } },
  });
  const primaryChanges: PrimaryRow[] = kept.map((row) => ({
    at: iso(row.effectiveOn),
    from: row.from?.name ?? null,
    to: row.to?.name ?? null,
    by: canManage ? row.changedBy.name : null,
    reason: canManage ? row.reason : null,
    team: canManage ? (row.team as TeamAtChange) : null,
    recorded: true,
  }));
  const changes = await db.auditLog.findMany({
    where: { entityType: "Client", entityId: client.id, action: "CLIENT_UPDATED" },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    select: { at: true, changes: true, actor: { select: { name: true } } },
  });
  for (const entry of changes) {
    const manager = (entry.changes as Record<string, { from?: string | null; to?: string | null }> | null)?.manager;
    if (!manager || typeof manager !== "object" || !("to" in manager)) continue;
    // The same change is also in the log: skip it when it was saved together with a kept record.
    if (kept.some((row) => Math.abs(row.changedAt.getTime() - entry.at.getTime()) < 10_000)) continue;
    primaryChanges.push({ at: iso(entry.at), from: manager.from ?? null, to: manager.to ?? null, by: canManage ? (entry.actor?.name ?? null) : null, reason: null, team: null, recorded: false });
  }
  primaryChanges.sort((x, y) => y.at.localeCompare(x.at));

  const open = terms.filter((term) => term.state !== "ended");
  const taken = new Set([client.managerId, ...open.map((term) => term.staffId)]);
  const candidates = canManage
    ? (await db.staff.findMany({ where: { active: true, role: { in: [...MANAGER_ROLES] } }, orderBy: { name: "asc" }, select: { id: true, name: true } })).filter((person) => !taken.has(person.id))
    : [];
  return {
    primary: client.manager?.name ?? null,
    canManage,
    terms,
    primaryChanges,
    openPlaces: Math.max(0, MAX_JOINT_MANAGERS - open.length),
    candidates,
  };
}
