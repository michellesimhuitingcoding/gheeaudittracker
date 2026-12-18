import { StatusPill } from "@/components/ui";
import { availability } from "@/lib/away/status";
import { requireStaff } from "@/lib/current-staff";

// The signed-in person's own status, shown only while they are away. Being available is the normal
// state and needs no label.
export async function HeaderAvailability() {
  const { away, period } = availability(await requireStaff());
  if (!away) return null;
  return (
    <span className="hidden sm:inline" title={period ?? undefined}>
      <StatusPill tone="gold">Away</StatusPill>
    </span>
  );
}
