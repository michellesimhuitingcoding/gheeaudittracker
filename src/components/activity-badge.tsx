import { StatusPill } from "@/components/ui";
import { type ActivityAlert, activityAlert, activityBadge, daysSince } from "@/lib/checkin/activity";
import { activityTone } from "@/lib/status-tones";

const ALERT_LABELS: Record<ActivityAlert, string> = {
  MANAGER: "Manager alert",
  PARTNER: "Partner alert",
};

// WORKFLOW.md §8: days since the last activity on a job.
export function ActivityBadge({ lastActivity, now = new Date() }: { lastActivity: Date; now?: Date }) {
  const days = daysSince(lastActivity, now);
  const badge = activityBadge(days);
  const alert = activityAlert(days);
  const text = days === 0 ? "Active today" : `${days} day${days === 1 ? "" : "s"} since update`;

  if (!badge) return <span className="text-xs text-navy/80">{text}</span>;
  return (
    <StatusPill tone={activityTone(badge)}>
      {text}
      {alert && ` · ${ALERT_LABELS[alert]}`}
    </StatusPill>
  );
}
