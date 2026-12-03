import { SideNav } from "@/components/side-nav";
import { requireStaff } from "@/lib/current-staff";
import { navItemsFor } from "@/lib/navigation";
import { ROLE_LABELS } from "@/lib/roles";

export async function AppNav() {
  const staff = await requireStaff();
  return <SideNav items={navItemsFor(staff)} user={{ name: staff.name, roleLabel: ROLE_LABELS[staff.role] }} />;
}
