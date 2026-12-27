import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SummaryLine } from "@/components/commercial-figures";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { PlanningTabsBar } from "@/components/planning-tabs";
import { TypeFilter, typeFilterOf } from "@/components/type-filter";
import { mayListFees } from "@/lib/commercial/permissions";
import { commercialOverview } from "@/lib/commercial/portfolio";
import { requireStaff } from "@/lib/current-staff";
import { attentionFor, mayReadAwayReason, type Attention, type AttentionKind, type ClientMix } from "@/lib/planning/capacity";
import { loadCapacity } from "@/lib/planning/capacity-service";
import { canViewPlans, firmPlannedLoad } from "@/lib/planning/plans";
import { getSettings } from "@/lib/settings/service";
import { ROLE_LABELS, isLeadershipRole, isManagerRole } from "@/lib/roles";
import { canViewWorkload } from "@/lib/workload/workload";

export const metadata: Metadata = { title: "Job Planning & Allocation" };

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

const mixText = (m: ClientMix) => (m.companies === 0 ? null : `${m.companies} (${m.active} active · ${m.dormant} dormant · ${m.investmentHolding} inv. holding)`);

const KIND_TEXT: Record<AttentionKind, string> = {
  NO_PIC: "No active person in charge",
  INACTIVE_ON_JOB: "Inactive or resigned staff still on the job",
  NO_MANAGER: "No active Manager",
  HANDOVER_OPEN_JOB: "Open job due after a leaver's last day",
  HANDOVER_UNOPENED: "Job not yet opened, due after a leaver's last day",
  HANDOVER_STANDING: "Future periods: standing team includes a leaver",
};

function AttentionList({ items }: { items: Attention[] }) {
  if (items.length === 0) return <p className="rounded-lg border border-line bg-white px-4 py-3 text-sm text-navy/80">Nothing needs a handover or a missing assignment filled.</p>;
  const kinds = (Object.keys(KIND_TEXT) as AttentionKind[]).filter((k) => items.some((a) => a.kind === k));
  return (
    <details open className="rounded-lg border border-gold bg-white text-sm text-navy">
      <summary className="cursor-pointer px-4 py-3 font-semibold">
        Needs attention ({items.length}). The system never picks a replacement: the Manager decides.
      </summary>
      <div className="flex flex-col gap-3 border-t border-line p-4">
        {kinds.map((k) => {
          const list = items.filter((a) => a.kind === k);
          return (
            <details key={k} open={list.length <= 5}>
              <summary className="cursor-pointer font-medium">
                {KIND_TEXT[k]} ({list.length})
              </summary>
              <ul className="mt-1 flex flex-col gap-1 pl-4">
                {list.slice(0, 50).map((a, i) => (
                  <li key={`${a.clientId}-${a.label}-${a.staffName ?? ""}-${i}`}>
                    <Link href={`/clients/${a.clientId}`} className="text-cobalt hover:underline">
                      {a.clientName}
                    </Link>{" "}
                    · {a.label}
                    {a.staffName && ` · ${a.staffName}`}
                    {a.lastDay && ` (last day ${dmy(a.lastDay)})`}
                    {a.due && ` · due ${dmy(a.due)}`}
                  </li>
                ))}
                {list.length > 50 && <li className="text-navy/80">and {list.length - 50} more.</li>}
              </ul>
            </details>
          );
        })}
      </div>
    </details>
  );
}

