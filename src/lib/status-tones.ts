import type { AuditStage, ClientStatus, PaymentStatus } from "@/generated/prisma/enums";
import type { ActivityBadge } from "@/lib/checkin/activity";

// Which status pill colour each status gets (see StatusPill in components/ui.tsx).
// cobalt: active / completed; gold: in progress / pending; alert: overdue or
// urgent; muted: inactive / not started.
export type Tone = "cobalt" | "gold" | "alert" | "muted";

export function clientStatusTone(status: ClientStatus): Tone {
  return status === "ACTIVE" ? "cobalt" : "muted";
}

const PAYMENT_TONES: Record<PaymentStatus, Tone> = {
  PAID: "cobalt",
  PARTIAL: "gold",
  UNPAID: "alert",
  NOT_INVOICED: "muted",
};

export function paymentTone(status: PaymentStatus): Tone {
  return PAYMENT_TONES[status];
}

// Not started is muted, the last stage (Finalisation) counts as done, and
// everything in between is work in progress or review.
export function stageTone(stage: AuditStage | null): Tone {
  if (stage === null) return "muted";
  return stage === "FINALISATION" || stage === "DESPATCH" ? "cobalt" : "gold";
}

const ACTIVITY_TONES: Record<ActivityBadge, Tone> = { green: "cobalt", yellow: "gold", red: "alert" };

export function activityTone(badge: ActivityBadge): Tone {
  return ACTIVITY_TONES[badge];
}
