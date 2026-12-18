import Link from "next/link";
import type { Role } from "@/generated/prisma/enums";
import { navItemsFor, type NavKey } from "@/lib/navigation";

const hourInMyt = (now: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuala_Lumpur", hour: "numeric", hour12: false }).format(now)) % 24;
const dateLabel = (now: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuala_Lumpur", weekday: "long", day: "numeric", month: "long" }).format(now);

export const greeting = (hour: number) => (hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");

// One friendly sentence about the day.
export function dayLine(todo: number): string {
  if (todo === 0) return "All clear today.";
  if (todo === 1) return "One thing to do first.";
  return `${todo} things to do first.`;
}

// The buttons people use most. Only the ones the person's menu already allows.
const QUICK: { key: NavKey; label: string; href?: string }[] = [
  { key: "timesheet", label: "Log my time", href: "/timesheet#log-entry" },
  { key: "openJobs", label: "Open jobs" },
  { key: "jobs", label: "Jobs board" },
  { key: "clients", label: "Master Listing" },
  { key: "calendar", label: "Calendar" },
];

export function HomeHeader({ viewer, todo, now = new Date() }: { viewer: { id: string; role: Role; name: string }; todo: number; now?: Date }) {
  const items = navItemsFor(viewer);
  const buttons = QUICK.flatMap((entry) => {
    const item = items.find((candidate) => candidate.key === entry.key);
    return item ? [{ label: entry.label, href: entry.href ?? item.href, count: item.count }] : [];
  }).slice(0, 4);

  return (
    <section aria-label="Welcome" className="flex flex-col gap-4">
      <div>
        <h2 className="text-2xl font-bold text-navy">
          {greeting(hourInMyt(now))}, {viewer.name.split(" ")[0]}
        </h2>
        <p className="text-base text-navy/75">
          {dateLabel(now)} · {dayLine(todo)}
        </p>
      </div>
      {buttons.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {buttons.map((button) => (
            <Link
              key={button.label}
              href={button.href}
              className="relative flex min-h-14 items-center justify-center rounded-xl border-2 border-line bg-white px-3 py-3 text-center text-sm font-semibold text-navy shadow-sm hover:border-gold hover:bg-alabaster"
            >
              {button.label}
              {button.count ? (
                <span className="absolute -right-2 -top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-navy px-1.5 text-xs font-bold text-gold">{button.count}</span>
              ) : null}
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
