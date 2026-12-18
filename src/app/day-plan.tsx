import Link from "next/link";
import type { DayPlan as Plan } from "@/lib/home/plan-service";
import { PLAN_SHOWN, type PlanLine } from "@/lib/home/plan";

function Line({ line, number }: { line: PlanLine; number: number }) {
  return (
    <li className="flex gap-3 p-3">
      <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-bold text-gold">
        {number}
      </span>
      <div className="min-w-0">
        <Link href={line.href} className="font-semibold text-navy underline hover:text-cobalt">
          {line.text}
        </Link>
        <p className="text-xs text-navy/70">{line.why}</p>
      </div>
    </li>
  );
}

// The day's plan: the few things to do first, each with the reason it is there.
export function DayPlan({ plan }: { plan: Plan }) {
  const shown = plan.lines.slice(0, PLAN_SHOWN);
  const more = plan.lines.slice(PLAN_SHOWN);
  return (
    <section aria-label="Your plan for today" className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-navy/70">Your plan for today</h2>
      {plan.lines.length === 0 ? (
        <p className="rounded-lg border border-line bg-white p-4 text-sm text-navy">
          {plan.noWork ? "No jobs are assigned to you yet. Ask your Manager." : "Nothing is planned for you today."}
        </p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-line bg-white">
          <ol className="flex flex-col divide-y divide-line">
            {shown.map((line, index) => (
              <Line key={line.key} line={line} number={index + 1} />
            ))}
          </ol>
          {more.length > 0 && (
            <details className="border-t border-line">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-cobalt underline">Show {more.length} more</summary>
              <ol start={PLAN_SHOWN + 1} className="flex flex-col divide-y divide-line border-t border-line">
                {more.map((line, index) => (
                  <Line key={line.key} line={line} number={PLAN_SHOWN + 1 + index} />
                ))}
              </ol>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
