import { SideNav } from "@/components/side-nav";
import { requireStaff } from "@/lib/current-staff";
import { urgentCount } from "@/lib/jobs/to-open";
import { canUseOpenJobs, toOpenFor } from "@/lib/jobs/to-open-service";
import { navItemsFor } from "@/lib/navigation";
import { ROLE_LABELS } from "@/lib/roles";

export async function AppNav() {
  const staff = await requireStaff();
  // The Manager's menu counts the jobs waiting to be opened.
  const waiting = canUseOpenJobs(staff.role) ? urgentCount((await toOpenFor(staff.id)).rows) : 0;
  const items = navItemsFor(staff).map((item) => (item.key === "openJobs" && waiting > 0 ? { ...item, count: waiting } : item));
  return <SideNav items={items} user={{ name: staff.name, roleLabel: ROLE_LABELS[staff.role] }} />;
}