async function Capacity({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const type = typeFilterOf((await searchParams).type);
  const viewer = await requireStaff();
  if (!canViewWorkload(viewer.role)) return <NoPermission />;
  const { today, rows, attention } = await loadCapacity(new Date(), type.entityTypes);
  // Planned work and fees are kept per person for all companies, so they are shown only without a type filter.
  const overview = !type.entityTypes && mayListFees(viewer.role) ? await commercialOverview(viewer, Number(today.slice(0, 4))) : null;
  // Planned load: counts only, for those who may read plans. Staff with planned work but nothing now still appear.
  const planned = !type.entityTypes && canViewPlans(viewer.role) ? await firmPlannedLoad() : null;
  const horizon = (await getSettings()).planningHorizonMonths;
  const seen = attentionFor(viewer, attention, isManagerRole);
  const showAttention = viewer.role === "MASTER_ADMIN" || isLeadershipRole(viewer.role);
  const working = rows.filter((r) => r.asPic.companies + r.asAssistant.companies + r.asManager.companies + r.auditJobs + r.taxJobs + r.taxAudits + r.unopened > 0 || (planned?.get(r.id)?.pic ?? 0) + (planned?.get(r.id)?.assistant ?? 0) + (planned?.get(r.id)?.undecided ?? 0) > 0);
  const totals = working.reduce((t, r) => ({ backlog: t.backlog + r.backlog, overdue: t.overdue + r.overdue, unopened: t.unopened + r.unopened }), { backlog: 0, overdue: 0, unopened: 0 });
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-navy">
        <span className="font-semibold">{working.length} staff with work</span> · counted per person, so a shared job appears under each person on it.
        Backlog {totals.backlog} · Overdue {totals.overdue} · Job not opened {totals.unopened}.
      </p>
      <TypeFilter active={type.key} hrefOf={(key) => (key ? `/planning/capacity?type=${key}` : "/planning/capacity")} />
      {type.entityTypes && <p className="text-xs text-navy/80">Planned work and sales and fees are shown under All companies only.</p>}
      {showAttention && <AttentionList items={seen} />}
      <details className="text-sm text-navy/80">
        <summary className="cursor-pointer">What the columns mean</summary>
        <ul className="mt-1 list-disc pl-5">
          <li>Jobs follow the team recorded for each financial period. A later team change does not move older work.</li>
          <li><b>Tax audit / investigation</b>: open &ldquo;Other tax service&rdquo; jobs named tax audit, investigation, audit cukai or siasatan. They are not repeated under Open tax. Open audit means statutory audits.</li>
          <li><b>Backlog</b>: unfinished work for a period older than the company&rsquo;s latest ended period, however the newer period stands.</li>
          <li><b>Overdue</b>: past a statutory date (tax due date; audited accounts lodgement, after any SSM extension). The firm&rsquo;s own Pre-Audit deadline is not counted here.</li>
          <li><b>Planned</b>: companies each person would lead or assist in the planning horizon, from ready plans or the standing team carried forward. Work on a row that still needs a decision (a draft, someone leaving) is shown separately as not confirmed. Now against planned, so you can see who gains or loses work. A company counts once per person.</li>
          <li><b>Job not opened</b>: jobs that should be open now. Overdue ones are shown in brackets.</li>
          <li>Dormant and investment holding are counted separately, so one company can be both.</li>
          <li>Away dates are a warning only. Work is never moved automatically.</li>
        </ul>
      </details>
      <div className="overflow-x-auto rounded-lg border border-line bg-white">
        <table className="w-full text-left text-sm [&_td]:px-2 [&_td]:py-2 [&_th]:px-2 [&_th]:py-2">
          <thead>
            <tr>
              <th>Staff</th>
              <th>Current portfolio</th>
              {planned && <th>Planned, next {horizon} months</th>}
              <th>Open audit</th>
              <th>Open tax</th>
              <th>Tax audit / investigation</th>
              <th>Backlog</th>
              <th>Overdue</th>
              <th>Job not opened</th>
              <th>Availability</th>
              {overview && <th>Sales and agreed fees (as PIC)</th>}
            </tr>
          </thead>
          <tbody>
            {working.map((r) => {
              const portfolio = [
                ["PIC", mixText(r.asPic)],
                ["Assistant", mixText(r.asAssistant)],
                ["Manager", mixText(r.asManager)],
              ].filter((p): p is [string, string] => !!p[1]);
              const p = overview?.byPerson.get(r.id)?.pic;
              return (
                <tr key={r.id} className="border-t border-line align-top">
                  <td className="font-medium">
                    {r.name}
                    <div className="text-xs font-normal text-navy/80">{ROLE_LABELS[r.role]}</div>
                  </td>
                  <td className="text-xs">{portfolio.length === 0 ? "—" : portfolio.map(([k, v]) => <div key={k}>{k}: {v}</div>)}</td>
                  {planned && (
                    <td className="text-xs">
                      {(() => {
                        const p = planned.get(r.id) ?? { pic: 0, assistant: 0, fromPlan: 0, undecided: 0 };
                        const diff = (plannedN: number, nowN: number) => (plannedN === nowN ? "no change" : `${plannedN > nowN ? "+" : "−"}${Math.abs(plannedN - nowN)}`);
                        return (
                          <>
                            <div>PIC {p.pic} (now {r.asPic.companies}, {diff(p.pic, r.asPic.companies)})</div>
                            <div>Assistant {p.assistant} (now {r.asAssistant.companies}, {diff(p.assistant, r.asAssistant.companies)})</div>
                            <div className="text-navy/80">{p.fromPlan} from ready plans</div>
                            {p.undecided > 0 && <div className="font-medium text-gold-ink">{p.undecided} not yet confirmed (needs a decision)</div>}
                          </>
                        );
                      })()}
                    </td>
                  )}
                  <td>{r.auditJobs}</td>
                  <td>{r.taxJobs}</td>
                  <td>{r.taxAudits}</td>
                  <td>{r.backlog > 0 ? <span className="font-semibold text-gold-ink">{r.backlog}</span> : 0}</td>
                  <td>{r.overdue > 0 ? <span className="font-semibold text-red-700">{r.overdue}</span> : 0}</td>
                  <td>
                    {r.unopened}
                    {r.unopenedOverdue > 0 && <span className="text-red-700"> ({r.unopenedOverdue} overdue)</span>}
                  </td>
                  <td className="text-xs">
                    {r.lastDay && <div className="font-semibold text-red-700">Last day {dmy(r.lastDay)}</div>}
                    {r.away ? (
                      <div>
                        Away {dmy(r.away.from)} – {dmy(r.away.to)}
                        {r.away.reason && mayReadAwayReason(viewer, r.id, isLeadershipRole) ? ` · ${r.away.reason}` : ""}
                      </div>
                    ) : (
                      !r.lastDay && "—"
                    )}
                  </td>
                  {overview && <td className="text-xs">{p && p.withFigures > 0 ? <SummaryLine summary={p.summary} /> : "—"}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!type.entityTypes && !overview && <p className="text-xs text-navy/80">Sales and fees are shown only to people who may see them.</p>}
    </div>
  );
}

export default function CapacityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <PageShell title="Job Planning & Allocation">
      <Suspense fallback={null}>
        <PlanningTabsBar active="capacity" />
      </Suspense>
      <Suspense fallback={null}>
        <Capacity searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
