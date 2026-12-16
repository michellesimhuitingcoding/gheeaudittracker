import Link from "next/link";
import type { Role } from "@/generated/prisma/enums";
import { dismissBriefingAction } from "@/app/briefing-actions";
import { briefingFor, briefingLines } from "@/lib/notifications/briefing";

// Shown on the Home page the first time each day, until dismissed.
export async function MorningBriefing({ viewer }: { viewer: { id: string; role: Role } }) {
  const briefing = await briefingFor(viewer);
  if (!briefing) return null;
  return (
    <section aria-label="Morning briefing" className="overflow-hidden rounded-lg border border-l-4 border-line border-l-gold bg-white">
      <div className="flex items-center justify-between gap-3 bg-navy px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white">
        <span>Morning briefing</span>
        <form action={dismissBriefingAction}>
          <button type="submit" aria-label="Dismiss the morning briefing" className="text-lg leading-none hover:text-gold">
            ×
          </button>
        </form>
      </div>
      <div className="flex flex-col gap-3 p-4 text-sm text-navy">
        <ul className="flex flex-col gap-1">
          {briefingLines(briefing).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Link href="/notifications" className="rounded-md bg-cobalt px-4 py-1.5 font-semibold text-white hover:bg-navy">
            Open notifications
          </Link>
          {briefing.revisions.count > 0 && (
            <Link
              href={briefing.revisions.jobId ? `/tax-jobs/${briefing.revisions.jobId}` : "/tax-jobs"}
              className="rounded-md border border-cobalt px-4 py-1.5 font-semibold text-cobalt hover:bg-alabaster"
            >
              Open CP204 reminders
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
