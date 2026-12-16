import type { ClosureStage, ClosureType } from "@/generated/prisma/enums";
import { StatusPill } from "@/components/ui";
import { closureBadgeLabel, isActiveClosure } from "@/lib/closures/stages";

// STRIKE OFF / WINDING UP beside a client's name; STRUCK OFF / DISSOLVED once finished.
export function ClosureBadge({ closure }: { closure: { type: ClosureType; stage: ClosureStage } | null | undefined }) {
  if (!closure) return null;
  return (
    <StatusPill tone={isActiveClosure(closure.stage) ? "gold" : "muted"}>{closureBadgeLabel(closure.type, closure.stage)}</StatusPill>
  );
}
