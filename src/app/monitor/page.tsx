import { JOINT_NAMED, managerLabel } from "@/lib/clients/manager-of";
import { separateTeamsToday } from "@/lib/teams/service-team";
import { CommercialCells, CommercialHeads, SummaryLine } from "@/components/commercial-figures";
import { commercialOverview } from "@/lib/commercial/portfolio";
import { mayListFees } from "@/lib/commercial/permissions";
import { summarise } from "@/lib/commercial/rules";
import type { Metadata } from "next";
import { picLine } from "@/lib/clients/pic-line";
import { stillOurClient } from "@/lib/clients/working";
import { openTaxJobWhere } from "@/lib/tax/forms";
import { engagementsFor } from "@/lib/monitor/engagement-service";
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
import { canAskRemark, canWriteRemark } from "@/lib/remarks/service";
import { RemarkBlock, remarkInclude } from "../remarks/remark-block";
import { todayInMyt } from "@/lib/format";
import { drawerHref } from "@/lib/jobs/drawer";
import { isAuditable } from "@/lib/jobs/service";
import { preAuditWaitFor } from "@/lib/preaudit/next";
import { PRE_AUDIT_STATE_LABELS } from "@/lib/preaudit/labels";
import { ambiguousYears, fyLabel } from "@/lib/periods/label";
import { openAuditJobWhere } from "@/lib/jobs/stages";
import { stageLabel } from "@/lib/jobs/stages";
import {
  FLAG_LABELS,
  MONITOR_FILTERS,
  MONITOR_FILTER_LABELS,
  assess,
  withPeriodUrgency,
  byUrgency,
  canViewMonitor,
  matchesMonitorFilter,
  parseMonitorFilter,
  type AuditItem,
  type Flag,
  type TaxItem,
} from "@/lib/monitor/monitor";
import { ITEM_LABELS, OVERALL_LABELS, STAGE_COMPLETED, STAGE_NOT_OPENED, periodEndsOfFacts, SERVICES, SERVICE_LABELS, hasDetailFilters, matchesDetail, parseDetailFilters, type FilterFacts } from "@/lib/monitor/engagement";
import { TAX_FORM_LABELS } from "@/lib/tax/forms";
import { taxQuietDays } from "@/lib/tax/quiet";
import { nextTaxDue } from "@/lib/tax/summary";

export const metadata: Metadata = { title: "Portfolio monitor" };

type Raw = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const iso = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);
const FLAG_TONE: Record<Flag, "alert" | "gold" | "cobalt"> = { red: "alert", amber: "gold", green: "cobalt" };

const FYE_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

