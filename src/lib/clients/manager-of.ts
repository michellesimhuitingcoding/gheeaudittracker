import type { Prisma } from "@/generated/prisma/client";

// Kept apart from the rest so permission code can use it without importing the database.

// What a permission check needs to know about the Managers of a company.
export type ClientManagers = { managerId: string | null; jointManagerIds?: string[]; jointManagers?: { staffId: string }[] };

// Whether this person is the primary or a joint Manager of the company. A permission check that is about "the
// client's Manager" uses this, so a joint Manager is covered wherever the check has been given the joint Managers.
export const isManagerOf = (staffId: string, client: ClientManagers): boolean =>
  client.managerId === staffId || (client.jointManagerIds?.includes(staffId) ?? false) || (client.jointManagers?.some((row) => row.staffId === staffId) ?? false);

// For a query: the clients this person is primary or joint Manager of, today.
export const managedBy = (staffId: string): Prisma.ClientWhereInput => ({
  OR: [{ managerId: staffId }, { jointManagers: { some: { staffId, endsOn: null } } }],
});

// Added to a client query so its current joint Managers are loaded with it.
export const JOINT_NOW = { where: { endsOn: null }, select: { staffId: true } } as const;

// Every Manager of the company: the primary first, then the joint Managers. Used to tell all of them.
export const managerIdsOf = (client: ClientManagers): string[] =>
  [client.managerId, ...(client.jointManagerIds ?? []), ...(client.jointManagers?.map((row) => row.staffId) ?? [])].filter((id, index, all): id is string => Boolean(id) && all.indexOf(id) === index);

// The client with `jointManagerIds` filled in from the loaded `jointManagers`, ready for a permission check.
export const withJoint = <T extends { jointManagers?: { staffId: string }[] }>(client: T) => ({
  ...client,
  jointManagerIds: client.jointManagers?.map((row) => row.staffId) ?? [],
});
