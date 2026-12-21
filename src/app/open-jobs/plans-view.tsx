import Link from "next/link";
import { Card, StatusPill, ViewOnly } from "@/components/ui";
import { clientPeopleOptions } from "@/lib/clients/queries";
import { rolloverPreview } from "@/lib/planning/plans";
import { type PreviewRow } from "@/lib/planning/rollover";
import { savePlanAction, withdrawPlanAction } from "./plan-actions";
import { PlanForm, WithdrawButton } from "./plan-form";

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const PAGE = 25;
const SOURCE: Record<PreviewRow["source"], string> = { PLAN: "Saved plan", CARRY_FORWARD: "Standing team carried forward", ALREADY_RECORDED: "Already recorded" };

// Next-period plans and the rollover PREVIEW. Reading only: rollover is off and records nothing.
export async function PlansView({ viewer, page, filter }: { viewer: { id: string; role: import("@/generated/prisma/enums").Role }; page: number; filter: string }) {
  const { staff, rows, canPlan } = await rolloverPreview(viewer);
  const people = await clientPeopleOptions();
  const name = (id: string | null) => (id ? (staff.get(id)?.name ?? "Unknown") : "Not decided");
  const all = rows.filter((r) => r.periodEnd);
  const shown = (filter === "decide" ? all.filter((r) => r.needsDecision) : all).slice((page - 1) * PAGE, page * PAGE);
  const decide = all.filter((r) => r.needsDecision).length;
  const planned = all.filter((r) => r.source === "PLAN").length;
  const pages = Math.max(1, Math.ceil((filter === "decide" ? decide : all.length) / PAGE));
  const href = (p: number, f = filter) => `/open-jobs?view=plans${f ? `&filter=${f}` : ""}${p > 1 ? `&page=${p}` : ""}`;
  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-lg border border-gold bg-white px-4 py-3 text-sm text-navy">
        <b>Preview only.</b> Automatic rollover is switched off. Nothing here changes a live team, job or access. A company with no saved plan would carry its standing team forward. Inactive, resigned or leaving staff are never given work; they are flagged for you to decide.
      </p>
      <p className="text-sm text-navy">
        <b>{all.length} companies</b> · {planned} with a saved plan · {all.length - planned} carry forward · <b className={decide > 0 ? "text-red-700" : ""}>{decide} need a decision</b>
        {" · "}
        {filter === "decide" ? <Link href={href(1, "")} className="text-cobalt underline">Show all</Link> : <Link href={href(1, "decide")} className="text-cobalt underline">Show only those needing a decision</Link>}
      </p>
      {!canPlan.size && <ViewOnly>No companies.</ViewOnly>}
      <Card title="Next period, company by company">
        <ul className="flex flex-col divide-y divide-line">
          {shown.map((r) => {
            const mine = canPlan.get(r.company.id) === true;
            return (
              <li key={r.company.id} className="py-3 text-sm">
                <details open={r.needsDecision}>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
                    <Link href={`/clients/${r.company.id}`} className="font-medium text-cobalt hover:underline">{r.company.name}</Link>
                    <span className="text-navy/80">Year end {dmy(r.periodEnd!)}</span>
                    <StatusPill tone={r.needsDecision ? "alert" : r.source === "PLAN" ? "cobalt" : "muted"}>{r.needsDecision ? "Needs a decision" : SOURCE[r.source]}</StatusPill>
                  </summary>
                  <div className="mt-2 flex flex-col gap-2 pl-1">
                    <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                      <div><span className="text-navy/80">Now:</span> {name(r.now.seniorId)}{r.now.assignedStaffIds.length > 0 && ` + ${r.now.assignedStaffIds.map(name).join(", ")}`}</div>
                      <div><span className="text-navy/80">Next period would be:</span> {name(r.proposed?.seniorId ?? null)}{(r.proposed?.assignedStaffIds.length ?? 0) > 0 && ` + ${r.proposed!.assignedStaffIds.map(name).join(", ")}`}</div>
                    </div>
                    {r.plan && <div className="text-xs text-navy/80">Plan saved by {r.plan.authorisedByName} on {dmy(r.plan.authorisedAt.slice(0, 10))}{r.plan.note ? ` · ${r.plan.note}` : ""}</div>}
                    {r.olderUnfinished.length > 0 && <div className="text-xs text-navy/80">Older unfinished periods ({r.olderUnfinished.map(dmy).join(", ")}) stay with their recorded team.</div>}
                    {r.flags.map((f) => (
                      <div key={f.text} className={f.blocking ? "font-medium text-red-700" : "text-xs text-gold-ink"}>{f.text}</div>
                    ))}
                    {mine && (
                      <>
                        <PlanForm action={savePlanAction.bind(null, r.company.id)} periodEnd={r.periodEnd!} seniorId={r.plan?.seniorId ?? r.company.standing.seniorId ?? ""} assignedStaffIds={r.plan?.assignedStaffIds ?? r.company.standing.assignedStaffIds} note={r.plan?.note ?? ""} seniors={people.seniors} assignable={people.assignable} />
                        {r.plan && <WithdrawButton action={withdrawPlanAction.bind(null, r.plan.id)} />}
                      </>
                    )}
                  </div>
                </details>
              </li>
            );
          })}
          {shown.length === 0 && <li className="py-3 text-sm text-navy/80">Nothing to show.</li>}
        </ul>
        {pages > 1 && (
          <div className="mt-3 flex items-center gap-3 text-sm">
            {page > 1 && <Link href={href(page - 1)} className="text-cobalt underline">Previous</Link>}
            <span>Page {page} of {pages}</span>
            {page < pages && <Link href={href(page + 1)} className="text-cobalt underline">Next</Link>}
          </div>
        )}
      </Card>
    </div>
  );
}
