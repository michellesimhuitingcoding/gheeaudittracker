import type { Prisma } from "@/generated/prisma/client";
import { todayInMyt } from "@/lib/format";

// Kept apart from the rest so permission code can use it without importing the database.

// What a permission check needs to know about the Managers of a company.
export type ClientManagers = { managerId: string | null; jointManagerIds?: string[]; jointManagers?: { staffId: string }[] };

// Whether this person is the primary or a joint Manager of the company. A permission check that is about "the
// client's Manager" uses this, so a joint Manager is covered wherever the check has been given the joint Managers.
export const isManagerOf = (staffId: string, client: ClientManagers): boolean =>
  client.managerId === staffId || (client.jointManagerIds?.includes(staffId) ?? false) || (client.jointManagers?.some((row) => row.staffId === staffId) ?? false);

// A joint-Manager term gives access from its start date up to, but not including, its end date. A term that starts
// in the future gives nothing yet; a term whose end date is today or earlier gives nothing any more. Dates are
// Malaysian dates, read when the query runs (never when the server started).
export const activeTermWhere = (today = todayInMyt()): Prisma.ClientJointManagerWhereInput => {
  const day = new Date(`${today}T00:00:00Z`);
  return { startsOn: { lte: day }, OR: [{ endsOn: null }, { endsOn: { gt: day } }] };
};

// For a query: the clients this person is primary or joint Manager of, today.
export const managedBy = (staffId: string): Prisma.ClientWhereInput => ({
  OR: [{ managerId: staffId }, { jointManagers: { some: { staffId, ...activeTermWhere() } } }],
});

// Added to a client query so its joint Managers in force today are loaded with it. `where` is worked out each time
// Prisma reads it, so a long-running server never uses yesterday's date.
export const JOINT_NOW = {
  get where(): Prisma.ClientJointManagerWhereInput {
    return activeTermWhere();
  },
  select: { staffId: true },
} as const;

// The same, with each joint Manager's name, for screens that show them.
export const JOINT_NAMED = {
  get where(): Prisma.ClientJointManagerWhereInput {
    return activeTermWhere();
  },
  select: { staffId: true, staff: { select: { name: true } } },
  orderBy: { startsOn: "asc" },
} as const;

// "Tan Wei Ming (joint: Lim Siew Hua)" for a list.
export const managerLabel = (primary: string | null | undefined, joint: { staff: { name: string } }[] = []): string | null =>
  primary || joint.length > 0 ? `${primary ?? "No primary Manager"}${joint.length > 0 ? ` (joint: ${joint.map((row) => row.staff.name).join(", ")})` : ""}` : null;

// Every Manager of the company: the primary first, then the joint Managers. Used to tell all of them.
export const managerIdsOf = (client: ClientManagers): string[] =>
  [client.managerId, ...(client.jointManagerIds ?? []), ...(client.jointManagers?.map((row) => row.staffId) ?? [])].filter((id, index, all): id is string => Boolean(id) && all.indexOf(id) === index);

// The client with `jointManagerIds` filled in from the loaded `jointManagers`, ready for a permission check.
export const withJoint = <T extends { jointManagers?: { staffId: string }[] }>(client: T) => ({
  ...client,
  jointManagerIds: client.jointManagers?.map((row) => row.staffId) ?? [],
});
