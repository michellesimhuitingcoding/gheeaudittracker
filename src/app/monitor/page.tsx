import type { Metadata } from "next";
import { openTaxJobWhere } from "@/lib/tax/forms";
import Link from "next/link";
import { Suspense } from "react";
import { ClientDrawer } from "@/app/drawer/client-drawer";
import { ClosureBadge } from "@/components/closure-badge";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { DataTable, StatusPill, secondaryButtonClass, inputClass } from "@/components/ui";
import { daysSince, lastActivity } from "@/lib/checkin/activity";
import { clientListFilter } from "@/lib/clients/permissions";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { drawerHref } from "@/lib/jobs/drawer";
import { isAuditable } from "@/lib/jobs/service";
import { openAuditJobWhere } from "@/lib/jobs/stages";
import { stageLabel } from "@/lib/jobs/stages";
import {
  FLAG_LABELS,
  MONITOR_FILTERS,
  MONITOR_FILTER_LABELS,
  assess,
  byUrgency,
  canViewMonitor,
  matchesMonitorFilter,
  parseMonitorFilter,
  waitingText,
  type AuditItem,
  type Flag,
  type TaxItem,
} from "@/lib/monitor/monitor";
import { taxQuietDays } from "@/lib/tax/quiet";
import { nextTaxDue } from "@/lib/tax/summary";

export const metadata: Metadata = { title: "Portfolio monitor" };

type Raw = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const iso = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);
const FLAG_TONE: Record<Flag, "alert" | "gold" | "cobalt"> = { red: "alert", amber: "gold", green: "cobalt" };

