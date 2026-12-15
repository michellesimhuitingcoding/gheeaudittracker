import { StatusPill } from "@/components/ui";
import type { Availability } from "@/lib/away/status";

export function AvailabilityBadge({ away, period }: Availability) {
  if (away)
    return (
      <StatusPill tone="gold" wrap>
        AWAY ({period})
      </StatusPill>
    );
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <StatusPill tone="cobalt">Available</StatusPill>
      {period && <span className="text-xs text-navy/60">Away {period}</span>}
    </span>
  );
}
