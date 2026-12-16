import Link from "next/link";
import { clientListFilter } from "@/lib/clients/permissions";
import { requireStaff } from "@/lib/current-staff";
import { canViewWorkload } from "@/lib/workload/workload";

// Audit and tax jobs share one menu item, "Jobs". These tabs switch between the two views.
// Only people who may see both get the tabs.
export async function JobsTabs({ active }: { active: "audit" | "tax" }) {
  const viewer = await requireStaff();
  if (!clientListFilter(viewer, {}) || !canViewWorkload(viewer.role)) return null;
  const tabs = [
    { key: "audit", label: "Audit jobs", href: "/jobs" },
    { key: "tax", label: "Tax jobs", href: "/tax-jobs" },
  ] as const;
  return (
    <nav aria-label="Job type" className="flex gap-2 text-sm">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === active ? "page" : undefined}
          className={`rounded-full border px-4 py-1.5 font-medium ${
            tab.key === active ? "border-navy bg-navy text-white" : "border-line bg-white text-navy hover:border-cobalt"
          }`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
