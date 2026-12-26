import Link from "next/link";
import type { DayPlan as Plan } from "@/lib/home/plan-service";
import { PLAN_SHOWN, type PlanLine } from "@/lib/home/plan";

function Line({ line, number }: { line: PlanLine; number: number }) {
  return (
    <li className="flex flex-wrap items-center gap-3 p-4">
      <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy text-base font-bold text-gold">
        {number}
      </span>
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-base font-semibold text-navy">{line.text}</p>
        <p className="text-sm text-navy/80">{line.why}</p>
      </div>
      <Link href={line.href} className="rounded-lg bg-navy px-5 py-2.5 text-sm font-semibold text-gold hover:bg-cobalt hover:text-white">
        {line.action}
      </Link>
    </li>
  );
}

// The day's plan: the few things to do first, each with the reason it is there.
export function DayPlan({ plan }: { plan: Plan }) {
  const shown = plan.lines.slice(0, PLAN_SHOWN);
  const more = plan.lines.slice(PLAN_SHOWN);
  return (
    <section aria-label="Your plan for today" className="flex flex-col gap-3">
      <h2 className="text-lg font-bold text-navy">Your plan for today</h2>
      {plan.lines.length === 0 ? (
        <p className="rounded-xl border-2 border-dashed border-gold bg-white p-6 text-center text-base font-medium text-navy">
          {plan.noWork ? "No jobs are assigned to you yet. Ask your Manager." : plan.extensions.length > 0 ? "Nothing else is waiting. Please decide the extension requests above." : "All clear. Nothing is waiting on you today. Go and get a coffee."}
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line bg-white shadow-sm">
          <ol className="flex flex-col divide-y divide-line">
            {shown.map((line, index) => (
              <Line key={line.key} line={line} number={index + 1} />
            ))}
          </ol>
          {more.length > 0 && (
            <details className="border-t border-line">
              <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-cobalt hover:bg-alabaster">Show {more.length} more</summary>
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
