import Link from "next/link";
import type { Role } from "@/generated/prisma/enums";
import { requireStaff } from "@/lib/current-staff";
import { type PlanningTab, planningTabsFor } from "@/lib/navigation";

// The three tabs of "Job Planning & Allocation". Tabs the role may not use are not shown.
export function PlanningTabs({ role, active }: { role: Role; active: PlanningTab["key"] }) {
  const tabs = planningTabsFor(role);
  if (tabs.length < 2) return null;
  return (
    <nav aria-label="Job Planning & Allocation" className="mb-4 flex flex-wrap gap-1 border-b border-line">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={`-mb-px rounded-t-md border px-4 py-2 text-sm font-medium ${t.key === active ? "border-line border-b-white bg-white text-navy" : "border-transparent text-navy/70 hover:text-cobalt"}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

// Reads the signed-in role itself, so a page only has to name its own tab.
export async function PlanningTabsBar({ active }: { active: PlanningTab["key"] }) {
  const staff = await requireStaff();
  return <PlanningTabs role={staff.role} active={active} />;
}
