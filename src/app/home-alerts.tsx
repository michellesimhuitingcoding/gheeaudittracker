import Link from "next/link";
import { formatDateTime } from "@/lib/format";
import { notificationHref } from "@/lib/notifications/rules";
import { openCounts, openNotifications } from "@/lib/notifications/service";
import { openResetRequests } from "@/lib/password-reset/service";
import type { Role } from "@/generated/prisma/enums";

const SHOWN = 6;

// The alerts that need this person, newest first, with a way to the rest.
export async function HomeAlerts({ viewer }: { viewer: { id: string; role: Role } }) {
  const [counts, groups, updateGroups, resets] = await Promise.all([
    openCounts(viewer.id),
    openNotifications(viewer.id, "ACTION_REQUIRED"),
    openNotifications(viewer.id, "FYI"),
    openResetRequests(viewer.role),
  ]);
  const items = groups
    .flatMap((group) => group.items.map((item) => ({ ...item, clientName: group.clientName })))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const updates = updateGroups
    .flatMap((group) => group.items.map((item) => ({ ...item, clientName: group.clientName })))
    .filter((item) => item.kind === "NOTE_ADDED" || item.kind === "STAGE_CHANGED")
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const action = counts.ACTION_REQUIRED + resets.length;

  return (
    <section aria-label="Alerts" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-navy/70">
          Alerts: action required ({action}) · new updates ({counts.FYI})
        </h2>
        <Link href="/notifications" className="text-sm font-medium text-cobalt underline">
          View all
        </Link>
      </div>
      <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-white text-sm">
        {resets.length > 0 && (
          <li className="p-3">
            <Link href="/notifications" className="font-medium text-navy underline">
              {resets.length} password reset {resets.length === 1 ? "request" : "requests"}
            </Link>
          </li>
        )}
        {items.slice(0, SHOWN).map((item) => (
          <li key={item.id} className="flex items-baseline justify-between gap-4 p-3">
            <Link
              href={notificationHref(item)}
              className="text-navy hover:underline"
            >
              <span className="font-semibold">{item.clientName}</span> · {item.message}
            </Link>
            <span className="whitespace-nowrap text-xs text-navy/60">{formatDateTime(item.createdAt)}</span>
          </li>
        ))}
        {items.length === 0 && resets.length === 0 && <li className="p-3 text-navy/70">Nothing needs your attention.</li>}
      </ul>
      {updates.length > 0 && (
        <>
          <h3 className="text-sm font-semibold uppercase tracking-wider text-navy/70">Notes and stage moves</h3>
          <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-white text-sm">
            {updates.slice(0, SHOWN).map((item) => (
              <li key={item.id} className="flex items-baseline justify-between gap-4 p-3">
                <Link href={notificationHref(item)} className="text-navy hover:underline">
                  <span className="font-semibold">{item.clientName}</span> · {item.message}
                </Link>
                <span className="whitespace-nowrap text-xs text-navy/60">{formatDateTime(item.createdAt)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
