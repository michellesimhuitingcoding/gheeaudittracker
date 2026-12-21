import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, StatusPill, inputClass } from "@/components/ui";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { todayInMyt } from "@/lib/format";
import { overtimeSummary, isMonth } from "@/lib/timesheet/overtime";
import { canViewOthersTimesheets, canViewTimesheetOf } from "@/lib/timesheet/visibility";
import { TIMESHEET_ROLES } from "@/lib/timesheet/permissions";
import { checkOtClaimAction } from "./actions";
import { OtCheckForm } from "./check-form";

export const metadata: Metadata = { title: "Monthly overtime" };
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
type Raw = { month?: string | string[]; staff?: string | string[] };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Overtime({ searchParams }: { searchParams: Promise<Raw> }) {
  const viewer = await requireStaff();
  if (!TIMESHEET_ROLES.includes(viewer.role) && !canViewOthersTimesheets(viewer.role)) return <NoPermission />;
  const raw = await searchParams;
  const month = isMonth(one(raw.month) ?? "") ? one(raw.month)! : todayInMyt().slice(0, 7);
  const subjectId = one(raw.staff)?.slice(0, 40) || viewer.id;
  const people = (await db.staff.findMany({ where: { active: true, role: { in: [...TIMESHEET_ROLES] } }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } })).filter((p) => canViewTimesheetOf(viewer, p));
  const summary = await overtimeSummary(viewer, subjectId, month);
  if (!summary) return <NoPermission />;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-navy/80">Hours only, from the overtime entries on the timesheet. Staff still make their overtime claim by hand. Nothing here pays, approves or changes an entry.</p>
      <form method="get" className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1 text-navy">
          Month
          <input type="month" name="month" defaultValue={month} className={inputClass + " !w-44"} />
        </label>
        {people.length > 1 && (
          <label className="flex flex-col gap-1 text-navy">
            Staff
            <select name="staff" defaultValue={subjectId} className={inputClass + " !w-56"}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.name}{p.id === viewer.id ? " (me)" : ""}</option>
              ))}
            </select>
          </label>
        )}
        <button type="submit" className="rounded-md border border-navy px-3 py-1.5 text-navy">Show</button>
      </form>
      <Card title={`${summary.subject.name}, ${month.split("-").reverse().join("/")}`}>
        <div className="mb-3 grid gap-2 text-sm sm:grid-cols-4">
          <div><span className="text-navy/80">Audit overtime</span><div className="text-lg font-semibold">{summary.audit} h</div></div>
          <div><span className="text-navy/80">Tax overtime</span><div className="text-lg font-semibold">{summary.tax} h</div></div>
          <div><span className="text-navy/80">Administrative overtime</span><div className="text-lg font-semibold">{summary.admin} h</div><div className="text-xs text-navy/80">No client; never billed</div></div>
          <div><span className="text-navy/80">Total logged</span><div className="text-lg font-semibold">{summary.total} h</div></div>
        </div>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-navy/80"><th>Date</th><th>Service</th><th>Company and period</th><th>Hours</th><th>Note</th></tr></thead>
          <tbody>
            {summary.entries.map((e) => (
              <tr key={e.id} className="border-t border-line">
                <td className="py-1 pr-2">{dmy(e.date)}</td>
                <td className="pr-2">{e.service}</td>
                <td className="pr-2">{e.jobHref ? <Link href={e.jobHref} className="text-cobalt hover:underline">{e.client}</Link> : e.client} <span className="text-xs text-navy/80">{e.period}</span></td>
                <td className="pr-2">{e.hours}</td>
                <td className="text-xs text-navy/80">{e.note}</td>
              </tr>
            ))}
            {summary.entries.length === 0 && <tr><td colSpan={5} className="py-3 text-navy/80">No overtime logged this month.</td></tr>}
          </tbody>
        </table>
      </Card>
      {summary.last && (
        <Card title="Last check against the manual claim">
          <p className="text-sm text-navy">
            <StatusPill tone={summary.last.outOfDate ? "alert" : summary.last.status === "MATCH" ? "cobalt" : "gold"}>{summary.last.outOfDate ? "Out of date: hours changed since" : summary.last.status === "MATCH" ? "Matched" : "Difference"}</StatusPill>{" "}
            {summary.last.logged} h logged, {summary.last.claimed} h claimed ({summary.last.difference > 0 ? "+" : ""}{summary.last.difference} h) · checked by {summary.last.by} on {new Date(summary.last.at).toLocaleDateString("en-GB", { timeZone: "Asia/Kuala_Lumpur" })}
            {summary.last.claimRef ? ` · claim ${summary.last.claimRef}` : ""}{summary.last.note ? ` · ${summary.last.note}` : ""}
          </p>
          {summary.last.outOfDate && <p className="mt-1 text-sm font-medium text-red-700">An overtime entry was edited, deleted or added after this check. Check again.</p>}
        </Card>
      )}
      {summary.history.length > 1 && (
        <Card title="Earlier checks of this month">
          <ul className="flex flex-col gap-1 text-sm">
            {summary.history.slice(1).map((h) => (
              <li key={h.revision}>Revision {h.revision}: {h.logged} h logged, {h.claimed} h claimed · {h.by} on {new Date(h.at).toLocaleDateString("en-GB", { timeZone: "Asia/Kuala_Lumpur" })}{h.reason ? ` · ${h.reason}` : ""}</li>
            ))}
          </ul>
        </Card>
      )}
      {summary.canCheck && (
        <Card title="Check against the manual claim">
          <OtCheckForm action={checkOtClaimAction.bind(null, summary.subject.id, month)} fingerprint={summary.fingerprint} total={summary.total} revising={summary.history.length > 0} />
        </Card>
      )}
    </div>
  );
}

export default function OvertimePage({ searchParams }: { searchParams: Promise<Raw> }) {
  return (
    <PageShell title="Monthly overtime">
      <Suspense fallback={null}>
        <Overtime searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
