import Link from "next/link";
import type { Role } from "@/generated/prisma/enums";
import { primaryButtonClass } from "@/components/ui";
import { todayInMyt } from "@/lib/format";
import { missingTimesheetDays } from "@/lib/timesheet/reminder";

const dayName = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const label = (date: string) => dayName.format(new Date(`${date}T00:00:00Z`));
const href = (date: string) => `/timesheet?date=${date}#log-entry`;

// Shown only while a recent working day has nothing on the person's timesheet.
export async function TimesheetReminder({ viewer }: { viewer: { id: string; role: Role } }) {
  const missing = await missingTimesheetDays(viewer);
  if (missing.length === 0) return null;
  const today = todayInMyt();
  const todayMissing = missing[0] === today;
  const earlier = todayMissing ? missing.slice(1) : missing;

  return (
    <section aria-label="Timesheet reminder" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-white px-4 py-2.5">
      <div className="flex flex-col gap-1 text-sm text-navy">
        <h2 className="font-medium">{todayMissing ? "Your timesheet for today is not filled in." : "Your timesheet has days not filled in."}</h2>
        {earlier.length > 0 && (
          <p>
            {todayMissing ? "Also missing: " : "Missing: "}
            {earlier.map((date, index) => (
              <span key={date}>
                {index > 0 && ", "}
                <Link href={href(date)} className="font-medium text-cobalt underline">
                  {label(date)}
                </Link>
              </span>
            ))}
          </p>
        )}
      </div>
      <Link href={href(missing[0])} className={primaryButtonClass}>
        Log time
      </Link>
    </section>
  );
}
