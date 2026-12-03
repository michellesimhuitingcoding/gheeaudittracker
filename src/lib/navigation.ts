import type { Role } from "@/generated/prisma/enums";
import { MANAGE_AUDIT_FIRMS } from "@/lib/audit-firms/schema";
import { clientListFilter } from "@/lib/clients/permissions";
import { hasRole } from "@/lib/permissions";
import { RECORD_LAST_DAY } from "@/lib/resignation/schema";
import { VIEW_AUDIT_LOG } from "@/lib/roles";
import { VIEW_HOURLY_RATES } from "@/lib/timecost/permissions";
import { canUseTimesheet } from "@/lib/timesheet/permissions";

export type NavKey =
  | "home"
  | "clients"
  | "jobs"
  | "calendar"
  | "dashboard"
  | "progress"
  | "team"
  | "timesheet"
  | "leave"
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
      { key: "clients", label: "Clients", href: "/clients" },
      { key: "jobs", label: "Jobs board", href: "/jobs" },
      { key: "calendar", label: "Calendar", href: "/calendar" },
    );
  }
  if (staff.role === "MANAGER") {
    items.push(
      { key: "dashboard", label: "Dashboard", href: "/dashboard" },
      { key: "progress", label: "My Progress", href: "/progress" },
      { key: "team", label: "Team Overview", href: "/team" },
    );
  }
  if (canUseTimesheet(staff.role)) items.push({ key: "timesheet", label: "Timesheet", href: "/timesheet" });
  items.push(
    { key: "leave", label: "Leave", href: "/leave" },
    { key: "notifications", label: "Notifications", href: "/notifications" },
  );
  if (hasRole(staff.role, RECORD_LAST_DAY)) items.push({ key: "staff", label: "Staff", href: "/staff" });
  if (hasRole(staff.role, VIEW_HOURLY_RATES)) items.push({ key: "rates", label: "Rates & holidays", href: "/rates" });
  if (hasRole(staff.role, MANAGE_AUDIT_FIRMS)) items.push({ key: "auditors", label: "Auditors", href: "/auditors" });
  if (hasRole(staff.role, VIEW_AUDIT_LOG)) items.push({ key: "audit", label: "Audit log", href: "/audit" });
  items.push({ key: "password", label: "Change password", href: "/account/password" });
  return items;
}
