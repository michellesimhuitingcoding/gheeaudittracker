import type { Role } from "@/generated/prisma/enums";
import { MANAGE_AUDIT_FIRMS } from "@/lib/audit-firms/schema";
import { VIEW_STAFF_DIRECTORY } from "@/lib/away/schema";
import { clientListFilter } from "@/lib/clients/permissions";
import { canViewMonitor } from "@/lib/monitor/monitor";
import { canViewClosures } from "@/lib/closures/permissions";
import { canViewWorkload } from "@/lib/workload/workload";
import { hasRole } from "@/lib/permissions";
import { VIEW_AUDIT_LOG, isLeadershipRole } from "@/lib/roles";
import { VIEW_HOURLY_RATES } from "@/lib/timecost/permissions";
import { canUseTimesheet } from "@/lib/timesheet/permissions";
import { canViewOthersTimesheets } from "@/lib/timesheet/visibility";

export type NavKey =
  | "home"
  | "clients"
  | "jobs"
  | "workload"
  | "taxjobs"
  | "closures"
  | "monitor"
  | "calendar"
  | "dashboard"
  | "progress"
  | "team"
  | "timesheet"
  | "notifications"
  | "staff"
  | "rates"
  | "auditors"
  | "audit"
  | "password";

export type NavItem = { key: NavKey; label: string; href: string };

// Menu links for a staff member. Showing a link grants nothing: every page
// still checks permissions on the server.
export function navItemsFor(staff: { id: string; role: Role }): NavItem[] {
  const items: NavItem[] = [{ key: "home", label: "Home", href: "/" }];
  if (clientListFilter(staff)) {
    items.push(
      { key: "clients", label: "Master Listing", href: "/clients" },
      { key: "jobs", label: "Jobs board", href: "/jobs" },
      { key: "calendar", label: "Calendar", href: "/calendar" },
    );
  }
  if (canViewMonitor(staff.role)) items.push({ key: "monitor", label: "Portfolio monitor", href: "/monitor" });
  if (canViewWorkload(staff.role)) {
    items.push(
      { key: "workload", label: "Active Portfolio", href: "/workload" },
      { key: "taxjobs", label: "Tax jobs", href: "/tax-jobs" },
    );
  }
  if (canViewClosures(staff.role)) items.push({ key: "closures", label: "Strike off & winding up", href: "/closures" });
  if (isLeadershipRole(staff.role)) {
    items.push(
      { key: "dashboard", label: "Dashboard", href: "/dashboard" },
      { key: "progress", label: "My Progress", href: "/progress" },
      { key: "team", label: "Team Overview", href: "/team" },
    );
  }
  // Only people who keep a timesheet, or may read others', see the link.
  if (canUseTimesheet(staff.role) || canViewOthersTimesheets(staff.role)) {
    items.push({ key: "timesheet", label: "Timesheet", href: "/timesheet" });
  }
  items.push({ key: "notifications", label: "Notifications", href: "/notifications" });
  if (hasRole(staff.role, VIEW_STAFF_DIRECTORY)) items.push({ key: "staff", label: "Staff", href: "/staff" });
  if (hasRole(staff.role, VIEW_HOURLY_RATES)) items.push({ key: "rates", label: "Rates & holidays", href: "/rates" });
  if (hasRole(staff.role, MANAGE_AUDIT_FIRMS)) items.push({ key: "auditors", label: "Auditors", href: "/auditors" });
  if (hasRole(staff.role, VIEW_AUDIT_LOG)) items.push({ key: "audit", label: "Audit log", href: "/audit" });
  items.push({ key: "password", label: "Change password", href: "/account/password" });
  return items;
}
