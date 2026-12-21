import type { Metadata } from "next";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable, StatusPill, ViewOnly, inputClass, labelClass, secondaryButtonClass } from "@/components/ui";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/current-staff";
import { CATEGORIES, IMPACTS, STATUSES, feedbackAccess, listFeedback, nonParticipants, pilotMode, summarise, type Category, type Impact, type Status } from "@/lib/pilot/feedback";
import { PilotModeForm, UpdateForm } from "./forms";

export const metadata: Metadata = { title: "Pilot Feedback Centre" };
type Raw = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.slice(0, 60) || undefined;
const dmyHm = (d: Date) => new Date(d.getTime() + 8 * 3600_000).toISOString().replace("T", " ").slice(0, 16).split(" ").reduce((day, t) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)} ${t}`);

async function Centre({ searchParams }: { searchParams: Promise<Raw> }) {
  const viewer = await requireStaff();
  const raw = await searchParams;
  const mode = await pilotMode();
  const a = await feedbackAccess(viewer);
  const filters = { status: one(raw.status), module: one(raw.module), category: one(raw.category), impact: one(raw.impact), role: one(raw.role), tester: one(raw.tester) };

  const modeCard = viewer.role === "MASTER_ADMIN" && (
    <Card title="Pilot mode (sandbox trial only)">
      <p className="text-sm text-navy/80">Off by default. While on, every page shows a “Give Feedback” button. Nothing is sent outside the system. Switch it off before the live system is used.</p>
      <PilotModeForm enabled={mode.enabled} reviewerIds={mode.reviewerIds} staff={await db.staff.findMany({ where: { active: true, role: { not: "MASTER_ADMIN" } }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } })} />
    </Card>
  );
  if (!a.enabled) {
    if (modeCard) return <div className="flex flex-col gap-6">{modeCard}<p className="text-sm text-navy/80">Pilot mode is off, so staff cannot send feedback and nothing is shown here.</p></div>;
    return <NoPermission />;
  }

  const data = await listFeedback(viewer, filters);
  if (!data) return <NoPermission />;
  const all = a.view === "ALL";
  const own = !all;
  const sum = summarise(data.rows);
  const missing = all ? await nonParticipants(viewer) : [];
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v) as [string, string][]).toString();
  const modules = [...new Set((await listFeedback(viewer, {}))?.rows.map((r) => r.module) ?? [])].sort();

  const table = (rows: [string, number][], label: (k: string) => string = (k) => k) => (
    <DataTable><tbody>{rows.length ? rows.map(([k, n]) => <tr key={k}><td className="py-1 pr-4">{label(k)}</td><td className="py-1 text-right font-semibold">{n}</td></tr>) : <tr><td className="py-1 text-navy/70">None yet</td></tr>}</tbody></DataTable>
  );

  return (
    <div className="flex flex-col gap-6">
      {modeCard}
      {own && <ViewOnly>You see only your own feedback. Thank you for testing.</ViewOnly>}
      {all && !a.manage && <ViewOnly>Read-only reviewer: you can read and export, not change.</ViewOnly>}
      <Card title={all ? "Summary" : "My feedback"}>
        <div className="flex flex-wrap gap-6 text-sm">
          <div><div className="text-2xl font-semibold text-navy">{sum.total}</div>feedback received</div>
          <div><div className="text-2xl font-semibold text-navy">{sum.overall ?? "–"}</div>average ease of use (1–5)</div>
          {all && <div><div className="text-2xl font-semibold text-navy">{sum.testers.length}</div>testers took part{missing.length ? `, ${missing.length} not yet` : ""}</div>}
        </div>
        {all && (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
            <div><h3 className="mb-1 text-sm font-semibold">By status</h3>{table(sum.byStatus, (k) => STATUSES[k as Status] ?? k)}</div>
            <div><h3 className="mb-1 text-sm font-semibold">By impact</h3>{table(sum.byImpact, (k) => IMPACTS[k as Impact] ?? k)}</div>
            <div><h3 className="mb-1 text-sm font-semibold">By category</h3>{table(sum.byCategory, (k) => CATEGORIES[k as Category] ?? k)}</div>
            <div><h3 className="mb-1 text-sm font-semibold">By role</h3>{table(sum.byRole, (k) => k.replace(/_/g, " ").toLowerCase())}</div>
            <div><h3 className="mb-1 text-sm font-semibold">By module</h3>{table(sum.byModule)}</div>
            <div className="md:col-span-2">
              <h3 className="mb-1 text-sm font-semibold">Average ease of use by module (lowest first)</h3>
              <DataTable><tbody>{sum.ratingByModule.map((m) => <tr key={m.module}><td className="py-1 pr-4">{m.module}</td><td className="py-1 pr-4 font-semibold">{m.average}</td><td className="py-1 text-navy/70">{m.n} {m.n === 1 ? "report" : "reports"}</td></tr>)}</tbody></DataTable>
            </div>
            <div>
              <h3 className="mb-1 text-sm font-semibold">Participation by tester</h3>
              <DataTable><tbody>{sum.testers.map((t) => <tr key={t.id}><td className="py-1 pr-4">{t.name}</td><td className="py-1 pr-4 font-semibold">{t.submissions}</td><td className="py-1 text-navy/70">avg {t.average}</td></tr>)}</tbody></DataTable>
              {missing.length > 0 && <p className="mt-2 text-xs text-navy/70">Not yet: {missing.map((m) => m.name).join(", ")}</p>}
            </div>
          </div>
        )}
      </Card>

      <Card title="Feedback">
        {all && (
          <form method="get" className="flex flex-wrap items-end gap-3">
            {([["status", "Status", Object.entries(STATUSES)], ["category", "Category", Object.entries(CATEGORIES)], ["impact", "Impact", Object.entries(IMPACTS)], ["module", "Module", modules.map((m) => [m, m])]] as [string, string, string[][]][]).map(([name, label, opts]) => (
              <label key={name} className={labelClass}>{label}
                <select name={name} defaultValue={filters[name as keyof typeof filters] ?? ""} className={`${inputClass} !w-48`}><option value="">All</option>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </label>
            ))}
            <button type="submit" className={secondaryButtonClass}>Filter</button>
            <a href="/pilot-feedback" className="text-sm font-semibold text-cobalt underline">Clear</a>
            <a href={`/pilot-feedback/export${qs ? `?${qs}` : ""}`} className={secondaryButtonClass}>Download CSV (private)</a>
          </form>
        )}
        {data.rows.length === 0 && <p className="text-sm text-navy/80">No feedback to show.</p>}
        <div className="flex flex-col gap-4">
          {data.rows.map((r) => (
            <article key={r.id} className="flex flex-col gap-2 rounded-md border border-line p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill tone={r.status === "OPEN" ? "gold" : r.status === "UNDER_REVIEW" ? "cobalt" : "muted"}>{STATUSES[r.status as Status] ?? r.status}</StatusPill>
                <span className="font-semibold">{CATEGORIES[r.category as Category] ?? r.category}</span>
                <span>· {IMPACTS[r.impact as Impact] ?? r.impact}</span>
                <span>· ease {r.rating}/5</span>
                <span className="ml-auto text-navy/70">{dmyHm(r.createdAt)}</span>
              </div>
              <div className="text-navy/80">{all ? `${r.testerName} (${r.testerId}, ${r.role.replace(/_/g, " ").toLowerCase()}) · ` : ""}{r.module} · {r.page} · build {r.buildVersion}</div>
              <p><strong>What happened:</strong> {r.whatHappened}</p>
              <p><strong>Expected:</strong> {r.expected}</p>
              {(r.resolutionNote || r.fixReference) && <p className="rounded bg-alabaster p-2"><strong>Resolution:</strong> {r.resolutionNote} {r.fixReference && <em>({r.fixReference})</em>}</p>}
              {a.manage && <UpdateForm id={r.id} status={r.status} resolutionNote={r.resolutionNote} fixReference={r.fixReference} />}
            </article>
          ))}
        </div>
      </Card>
    </div>
  );
}

export default function PilotFeedbackPage({ searchParams }: PageProps<"/pilot-feedback">) {
  return (
    <PageShell title="Pilot Feedback Centre">
      <Suspense fallback={null}>
        <Centre searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
