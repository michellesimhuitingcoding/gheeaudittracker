// Kept apart from navigation.ts so the client-side sidebar can use it without pulling in server code.
export type NavGroup = "clients" | "work" | "monitor" | "admin";

export const NAV_GROUP_LABELS: Record<NavGroup, string> = {
  clients: "Clients",
  work: "Work",
  monitor: "Monitor",
  admin: "Admin",
};
