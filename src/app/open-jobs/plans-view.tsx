import Link from "next/link";
import type { Role } from "@/generated/prisma/enums";
import { Card, StatusPill, ViewOnly } from "@/components/ui";
import { clientPeopleOptions } from "@/lib/clients/queries";
import { rolloverPreview } from "@/lib/planning/plans";
import { replacementFor, withdrawalEffect, type Bucket, type PreviewRow } from "@/lib/planning/rollover";
import { rolloverStatus } from "@/lib/planning/run";
import { markPlanReadyAction, runRolloverAction, savePlanAction, suppressRolloverAction, withdrawPlanAction } from "./plan-actions";
import { PlanForm, SimpleAction, WithdrawButton } from "./plan-form";

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const PAGE = 25;
const SOURCE: Record<PreviewRow["source"], string> = { PLAN: "Ready plan", DRAFT_PLAN: "Draft plan", CARRY_FORWARD: "Standing team carried forward", REVIEW_ONLY: "Review only" };

export const BUCKETS: { key: Bucket; label: string; hint: string }[] = [
  { key: "FUTURE", label: "Future planning", hint: "Year ends from today up to the planning horizon. Plan the team ahead." },
  { key: "CURRENT", label: "Current: not yet opened", hint: "Year ended in the last 12 months and the jobs are not opened. Open them from Jobs to open." },
  { key: "HISTORICAL", label: "Older unopened (review)", hint: "Year ended 12 to 36 months ago and still unopened. For review only: nothing is planned or opened automatically." },
  { key: "EXCEPTION", label: "Historical exceptions", hint: "Known unopened periods from more than 36 months ago, kept so nothing recorded is lost. For review only: nothing is invented, planned or opened automatically." },
];
const SERVICE: Record<string, string> = { AUDIT: "Audit", TAX: "Tax return" };
export type PlanFilters = { bucket: Bucket; yearEnd: string; status: string; page: number };

const href = (f: PlanFilters, over: Partial<PlanFilters> = {}) => {
  const n = { ...f, ...over };
  const q = new URLSearchParams({ view: "plans", bucket: n.bucket });
  if (n.yearEnd) q.set("ye", n.yearEnd);
  if (n.status) q.set("status", n.status);
  if (n.page > 1) q.set("page", String(n.page));
  return `/open-jobs?${q.toString()}`;
};

