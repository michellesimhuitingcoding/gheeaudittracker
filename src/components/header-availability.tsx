import { StatusPill } from "@/components/ui";
import { availability } from "@/lib/away/status";
import { requireStaff } from "@/lib/current-staff";

// The signed-in person's own status.
export async function HeaderAvailability() {
  const { away, period } = availability(await requireStaff());
  return (
    <span className="hidden sm:inline" title={period ?? undefined}>
      <StatusPill tone={away ? "gold" : "cobalt"}>{away ? "Away" : "Available"}</StatusPill>
    </span>
  );
}