async function Monitor({ searchParams }: { searchParams: Promise<Raw> }) {
  const raw = await searchParams;
  const viewer = await requireStaff();
  if (!canViewMonitor(viewer.role)) return <NoPermission />;

  const filter = parseMonitorFilter(first(raw.filter));
  const pageNo = Math.max(1, Math.min(500, Number.parseInt(first(raw.page) ?? "1", 10) || 1));
  const detail = parseDetailFilters({ service: first(raw.service), period: first(raw.period), stage: first(raw.stage), preaudit: first(raw.preaudit), form: first(raw.form), secretarial: first(raw.secretarial) });
  const pic = first(raw.pic)?.slice(0, 40) || undefined;
  // Company year end by month (1 to 12): the month the actual financial periods of its open jobs end in (see periodMonths below).
  const fyeRaw = Number.parseInt(first(raw.fye) ?? "", 10);
  const fye = fyeRaw >= 1 && fyeRaw <= 12 ? fyeRaw : 0;
  // Financial year (the year the actual period ends in) and quarter of the year end (1 = Jan to Mar ... 4 = Oct to Dec).
  const fyRaw = Number.parseInt(first(raw.fy) ?? "", 10);
  const fyYear = fyRaw >= 2000 && fyRaw <= 2100 ? fyRaw : 0;
  const fqRaw = Number.parseInt(first(raw.fq) ?? "", 10);
  const fq = fqRaw >= 1 && fqRaw <= 4 ? fqRaw : 0;
  // Managers and Partners see their own portfolio. Admin and Master Admin have none, so they see all.
  // C4: every Partner monitors the whole firm. "Own portfolio" narrows it to the Partner's own clients.
  const ownOnly = viewer.role === "PARTNER" && first(raw.own) === "1";
  const visible = clientListFilter(viewer, { mine: ownOnly }) ?? { id: "none" };

  const now = new Date();
  const today = todayInMyt(now);
  const clients = await db.client.findMany({
    where: { AND: [visible, { status: "ACTIVE" }, stillOurClient] },
    select: {
      id: true,
      name: true,
      entityType: true,
      fyeDay: true,
      fyeMonth: true,
      services: true,
      managerId: true,
      partnerId: true,
      seniorId: true,
      partner: { select: { name: true } },
      manager: { select: { name: true } },
      jointManagers: JOINT_NAMED,
      senior: { select: { name: true } },
      closureCase: { where: { withdrawnAt: null }, select: { type: true, stage: true } },
      assignedStaff: { select: { staffId: true, staff: { select: { name: true } } } },
      signingPartners: { select: { partnerId: true, partner: { select: { name: true } } } },
      ...remarkInclude,
      auditJobs: {
        where: openAuditJobWhere,
        orderBy: [{ year: "desc" }, { createdAt: "desc" }],
        select: {
          id: true,
          periodId: true,
          period: { select: { endsOn: true } },
          clientId: true,
          preAudit: { select: { state: true, currentNumber: true, delegatedToId: true, delegatedVersion: true } },
          year: true,
          stage: true,
          createdAt: true,
          preAuditDeadline: true,
          preAuditDelegatedAt: true,
          reportAcknowledgedAt: true,
          mbrsSubmittedAt: true,
          xbrlGeneratedAt: true,
          printedAt: true,
          billedAt: true,
          stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
        },
      },
      taxJobs: {
        where: openTaxJobWhere,
        select: {
          id: true,
          periodEnd: true,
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

  const preAudits = await preAuditWaitFor(clients.flatMap((client) => (isAuditable(client) ? client.auditJobs.map((job) => ({ ...job, client: { seniorId: client.seniorId, assignedStaff: client.assignedStaff } })) : [])));
  const ambiguous = await ambiguousYears();
  // Every job the company has (open or not), for the overall status.
  const engagements = await engagementsFor(clients, today);
  const all = clients.map((client) => {
    const engagement = engagements.get(client.id)!;
    // Every job the company has (open or finished) and the periods not yet opened, so each filter reads the right financial period.
    const pf = engagement.periodFacts;
    const openByPeriod = new Map(client.auditJobs.map((job) => [iso(job.period?.endsOn ?? null), job]));
    const facts: FilterFacts = {
      services: client.services,
      audits: pf.audits.map((a) => {
        const live = openByPeriod.get(a.periodEnd);
        return { ...a, preAudit: a.open && live?.stage === "PRE_AUDIT" ? (preAudits.get(live.id)?.state ?? null) : null };
      }),
      taxes: pf.taxes,
      unopened: pf.unopened,
    };
    const job = isAuditable(client) ? client.auditJobs[0] : undefined;
    const audit: AuditItem | null = job
      ? { stage: job.stage, daysInStage: daysSince(job.stageChanges[0]?.at ?? job.createdAt, now), preAuditDeadline: iso(job.preAuditDeadline), delegated: job.preAuditDelegatedAt !== null, preAudit: preAudits.get(job.id) ?? null, printed: job.printedAt !== null, billed: job.billedAt !== null }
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
    // Urgency covers every open period (older backlog too) and the steps still owed after filing, not only the newest job.
    const result = withPeriodUrgency(assess(audit, tax, today), engagement.backlog, engagement.afterFiling, engagement.late, engagement.verify);
    const next = nextTaxDue(client.taxJobs, today);
    return {
      client,
      engagement,
      facts,
      audit,
      tax,
      ...result,
      unopened: pf.unopened.length > 0,
      next,
      nextDue: iso(next?.due ?? null),
    };
  });

  const pics = [...new Map(all.filter((row) => row.client.seniorId).map((row) => [row.client.seniorId!, row.client.senior?.name ?? ""])).entries()].sort(
    (a, b) => a[1].localeCompare(b[1]),
  );
  const separate = await separateTeamsToday(all.map((row) => row.client.id));
  // Year-end month = the month the actual financial periods of its open jobs end in (a company that changed year end shows under both months while both periods are open). A company with no open job uses its current year-end month.
  const periodMonths = (row: (typeof all)[number]): number[] => {
    const months = periodEndsOfFacts(row.facts).map((d) => Number(d.slice(5, 7)));
    return months.length > 0 ? [...new Set(months)] : [row.client.fyeMonth];
  };
  const periodEndsOf = (row: (typeof all)[number]): string[] => periodEndsOfFacts(row.facts);
  const inPic = all.filter((row) => (!pic || row.client.seniorId === pic) && (!fye || periodMonths(row).includes(fye)) && (!fq || periodMonths(row).some((m) => Math.ceil(m / 3) === fq)) && (!fyYear || periodEndsOf(row).some((d) => d.startsWith(String(fyYear)))) && matchesDetail(detail, row.facts));
  const rows = inPic
    .filter((row) => matchesMonitorFilter(filter, row))
    .sort((a, b) => byUrgency({ ...a, name: a.client.name, daysInStage: a.audit?.daysInStage ?? 0 }, { ...b, name: b.client.name, daysInStage: b.audit?.daysInStage ?? 0 }));
  // Sales and agreed fees for the companies listed, for those who may see them. Each company is counted once.
  const planYear = Number(today.slice(0, 4));
  const commercial = mayListFees(viewer.role) ? await commercialOverview(viewer, planYear) : null;
  const listed = (() => {
    const seen = rows.map((row) => commercial?.byClient.get(row.client.id)).filter((row): row is NonNullable<typeof row> => Boolean(row));
    return { companies: new Set(seen.map((row) => row.clientId)).size, summary: summarise(seen) };
  })();
  const count = (key: (typeof MONITOR_FILTERS)[number]) => inPic.filter((row) => matchesMonitorFilter(key, row)).length;
  const PAGE_SIZE = 25;
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(pageNo, pages);
  const shownRows = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const urgent = rows.filter((row) => row.flag === "red").length;
  const detailQuery = (over: Partial<typeof detail> = {}) => {
    const merged = { ...detail, ...over };
    return (["service", "period", "stage", "preaudit", "form", "secretarial"] as const).filter((k) => merged[k] && !(k === "service" && merged[k] === "all")).map((k) => `&${k}=${merged[k]}`).join("") + (fye ? `&fye=${fye}` : "") + (fq ? `&fq=${fq}` : "") + (fyYear ? `&fy=${fyYear}` : "");
  };
  const href = (key: string) => `/monitor?filter=${key}${pic ? `&pic=${pic}` : ""}${ownOnly ? "&own=1" : ""}${detailQuery()}`;
  // Options for the period filter come from the jobs listed, so a company with two periods in one year shows both.
  const periodOptions = [...new Set(all.flatMap((row) => periodEndsOfFacts(row.facts)))].sort().reverse();
  const yearOptions = [...new Set(all.flatMap((row) => periodEndsOf(row).map((d) => Number(d.slice(0, 4)))))].sort((a, b) => b - a);
  const fyeOptions = [...new Set(all.flatMap((row) => periodMonths(row)))].sort((a, b) => a - b);
  const formOptions = [...new Set(all.flatMap((row) => row.facts.taxes.map((t) => t.form)))].sort();
  // The status of each obligation for ONE financial period, read from that period's own jobs (not the latest period).
  const periodLines = (facts: FilterFacts, end: string): string[] => {
    const d = (x: string) => x.split("-").reverse().join("/");
    const a = facts.audits.filter((job) => job.periodEnd === end);
    const t = facts.taxes.filter((job) => job.periodEnd === end);
    const un = facts.unopened.find((u) => u.end === end);
    const lines: string[] = [];
    for (const job of a) lines.push(`Audit ${d(end)}: ${job.archived ? "completed" : job.stage ? stageLabel(job.stage as Parameters<typeof stageLabel>[0]) : "not started"}`);
    if (un?.audit) lines.push(`Audit ${d(end)}: not opened`);
    if (facts.services.includes("SECRETARIAL") && a.length > 0) lines.push(...a.map((job) => `MBRS ${d(end)}: ${job.mbrsDone ? "submitted" : job.reportAcknowledged ? "to submit" : "waiting for report acknowledgement"}`));
    for (const job of t.filter((x) => x.form === "FORM_C" || x.form === "FORM_PT")) {
      lines.push(`${job.form === "FORM_C" ? "Form C" : "Form PT"} ${d(end)}: ${job.filed ? "filed" : "not yet filed"}`);
      lines.push(`MITRS ${d(end)}: ${job.mitrsDone ? "submitted" : job.filed ? "to submit" : "after filing"}`);
    }
    if (un?.tax && t.length === 0) lines.push(`Tax return ${d(end)}: not opened`);
    return lines;
  };
  const stageOptions = [...new Set(all.flatMap((row) => row.facts.audits.map((a) => a.stage)).filter((x): x is NonNullable<typeof x> => !!x))];
  // Each company counts once, whatever its periods, services, Managers or staff.
  const totals = {
    companies: rows.length,
    auditPeriods: rows.reduce((sum, row) => sum + row.facts.audits.filter((a) => a.open).length, 0),
    taxObligations: rows.reduce((sum, row) => sum + row.facts.taxes.filter((t) => t.open).length, 0),
    complete: rows.filter((row) => row.engagement.overall === "COMPLETE").length,
    outstanding: rows.filter((row) => row.engagement.overall === "OUTSTANDING").length,
    notRecorded: rows.filter((row) => row.engagement.overall === "NOT_RECORDED").length,
  };

  const moreOn = [fq, fye, detail.stage, detail.preaudit, detail.form, detail.secretarial].filter(Boolean).length;
  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="Monitor filters">
        {MONITOR_FILTERS.map((key) => (
          <Link
            key={key}
            href={href(key)}
            // Large figures; overdue carries a colour, a shape and the word, so it does not rely on colour alone.
            className={`flex min-w-36 flex-col rounded-lg border-2 px-4 py-2 font-medium ${
              filter === key ? "border-navy bg-navy text-white" : key === "overdue" && count(key) > 0 ? "border-red-700 bg-red-50 text-red-800" : "border-line bg-white text-navy hover:border-cobalt"
            }`}
          >
            <span className="text-2xl font-bold leading-tight">
              {key === "overdue" && count(key) > 0 ? "▲ " : ""}
              {count(key)}
            </span>
            <span className="text-base">{MONITOR_FILTER_LABELS[key]}</span>
          </Link>
        ))}
      </nav>

      <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="Service">
        <span className="font-semibold text-navy">Service:</span>
        {SERVICES.map((key) => (
          <Link key={key} href={`/monitor?filter=${filter}${pic ? `&pic=${pic}` : ""}${ownOnly ? "&own=1" : ""}${detailQuery({ service: key })}`} className={`rounded-full border px-4 py-1.5 font-medium ${detail.service === key ? "border-cobalt bg-cobalt text-white" : "border-line bg-white text-navy hover:border-cobalt"}`}>
            {SERVICE_LABELS[key]}
          </Link>
        ))}
      </nav>

      {viewer.role === "PARTNER" && (
        <p className="text-sm text-navy">
          Showing {ownOnly ? "your own portfolio" : "the whole firm"} (Audit, Tax and Secretarial).{" "}
          <Link href={`/monitor?filter=${filter}${pic ? `&pic=${pic}` : ""}${ownOnly ? "" : "&own=1"}`} className="font-semibold text-cobalt underline">
            {ownOnly ? "Show the whole firm" : "Show only my portfolio"}
          </Link>
          . Watching the firm gives no right to sign, approve or change a job.
        </p>
      )}

      <form className="flex flex-wrap items-end gap-3 text-sm" aria-label="Filter by person in charge">
        <input type="hidden" name="filter" value={filter} />
        {ownOnly && <input type="hidden" name="own" value="1" />}
        {detail.service !== "all" && <input type="hidden" name="service" value={detail.service} />}
        <label className="flex flex-col gap-1 text-navy">
          Financial year
          <select name="fy" defaultValue={fyYear ? String(fyYear) : ""} className={`${inputClass} !w-32`}>
            <option value="">All years</option>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-navy">
          Financial period (year end)
          <select name="period" defaultValue={detail.period} className={`${inputClass} !w-44`}>
            <option value="">All periods</option>
            {periodOptions.map((end) => (
              <option key={end} value={end}>
                {end.split("-").reverse().join("/")}
              </option>
            ))}
          </select>
        </label>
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
        {/* The less used filters are folded away; they still apply while closed, and the count says how many are on. */}
        <details className="basis-full">
          <summary className="cursor-pointer font-semibold text-cobalt">More filters{moreOn > 0 ? ` (${moreOn} on)` : ""}</summary>
          <div className="mt-2 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-navy">
            Year-end quarter
            <select name="fq" defaultValue={fq ? String(fq) : ""} className={`${inputClass} !w-44`}>
              <option value="">All quarters</option>
              <option value="1">January – March</option>
              <option value="2">April – June</option>
              <option value="3">July – September</option>
              <option value="4">October – December</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-navy">
            Company year end
            <select name="fye" defaultValue={fye ? String(fye) : ""} className={`${inputClass} !w-44`}>
              <option value="">All year ends</option>
              {fyeOptions.map((month) => (
                <option key={month} value={month}>
                  {FYE_MONTHS[month - 1]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-navy">
            Audit stage
            <select name="stage" defaultValue={detail.stage} className={`${inputClass} !w-44`}>
              <option value="">Any stage</option>
              <option value={STAGE_COMPLETED}>Completed (archived)</option>
              <option value={STAGE_NOT_OPENED}>Not opened</option>
              {stageOptions.map((stage) => (
                <option key={stage} value={stage}>
                  {stageLabel(stage as Parameters<typeof stageLabel>[0])}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-navy">
            Pre-Audit
            <select name="preaudit" defaultValue={detail.preaudit} className={`${inputClass} !w-44`}>
              <option value="">Any</option>
              <option value="NONE">Not started</option>
              <option value="DRAFT">Being prepared</option>
              <option value="SUBMITTED">Waiting for Manager</option>
              <option value="SENT_TO_PARTNER">Waiting for Partner</option>
              <option value="APPROVED">Approved</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-navy">
            Tax form
            <select name="form" defaultValue={detail.form} className={`${inputClass} !w-44`}>
              <option value="">All forms</option>
              {formOptions.map((form) => (
                <option key={form} value={form}>
                  {TAX_FORM_LABELS[form as keyof typeof TAX_FORM_LABELS] ?? form}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-navy">
            Secretarial
            <select name="secretarial" defaultValue={detail.secretarial} className={`${inputClass} !w-52`}>
              <option value="">Any</option>
              <option value="ack_pending">Report not acknowledged</option>
              <option value="mbrs_pending">MBRS not submitted</option>
              <option value="mbrs_done">MBRS submitted</option>
            </select>
          </label>
          </div>
        </details>
        <button type="submit" className={secondaryButtonClass}>
          Apply
        </button>
        <Link href={`/monitor?filter=${filter}${ownOnly ? "&own=1" : ""}${detail.service !== "all" ? `&service=${detail.service}` : ""}`} className="py-2 font-semibold text-cobalt underline">
          Clear filters
        </Link>
      </form>

      <section aria-label="Totals" className="rounded-lg border border-line bg-white p-3 text-sm text-navy">
        <p>
          <span className="font-semibold">{totals.companies}</span> {totals.companies === 1 ? "company" : "companies"} listed, each counted once ({totals.auditPeriods} open audit {totals.auditPeriods === 1 ? "period" : "periods"}, {totals.taxObligations} open tax{" "}
          {totals.taxObligations === 1 ? "obligation" : "obligations"}). {urgent > 0 && <strong className="text-alert">{urgent} need{urgent === 1 ? "s" : ""} attention (listed first). </strong>}{totals.complete} complete · {totals.outstanding} with obligations outstanding · {totals.notRecorded} with information not recorded.
          {(hasDetailFilters(detail) || fye > 0 || fq > 0 || fyYear > 0) && (
            <>
              {" "}
              <Link href={`/monitor?filter=${filter}${pic ? `&pic=${pic}` : ""}${ownOnly ? "&own=1" : ""}`} className="font-semibold text-cobalt underline">
                Clear the service and detail filters
              </Link>
            </>
          )}
        </p>
      </section>

      {commercial && (
        <section aria-label="Sales and agreed fees" className="flex flex-col gap-1 rounded-lg border border-line bg-white p-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-navy">Sales and agreed fees, year ending {planYear}</h2>
          <p className="text-sm text-navy">
            {listed.companies} {listed.companies === 1 ? "company" : "companies"} listed below, each counted once.
          </p>
          <SummaryLine summary={listed.summary} />
          <p className="text-xs text-navy/80">Carried forward is an earlier year&rsquo;s confirmed figure, shown only as a guide. Billing, timecost and payment status are not part of these figures.</p>
        </section>
      )}

      <DataTable>
        <thead>
          <tr>
            <th>Status</th>
            <th>Client</th>
            <th>PIC / Manager</th>
            {commercial && <CommercialHeads />}
            <th>Engagement</th>
            <th>Audit</th>
            <th>Next tax due</th>
            <th>Remark</th>
          </tr>
        </thead>
        <tbody>
          {shownRows.map((row) => (
            <tr key={row.client.id}>
              <td className="align-top">
                <div className="flex flex-col items-start gap-1">
                  <StatusPill tone={FLAG_TONE[row.flag]}>{FLAG_LABELS[row.flag]}</StatusPill>
                  {row.reasons.map((reason) => (
                    <span key={reason} className="text-xs text-navy/80">
                      {reason}
                    </span>
                  ))}
                  {row.afterFiling.length > 0 && (
                    <span className="mt-1 flex flex-col gap-0.5 rounded border border-gold px-1.5 py-1 text-xs text-gold-ink">
                      <span className="font-semibold">After filing</span>
                      {row.afterFiling.map((step) => (
                        <span key={step}>{step}</span>
                      ))}
                    </span>
                  )}
                </div>
              </td>
              <td className="align-top">
                <Link href={drawerHref("/monitor", raw, { clientId: row.client.id })} className="font-medium underline">
                  {row.client.name}
                </Link>{" "}
                <ClosureBadge closure={row.client.closureCase} />
                {row.client.auditJobs[0]?.xbrlGeneratedAt && (
                  <div className="text-xs text-navy/80">
                    Secretarial: report {row.client.auditJobs[0].reportAcknowledgedAt ? "acknowledged" : "not yet acknowledged"} · MBRS {row.client.auditJobs[0].mbrsSubmittedAt ? "submitted" : "not yet submitted"}
                  </div>
                )}
              </td>
              <td className="align-top">
                {(() => {
                  // Optional separate Audit or Tax team: the Audit filter shows the Audit team, the Tax filter the Tax team, All shows the shared team and notes any separate one. One row per company.
                  const sep = separate.get(row.client.id);
                  const only = detail.service === "audit" ? sep?.AUDIT : detail.service === "tax" ? sep?.TAX : undefined;
                  const partnerNames = only ? (only.partner ? [only.partner] : []) : [...new Set([row.client.partner?.name, ...row.client.signingPartners.map((p) => p.partner.name)].filter(Boolean))];
                  return (
                    <>
                      <div>{only ? picLine(only.pic, only.assisting, "No PIC") : picLine(row.client.senior?.name, row.client.assignedStaff.map((entry) => entry.staff.name), "No PIC")}</div>
                      <div className="text-xs text-navy/80">{only ? managerLabel(only.manager, only.joint.map((name) => ({ staff: { name } }))) ?? "No Manager" : managerLabel(row.client.manager?.name, row.client.jointManagers) ?? "No Manager"}</div>
                      <div className="text-xs text-navy/80">Partner: {partnerNames.join(", ") || "None"}</div>
                      {sep && !only && (
                        <div className="text-xs text-navy/80">
                          {sep.AUDIT ? `Audit team: ${sep.AUDIT.manager ?? "—"} / ${sep.AUDIT.pic ?? "—"}. ` : ""}
                          {sep.TAX ? `Tax team: ${sep.TAX.manager ?? "—"} / ${sep.TAX.pic ?? "—"}.` : ""}
                        </div>
                      )}
                    </>
                  );
                })()}
              </td>
              {commercial && <CommercialCells row={commercial.byClient.get(row.client.id)} />}
              <td className="align-top">
                <div className="flex flex-col items-start gap-1">
                  <span className="text-xs font-semibold text-navy">{OVERALL_LABELS[row.engagement.overall]}</span>
                  <details className="text-xs text-navy/80">
                    <summary className="cursor-pointer text-cobalt">Obligations ({row.engagement.items.filter((item) => item.status === "OUTSTANDING").length} outstanding)</summary>
                  {row.engagement.items
                    .filter((item) => detail.service === "all" || (detail.service === "audit" && item.key === "AUDIT") || (detail.service === "tax" && ["FORM_C", "MITRS", "OTHER_TAX"].includes(item.key)) || (detail.service === "secretarial" && item.key === "MBRS"))
                    .map((item) => (
                      <span key={item.key} className="text-xs text-navy/80">
                        {item.label}: {ITEM_LABELS[item.status]}
                        {item.status !== "NOT_APPLICABLE" && item.detail ? ` (${item.detail})` : ""}
                      </span>
                    ))}
                    {detail.period && periodLines(row.facts, detail.period).map((line) => (
                      <span key={line} className="text-xs font-semibold text-navy">
                        {line}
                      </span>
                    ))}
                  </details>
                </div>
              </td>
              <td className="align-top">
                {row.audit ? (
                  <div className="flex flex-col items-start gap-1">
                    {row.client.auditJobs.length > 1 && row.client.auditJobs[0] && <span className="text-xs font-semibold text-navy">{fyLabel(row.client.auditJobs[0], ambiguous)}</span>}
                    <span>{stageLabel(row.audit.stage)}</span>
                    <span className="text-xs text-navy/80">{row.audit.daysInStage}d in stage</span>
                    {row.client.auditJobs[0] && preAudits.get(row.client.auditJobs[0].id) && row.audit.stage === "PRE_AUDIT" && <span className="text-xs text-navy/80">Pre-Audit: {PRE_AUDIT_STATE_LABELS[preAudits.get(row.client.auditJobs[0].id)!.state].toLowerCase()}</span>}
                    {row.client.auditJobs.slice(1).map((other) => (
                      <span key={other.id} className="text-xs text-navy/80">
                        Also open: {fyLabel(other, ambiguous)} · {stageLabel(other.stage)}
                        {other.stage === "PRE_AUDIT" && preAudits.get(other.id) ? ` (${PRE_AUDIT_STATE_LABELS[preAudits.get(other.id)!.state].toLowerCase()})` : ""}
                      </span>
                    ))}
                  </div>
                ) : isAuditable(row.client) ? (
                  <StatusPill tone="gold">Job not opened</StatusPill>
                ) : (
                  <span className="text-xs text-navy/80">Tax only</span>
                )}
              </td>
              <td className="align-top">
                {row.next ? (
                  <div className="flex flex-col items-start gap-1">
                    <span>
                      {row.next.name}
                      {row.next.more > 0 && <span className="text-xs text-navy/80"> +{row.next.more} more</span>}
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
              <td className="min-w-64 align-top">
                <RemarkBlock
                  clientId={row.client.id}
                  latest={row.client.remarks[0] ?? null}
                  asked={row.client.remarkRequests[0] ?? null}
                  canAsk={canAskRemark(viewer, row.client)}
                  canWrite={canWriteRemark(viewer, row.client)}
                />
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={7} className="text-center text-navy/80">
                No clients here.
              </td>
            </tr>
          )}
        </tbody>
      </DataTable>
      {pages > 1 && (
        <nav className="flex items-center gap-3 text-sm" aria-label="Pages">
          {current > 1 && (
            <Link href={`${href(filter)}&page=${current - 1}`} className="font-semibold text-cobalt underline">
              Previous
            </Link>
          )}
          <span>
            Page {current} of {pages} · {rows.length} companies
          </span>
          {current < pages && (
            <Link href={`${href(filter)}&page=${current + 1}`} className="font-semibold text-cobalt underline">
              Next
            </Link>
          )}
        </nav>
      )}
      <p className="text-xs text-navy/80">
        Overdue: past a statutory date. Pre-Audit late: our own deadline has passed. Backlog: an older year still unfinished. Job not opened: no job created for the period.
        Needs attention: tax overdue or due within 14 days, an audit stuck over 14 days, or a Pre-Audit that is late.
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
