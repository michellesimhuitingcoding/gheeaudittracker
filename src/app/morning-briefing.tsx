import Link from "next/link";
import type { Role } from "@/generated/prisma/enums";
import { dismissBriefingAction } from "@/app/briefing-actions";
import { briefingFor, briefingLines } from "@/lib/notifications/briefing";

// Shown on the Home page the first time each day, until dismissed.
export async function MorningBriefing({ viewer }: { viewer: { id: string; role: Role } }) {
  const briefing = await briefingFor(viewer);
  if (!briefing) return null;
  const lines = briefingLines(briefing).filter((line) => !line.startsWith("Notice: "));
  return (
    <section aria-label="Morning briefing" className="flex items-start justify-between gap-3 rounded-lg border border-line bg-white px-4 py-2.5 text-sm text-navy">
      <p className="min-w-0">
        <span className="font-semibold">Briefing: </span>
        {lines.join(" ")}
        {briefing.revisions.count > 0 && (
          <>
            {" "}
            <Link href={briefing.revisions.jobId ? `/tax-jobs/${briefing.revisions.jobId}` : "/tax-jobs"} className="font-semibold text-cobalt underline">
              Open CP204 reminders
            </Link>
          </>
        )}
      </p>
      <form action={dismissBriefingAction}>
        <button type="submit" aria-label="Dismiss the morning briefing" className="text-lg leading-none text-navy/60 hover:text-navy">
          ×
        </button>
      </form>
    </section>
  );
}
