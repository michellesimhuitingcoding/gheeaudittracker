import type { Metadata } from "next";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { PlanningTabsBar } from "@/components/planning-tabs";
import { SummaryLine } from "@/components/commercial-figures";
import { requireStaff } from "@/lib/current-staff";
import { mayListFees } from "@/lib/commercial/permissions";
import { commercialOverview } from "@/lib/commercial/portfolio";
import { todayInMyt } from "@/lib/format";
import { staffCapacity, type ClientMix } from "@/lib/planning/capacity";
import { ROLE_LABELS } from "@/lib/roles";
import { canViewWorkload } from "@/lib/workload/workload";

export const metadata: Metadata = { title: "Job Planning & Allocation" };

const dmy = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;

const mixText = (m: ClientMix) =>
  m.companies === 0 ? "None" : `${m.companies} (${m.active} active · ${m.dormant} dormant · ${m.investmentHolding} investment holding)`;

async function Capacity() {
  const viewer = await requireStaff();
  if (!canViewWorkload(viewer.role)) return <NoPermission />;
  const rows = await staffCapacity();
  const year = Number(todayInMyt().slice(0, 4));
  const overview = mayListFees(viewer.role) ? await commercialOverview(viewer, year) : null;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-navy/80">
        Who carries what today. Dormant and investment holding are counted separately, so one company can be in both. Backlog means an older period still open after a newer one has started.
        {overview ? "" : " Sales and fees are shown only to people who may see them."}
      </p>
      <div className="overflow-x-auto rounded-lg border border-line bg-white">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th className="p-2">Staff</th>
              <th>As person in charge</th>
              <th>As assistant</th>
              <th>As Manager</th>
              <th>Open audit jobs</th>
              <th className="pr-4">Backlog</th>
              <th className="pr-4">Away</th>
              {overview && <th>Sales and agreed fees (person in charge)</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line align-top">
                <td className="p-2 font-medium">
                  {r.name}
                  <div className="text-xs font-normal text-navy/80">{ROLE_LABELS[r.role as keyof typeof ROLE_LABELS]}</div>
                </td>
                <td>{mixText(r.asPic)}</td>
                <td>{mixText(r.asAssistant)}</td>
                <td>{mixText(r.asManager)}</td>
                <td>{r.openJobs}</td>
                <td>{r.backlog > 0 ? <span className="font-medium text-gold-ink">{r.backlog}</span> : 0}</td>
                <td>{r.away ? `${dmy(r.away.from)} – ${dmy(r.away.to)}${r.away.reason ? ` · ${r.away.reason}` : ""}` : "—"}</td>
                {overview && (
                  <td className="text-xs">
                    {(() => { const p = overview.byPerson.get(r.id)?.pic; return p && p.withFigures > 0 ? <SummaryLine summary={p.summary} /> : "—"; })()}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function CapacityPage() {
  return (
    <PageShell title="Job Planning & Allocation">
      <Suspense fallback={null}>
        <PlanningTabsBar active="capacity" />
      </Suspense>
      <Suspense fallback={null}>
        <Capacity />
      </Suspense>
    </PageShell>
  );
}