// Next-period plans and the rollover PREVIEW. Reading only: rollover is off and records nothing.
export async function PlansView({ viewer, filters }: { viewer: { id: string; role: Role }; filters: PlanFilters }) {
  const { staff, rows, canPlan, unusable, horizon } = await rolloverPreview(viewer);
  const status = await rolloverStatus();
  const people = await clientPeopleOptions();
  const name = (id: string | null) => (id ? (staff.get(id)?.name ?? "Unknown") : "Not decided");
  const inBucket = rows.filter((r) => r.bucket === filters.bucket);
  const yearEnds = [...new Set(inBucket.map((r) => r.periodEnd))].sort();
  const matches = inBucket.filter((r) => (!filters.yearEnd || r.periodEnd === filters.yearEnd) && (filters.status === "decide" ? r.needsDecision : filters.status === "plan" ? r.source === "PLAN" || r.source === "DRAFT_PLAN" : filters.status === "carry" ? r.source === "CARRY_FORWARD" : true));
  const pages = Math.max(1, Math.ceil(matches.length / PAGE));
  const page = Math.min(filters.page, pages);
  const shown = matches.slice((page - 1) * PAGE, page * PAGE);
  const count = (b: Bucket) => rows.filter((r) => r.bucket === b);
  const decide = inBucket.filter((r) => r.needsDecision).length;
  const planned = inBucket.filter((r) => r.source === "PLAN" || r.source === "DRAFT_PLAN").length;
  const review = (b: Bucket) => b === "HISTORICAL" || b === "EXCEPTION";
  const here = BUCKETS.find((b) => b.key === filters.bucket)!;
  const f = { ...filters, page };
  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-lg border border-gold bg-white px-4 py-3 text-sm text-navy">
        <b>Preview only.</b> Automatic rollover is switched off. Nothing here changes a live team, job or access. A company with no saved plan would carry its standing team forward. Inactive, resigned or leaving staff are never given work; they are flagged for you to decide. Planning looks ahead {horizon} months (set in Settings).
      </p>

      <nav aria-label="Planning groups" className="flex flex-wrap gap-2 text-sm">
        {BUCKETS.map((b) => (
          <Link key={b.key} href={href(f, { bucket: b.key, yearEnd: "", status: "", page: 1 })} aria-current={b.key === filters.bucket ? "page" : undefined} className={`rounded-md border px-3 py-1.5 ${b.key === filters.bucket ? "border-cobalt bg-cobalt text-white" : "border-line bg-white text-navy hover:border-cobalt"}`}>
            {b.label} ({count(b.key).length}
            {count(b.key).some((r) => r.needsDecision) && !review(b.key) ? ` · ${count(b.key).filter((r) => r.needsDecision).length} to decide` : ""})
          </Link>
        ))}
      </nav>
      <p className="text-sm text-navy/80">{here.hint}</p>

      <form method="get" action="/open-jobs" className="flex flex-wrap items-end gap-3 text-sm">
        <input type="hidden" name="view" value="plans" />
        <input type="hidden" name="bucket" value={filters.bucket} />
        <label className="flex flex-col gap-1 text-navy">
          Year end
          <select name="ye" defaultValue={filters.yearEnd} className="rounded-md border border-line bg-white px-2 py-1.5">
            <option value="">All year ends</option>
            {yearEnds.map((end) => (
              <option key={end} value={end}>
                {dmy(end)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-navy">
          Status
          <select name="status" defaultValue={filters.status} className="rounded-md border border-line bg-white px-2 py-1.5">
            <option value="">All</option>
            <option value="decide">Needs a decision</option>
            <option value="plan">Has a saved plan</option>
            <option value="carry">Standing team carried forward</option>
          </select>
        </label>
        <button type="submit" className="rounded-md border border-navy px-3 py-1.5 text-navy">Apply</button>
        <Link href={href(f, { yearEnd: "", status: "", page: 1 })} className="py-1.5 text-navy/80 underline">Reset</Link>
      </form>

      <p className="text-sm text-navy">
        <b>{matches.length} {matches.length === 1 ? "company period" : "company periods"}</b> shown · {planned} with a saved plan in this group · <b className={decide > 0 ? "text-red-700" : ""}>{decide} need a decision</b>
      </p>
      {!canPlan.size && <ViewOnly>No companies.</ViewOnly>}

      <Card title={here.label}>
        <ul className="flex flex-col divide-y divide-line">
          {shown.map((r) => {
            const mine = canPlan.get(r.company.id) === true && !review(r.bucket) && !r.flags.some((fl) => fl.kind === "PLAN_OFF_CALENDAR" || fl.kind === "NOT_APPLICABLE");
            const effect = withdrawalEffect(r);
            return (
              <li key={`${r.company.id}-${r.periodEnd}`} className="py-3 text-sm">
                <details open={r.needsDecision && !review(r.bucket)}>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
                    <Link href={`/clients/${r.company.id}`} className="font-medium text-cobalt hover:underline">{r.company.name}</Link>
                    <span className="text-navy/80">Year end {dmy(r.periodEnd)}</span>
                    <span className="text-navy/80">{r.missing.map((m) => SERVICE[m]).join(" + ")} not opened</span>
                    <StatusPill tone={review(r.bucket) ? "gold" : r.needsDecision ? "alert" : r.source === "PLAN" ? "cobalt" : "muted"}>{review(r.bucket) ? "Review" : r.needsDecision ? (r.source === "DRAFT_PLAN" ? "Draft: needs a decision" : "Needs a decision") : SOURCE[r.source]}</StatusPill>
                  </summary>
                  <div className="mt-2 flex flex-col gap-2 pl-1">
                    {r.proposed ? (
                      <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                        <div><span className="text-navy/80">Now:</span> {name(r.now.seniorId)}{r.now.assignedStaffIds.length > 0 && ` + ${r.now.assignedStaffIds.map(name).join(", ")}`}</div>
                        <div><span className="text-navy/80">This period would be:</span> {name(r.proposed.seniorId)}{r.proposed.assignedStaffIds.length > 0 && ` + ${r.proposed.assignedStaffIds.map(name).join(", ")}`}</div>
                      </div>
                    ) : (
                      <div className="text-navy/80">
                        Nothing was opened for this period. Check whether it was done outside the system, or open it from <Link href={`/open-jobs?client=${r.company.id}#open`} className="text-cobalt underline">Jobs to open</Link> if it is still owed. It will not be opened automatically.
                      </div>
                    )}
                    {r.bucket === "CURRENT" && <div className="text-xs text-navy/80"><Link href="/open-jobs" className="text-cobalt underline">Open this job from Jobs to open</Link>. A plan, if saved, is used when it is opened.</div>}
                    {r.plan && <div className="text-xs text-navy/80">{r.plan.status === "DRAFT" ? "Draft" : "Plan"} saved by {r.plan.authorisedByName} on {dmy(r.plan.authorisedAt.slice(0, 10))}{r.plan.note ? ` · ${r.plan.note}` : ""}</div>}
                    {r.olderUnfinished.length > 0 && <div className="text-xs text-navy/80">Older unfinished periods ({r.olderUnfinished.map(dmy).join(", ")}) stay with their recorded team.</div>}
                    {r.flags.map((fl) => (
                      <div key={fl.text} className={fl.blocking ? "font-medium text-red-700" : "text-xs text-gold-ink"}>{fl.text}</div>
                    ))}
                    {mine && (
                      <PlanForm
                        action={savePlanAction.bind(null, r.company.id)}
                        periodEnd={r.periodEnd}
                        expectedPlanId={r.plan?.id ?? ""}
                        seniorId={r.plan?.seniorId ?? r.company.standing.seniorId ?? ""}
                        assignedStaffIds={r.plan?.assignedStaffIds ?? r.company.standing.assignedStaffIds}
                        note={r.plan?.note ?? ""}
                        seniors={people.seniors}
                        assignable={people.assignable}
                      />
                    )}
                    {canPlan.get(r.company.id) === true && r.plan?.status === "DRAFT" && <SimpleAction action={markPlanReadyAction.bind(null, r.plan.id)} label="Mark this draft ready" pendingLabel="Marking…" />}
                    {canPlan.get(r.company.id) === true && r.plan && (() => {
                      const replacement = replacementFor(r, staff);
                      return <WithdrawButton action={withdrawPlanAction.bind(null, r.plan.id, replacement.key)} effect={effect} replacement={{ label: replacement.label, picName: replacement.picName, assistantNames: replacement.assistantNames, problems: replacement.problems }} />;
                    })()}
                    {mine && !r.plan && r.missing.map((service) => (
                      <SimpleAction key={service} action={suppressRolloverAction.bind(null, r.company.id, r.periodEnd, service, !status.items.some((i) => i.clientId === r.company.id && i.periodEnd === r.periodEnd && i.service === service && i.outcome === "SUPPRESSED"))} label={status.items.some((i) => i.clientId === r.company.id && i.periodEnd === r.periodEnd && i.service === service && i.outcome === "SUPPRESSED") ? `Switch automatic opening back on (${SERVICE[service]})` : `Do not open the ${SERVICE[service].toLowerCase()} automatically`} pendingLabel="Saving…" />
                    ))}
                  </div>
                </details>
              </li>
            );
          })}
          {shown.length === 0 && <li className="py-3 text-sm text-navy/80">Nothing to show with these filters.</li>}
        </ul>
        {pages > 1 && (
          <div className="mt-3 flex items-center gap-3 text-sm">
            {page > 1 && <Link href={href(f, { page: page - 1 })} className="text-cobalt underline">Previous</Link>}
            <span>Page {page} of {pages}</span>
            {page < pages && <Link href={href(f, { page: page + 1 })} className="text-cobalt underline">Next</Link>}
          </div>
        )}
      </Card>

      <Card title="Automatic rollover (sandbox)">
        {status.activationDate ? (
          <p className="mb-2 text-sm text-navy">Switched on for year ends from <b>{dmy(status.activationDate)}</b>. Only a Master Admin can run it. Held periods need a Manager&rsquo;s decision.</p>
        ) : (
          <p className="mb-2 text-sm text-navy">Switched <b>off</b>. Nothing is opened automatically. The Master Admin sets a start date in Settings when the firm approves it.</p>
        )}
        {viewer.role === "MASTER_ADMIN" && status.activationDate && <SimpleAction action={runRolloverAction} label="Run rollover now" pendingLabel="Running…" />}
        {status.runs.length > 0 && (
          <ul className="mt-2 flex flex-col gap-1 text-sm text-navy/80">
            {status.runs.map((run) => (
              <li key={run.id}>
                {new Date(run.startedAt).toLocaleString("en-GB", { timeZone: "Asia/Kuala_Lumpur" })} · {run.status === "COMPLETED" ? "completed" : run.status === "ABANDONED" ? "interrupted (recovered by a later run)" : "running"} · {run.opened} opened · {run.held} held · {run.skipped} skipped · {run.failed} failed
              </li>
            ))}
          </ul>
        )}
        {status.items.length > 0 && (
          <div className="mt-3">
            <p className="text-sm font-medium text-navy">Held, failed or switched off ({status.items.length})</p>
            <ul className="mt-1 flex flex-col gap-1 text-sm">
              {status.items.slice(0, 50).map((i) => (
                <li key={i.id}>
                  <Link href={`/clients/${i.clientId}`} className="text-cobalt hover:underline">{i.clientName}</Link> · year end {dmy(i.periodEnd)} · {SERVICE[i.service] ?? i.service} · <b>{i.outcome === "HELD" ? "Held" : i.outcome === "FAILED" ? "Failed" : "Switched off"}</b>
                  {i.reason && <span className="block text-xs text-navy/80">{i.reason}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      {unusable.length > 0 && (
        <Card title={`Saved plans that can no longer be used (${unusable.length})`}>
          <p className="mb-2 text-sm text-navy/80">These plans are kept for the record and are never applied.</p>
          <ul className="flex flex-col gap-1 text-sm">
            {unusable.map((u) => (
              <li key={u.id}>
                <Link href={`/clients/${u.clientId}`} className="text-cobalt hover:underline">{u.clientName}</Link> · year end {dmy(u.periodEnd)} · saved by {u.authorisedByName}<span className="block text-xs text-navy/80">{u.reason}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
