import Link from "next/link";
import { formatDateTime } from "@/lib/format";
import { notificationHref } from "@/lib/notifications/rules";
import { openNotifications } from "@/lib/notifications/service";
import { openResetRequests } from "@/lib/password-reset/service";
import type { Role } from "@/generated/prisma/enums";

const SHOWN = 6;

// The alerts that need this person, newest first, with a way to the rest.
export async function HomeAlerts({ viewer }: { viewer: { id: string; role: Role } }) {
  const [groups, updateGroups, resets] = await Promise.all([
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

  return (
    <section aria-label="Alerts" className="flex flex-col gap-3">
      <div className="flex justify-end">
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
            <span className="whitespace-nowrap text-xs text-navy/80">{formatDateTime(item.createdAt)}</span>
          </li>
        ))}
        {items.length === 0 && resets.length === 0 && <li className="p-3 text-navy/80">Nothing needs your attention.</li>}
      </ul>
      {updates.length > 0 && (
        <>
          <h3 className="text-sm font-semibold uppercase tracking-wider text-navy/80">Notes and stage moves</h3>
          <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-white text-sm">
            {updates.slice(0, SHOWN).map((item) => (
              <li key={item.id} className="flex items-baseline justify-between gap-4 p-3">
                <Link href={notificationHref(item)} className="text-navy hover:underline">
                  <span className="font-semibold">{item.clientName}</span> · {item.message}
                </Link>
                <span className="whitespace-nowrap text-xs text-navy/80">{formatDateTime(item.createdAt)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
