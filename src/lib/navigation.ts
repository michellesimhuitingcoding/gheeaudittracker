import type { Role } from "@/generated/prisma/enums";
import { MANAGE_BACKUPS } from "@/lib/backup/permissions";
import { MANAGE_SETTINGS } from "@/lib/settings/schema";
import { MANAGE_AUDIT_FIRMS } from "@/lib/audit-firms/schema";
import { VIEW_STAFF_DIRECTORY } from "@/lib/away/schema";
import { clientListFilter } from "@/lib/clients/permissions";
import { canViewMonitor } from "@/lib/monitor/monitor";
import { canViewBilling } from "@/lib/timesheet/lock";
import { canViewClosures } from "@/lib/closures/permissions";
import { canViewWorkload } from "@/lib/workload/workload";
import { hasRole } from "@/lib/permissions";
import { isManagerRole } from "@/lib/roles";
import { VIEW_HOURLY_RATES } from "@/lib/timecost/permissions";
import { canUseTimesheet } from "@/lib/timesheet/permissions";
import { canViewOthersTimesheets } from "@/lib/timesheet/visibility";

export type NavKey =
  | "home"
  | "clients"
  | "planning"
  | "jobs"
  | "closures"
  | "monitor"
  | "billing"
  | "calendar"
  | "dashboard"
  | "timesheet"
  | "notifications"
  | "staff"
  | "rates"
  | "auditors"
  | "audit"
  | "dataQuality"
  | "backup"
  | "settings"
  | "password";

import type { NavGroup } from "@/lib/nav-groups";

const GROUP_ORDER: readonly (NavGroup | undefined)[] = [undefined, "clients", "work", "monitor", "admin"];

// Home has no group and stays at the top.
export type NavItem = { key: NavKey; label: string; href: string; group?: NavGroup; count?: number };

const GROUP_OF: Record<NavKey, NavGroup | undefined> = {
  home: undefined,
  clients: "clients",
  closures: "clients",
  planning: "work",
  jobs: "work",
  calendar: "work",
  timesheet: "work",
  notifications: "work",
  monitor: "monitor",
  billing: "monitor",
  dashboard: "monitor",
  staff: "admin",
  rates: "admin",
  auditors: "admin",
  audit: "admin",
  dataQuality: "admin",
  backup: "admin",
  settings: "admin",
  password: "admin",
};

export type PlanningTab = { key: "planning" | "allocation" | "capacity"; label: string; href: string };

// The three tabs under "Job Planning & Allocation". Job Planning (the old Open jobs page)
// is for the Manager grades, the Master Admin and Partners (read-only for the last two). The other two follow the old
// Job Allocation Listing permission. Showing a tab grants nothing: each page checks again.
export function planningTabsFor(role: Role): PlanningTab[] {
  const tabs: PlanningTab[] = [];
  if (isManagerRole(role) || role === "MASTER_ADMIN" || role === "PARTNER") tabs.push({ key: "planning", label: "Job Planning", href: "/open-jobs" });
  if (canViewWorkload(role)) {
    tabs.push({ key: "allocation", label: "Current Allocation", href: "/workload" });
    tabs.push({ key: "capacity", label: "Staff Capacity", href: "/planning/capacity" });
  }
  return tabs;
}

// Menu links for a staff member. Showing a link grants nothing: every page
// still checks permissions on the server.
export function navItemsFor(staff: { id: string; role: Role }): NavItem[] {
  const items: NavItem[] = [{ key: "home", label: "Home", href: "/" }];
  if (clientListFilter(staff)) {
    items.push(
      // A Manager must open a job before anyone can be assigned, so it comes first.
      { key: "clients", label: "Master Listing", href: "/clients" },
      { key: "jobs", label: "Jobs", href: "/jobs" },
      { key: "calendar", label: "Calendar", href: "/calendar" },
    );
  }
  if (canViewMonitor(staff.role)) items.push({ key: "monitor", label: "Portfolio monitor", href: "/monitor" });
  if (canViewBilling(staff.role)) items.push({ key: "billing", label: "Budget & billing", href: "/billing" });
  // One menu item for planning, allocation and capacity. Its first tab depends on the role.
  const tabs = planningTabsFor(staff.role);
  if (tabs.length > 0) {
    const planningItem: NavItem = { key: "planning", label: "Job Planning", href: tabs[0].href };
    const at = items.findIndex((i) => i.key === "clients");
    items.splice(at >= 0 ? at : 1, 0, planningItem);
  }
  if (canViewClosures(staff.role)) items.push({ key: "closures", label: "Strike off & winding up", href: "/closures" });
  // Only people who keep a timesheet, or may read others', see the link.
  if (canUseTimesheet(staff.role) || canViewOthersTimesheets(staff.role)) {
    items.push({ key: "timesheet", label: "Timesheet", href: "/timesheet" });
  }
  if (hasRole(staff.role, VIEW_STAFF_DIRECTORY)) items.push({ key: "staff", label: "Staff", href: "/staff" });
  if (hasRole(staff.role, VIEW_HOURLY_RATES)) items.push({ key: "rates", label: "Rates & holidays", href: "/rates" });
  if (hasRole(staff.role, MANAGE_AUDIT_FIRMS)) items.push({ key: "auditors", label: "Auditors", href: "/auditors" });
  items.push({ key: "audit", label: "Audit log", href: "/audit" });
  // Inline role check: this file must not import the database.
  if (["MASTER_ADMIN", "ADMIN", "AUDIT_ADMINISTRATIVE", "AUDIT_ADMIN_ASSISTANT"].includes(staff.role)) items.push({ key: "dataQuality", label: "Data check", href: "/data-quality" });
  if (hasRole(staff.role, MANAGE_BACKUPS)) items.push({ key: "backup", label: "Backup", href: "/backup" });
  if (hasRole(staff.role, MANAGE_SETTINGS)) items.push({ key: "settings", label: "Settings", href: "/settings" });
  if (staff.role === "MASTER_ADMIN") items.push({ key: "password", label: "Change password", href: "/account/password" });
  // Group the links under headings, keeping each group's order.
  return GROUP_ORDER.flatMap((group) =>
    items.filter((item) => GROUP_OF[item.key] === group).map((item) => ({ ...item, group })),
  );
}
