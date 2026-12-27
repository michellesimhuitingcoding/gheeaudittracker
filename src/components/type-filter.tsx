import Link from "next/link";
import type { EntityType } from "@/generated/prisma/enums";

// Company type buttons shared by Current Allocation and Staff Capacity.
export const TYPE_FILTERS: { key: string; label: string; entityTypes: EntityType[] | null }[] = [
  { key: "", label: "All companies", entityTypes: null },
  { key: "sdn", label: "Sdn Bhd", entityTypes: ["SDN_BHD"] },
  { key: "sole", label: "Sole proprietor, partnership & association", entityTypes: ["ENTERPRISE", "PARTNERSHIP", "ASSOCIATION"] },
];

export const typeFilterOf = (value: unknown) => TYPE_FILTERS.find((option) => option.key === value) ?? TYPE_FILTERS[0];

export function TypeFilter({ active, hrefOf }: { active: string; hrefOf: (key: string) => string }) {
  return (
    <nav aria-label="Company type" className="flex flex-wrap items-center gap-2 text-sm">
      {TYPE_FILTERS.map((option) => (
        <Link key={option.key} href={hrefOf(option.key)} aria-current={option.key === active ? "true" : undefined} className={`rounded-full border px-4 py-1.5 font-medium ${option.key === active ? "border-navy bg-navy text-white" : "border-line bg-white text-navy hover:border-cobalt"}`}>
          {option.label}
        </Link>
      ))}
    </nav>
  );
}