async function Monitor({ searchParams }: { searchParams: Promise<Raw> }) {
  const raw = await searchParams;
  const viewer = await requireStaff();
  if (!canViewMonitor(viewer.role)) return <NoPermission />;

  const filter = parseMonitorFilter(first(raw.filter));
  const pic = first(raw.pic)?.slice(0, 40) || undefined;
  // Managers see their own clients and Partners start with theirs; Admin and Master Admin see all.
  const wholeFirm = viewer.role === "PARTNER" && first(raw.scope) === "firm";
  const visible = clientListFilter(viewer, { mine: viewer.role === "PARTNER" && !wholeFirm }) ?? { id: "none" };

  const now = new Date();
  const today = todayInMyt(now);
  const clients = await db.client.findMany({
    where: { AND: [visible, { status: "ACTIVE", dormant: false }] },
    select: {
      id: true,
      name: true,
      entityType: true,
      services: true,
      managerId: true,
      partnerId: true,
      seniorId: true,
      manager: { select: { name: true } },
      senior: { select: { name: true } },
      closureCase: { select: { type: true, stage: true } },
      assignedStaff: { select: { staffId: true } },
      signingPartners: { select: { partnerId: true } },
      auditJobs: {
        where: openAuditJobWhere,
        orderBy: { year: "desc" },
        take: 1,
        select: {
          year: true,
          stage: true,
          createdAt: true,
          preAuditDeadline: true,
          preAuditDelegatedAt: true,
          printedAt: true,
          billedAt: true,
          stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
        },
      },
      taxJobs: {
        where: openTaxJobWhere,
        select: {
          form: true,
          title: true,
          stage: true,
          dueDate: true,
          createdAt: true,
          printedAt: true,
          billedAt: true,
          checkIns: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
          stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
        },
      },
    },
  });

  const all = clients.map((client) => {
    const job = isAuditable(client) ? client.auditJobs[0] : undefined;
    const audit: AuditItem | null = job
      ? { stage: job.stage, daysInStage: daysSince(job.stageChanges[0]?.at ?? job.createdAt, now), preAuditDeadline: iso(job.preAuditDeadline), delegated: job.preAuditDelegatedAt !== null, printed: job.printedAt !== null, billed: job.billedAt !== null }
      : null;
    const tax: TaxItem[] = client.taxJobs.map((row) => {
      const last = lastActivity([row.createdAt, row.checkIns[0]?.createdAt, row.stageChanges[0]?.at]) ?? row.createdAt;
      return {
        form: row.form,
        title: row.title,
        stage: row.stage,
        dueDate: iso(row.dueDate),
        printed: row.printedAt !== null,
        billed: row.billedAt !== null,
        quietDays: taxQuietDays({ stage: row.stage, dueDate: iso(row.dueDate) }, todayInMyt(last), today),
      };
    });
    const people = {
      managerId: client.managerId,
      partnerId: client.partnerId,
      seniorId: client.seniorId,
      signingPartnerIds: client.signingPartners.map((row) => row.partnerId),
      assignedStaffIds: client.assignedStaff.map((row) => row.staffId),
    };
    const result = assess(audit, tax, today);
    const next = nextTaxDue(client.taxJobs, today);
    return {
      client,
      audit,
      tax,
      ...result,
      next,
      nextDue: iso(next?.due ?? null),
      waiting: waitingText(audit, tax, people),
    };
  });

  const pics = [...new Map(all.filter((row) => row.client.seniorId).map((row) => [row.client.seniorId!, row.client.senior?.name ?? ""])).entries()].sort(
    (a, b) => a[1].localeCompare(b[1]),
  );
  const inPic = all.filter((row) => !pic || row.client.seniorId === pic);
  const rows = inPic
    .filter((row) => matchesMonitorFilter(filter, row))
    .sort((a, b) => byUrgency({ ...a, name: a.client.name, daysInStage: a.audit?.daysInStage ?? 0 }, { ...b, name: b.client.name, daysInStage: b.audit?.daysInStage ?? 0 }));
  const count = (key: (typeof MONITOR_FILTERS)[number]) => inPic.filter((row) => matchesMonitorFilter(key, row)).length;
  const href = (key: string) => `/monitor?filter=${key}${pic ? `&pic=${pic}` : ""}${wholeFirm ? "&scope=firm" : ""}`;

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="Monitor filters">
        {MONITOR_FILTERS.map((key) => (
          <Link
            key={key}
            href={href(key)}
            className={`rounded-full border px-4 py-1.5 font-medium ${
              filter === key ? "border-navy bg-navy text-white" : "border-line bg-white text-navy hover:border-cobalt"
            }`}
          >
            {MONITOR_FILTER_LABELS[key]} · {count(key)}
          </Link>
        ))}
      </nav>

      <form className="flex flex-wrap items-end gap-3 text-sm" aria-label="Filter by person in charge">
        <input type="hidden" name="filter" value={filter} />
        {wholeFirm && <input type="hidden" name="scope" value="firm" />}
        <label className="flex flex-col gap-1 text-navy">
          Person in charge
          <select name="pic" defaultValue={pic ?? ""} className={`${inputClass} !w-56`}>
            <option value="">Everyone</option>
            {pics.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={secondaryButtonClass}>
          Apply
        </button>
        {viewer.role === "PARTNER" && (
          <Link href={wholeFirm ? `/monitor?filter=${filter}` : `/monitor?filter=${filter}&scope=firm`} className="text-navy underline">
            {wholeFirm ? "Show only my clients" : "Show the whole firm"}
          </Link>
        )}
      </form>

      <DataTable>
        <thead>
          <tr>
            <th>Status</th>
            <th>Client</th>
            <th>PIC / Manager</th>
            <th>Audit</th>
            <th>Next tax due</th>
            <th>Waiting on</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.client.id}>
              <td className="align-top">
                <div className="flex flex-col items-start gap-1">
                  <StatusPill tone={FLAG_TONE[row.flag]}>{FLAG_LABELS[row.flag]}</StatusPill>
                  {row.reasons.map((reason) => (
                    <span key={reason} className="text-xs text-navy/70">
                      {reason}
                    </span>
                  ))}
                </div>
              </td>
              <td className="align-top">
                <Link href={drawerHref("/monitor", raw, { clientId: row.client.id })} className="font-medium underline">
                  {row.client.name}
                </Link>{" "}
                <ClosureBadge closure={row.client.closureCase} />
              </td>
              <td className="align-top">
                <div>{row.client.senior?.name ?? "No PIC"}</div>
                <div className="text-xs text-navy/60">{row.client.manager?.name ?? "No Manager"}</div>
              </td>
              <td className="align-top">
                {row.audit ? (
                  <div className="flex flex-col items-start gap-1">
                    <span>{stageLabel(row.audit.stage)}</span>
                    <span className="text-xs text-navy/60">{row.audit.daysInStage}d in stage</span>
                  </div>
                ) : (
                  <span className="text-xs text-navy/60">Tax only</span>
                )}
              </td>
              <td className="align-top">
                {row.next ? (
                  <div className="flex flex-col items-start gap-1">
                    <span>
                      {row.next.name}
                      {row.next.more > 0 && <span className="text-xs text-navy/60"> +{row.next.more} more</span>}
                    </span>
                    <StatusPill tone={row.next.tone}>
                      {row.next.due ? `${formatDate(row.next.due)} · ` : ""}
                      {row.next.text}
                    </StatusPill>
                  </div>
                ) : (
                  "—"
                )}
              </td>
              <td className="align-top text-sm">{row.waiting}</td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={6} className="text-center text-navy/60">
                No clients here.
              </td>
            </tr>
          )}
        </tbody>
      </DataTable>
      <p className="text-xs text-navy/60">
        Needs attention: tax overdue or due within 14 days, an audit stuck over 14 days, or a pre-audit deadline that has passed.
        Watch: tax due within 30 days, a tax job with no activity for 14 days when it is due within 60 days, or an audit with no update for 8 to 14 days. Filed tax jobs are not chased.
      </p>
    </div>
  );
}

export default function MonitorPage({ searchParams }: PageProps<"/monitor">) {
  return (
    <PageShell title="Portfolio monitor">
      <Suspense fallback={null}>
        <Monitor searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <ClientDrawer basePath="/monitor" searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
