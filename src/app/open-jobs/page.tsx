import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable, StatusPill, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import type { Role, TaxForm } from "@/generated/prisma/enums";
import { clientPeopleOptions } from "@/lib/clients/queries";
import { COUNTS } from "@/lib/counts/kinds";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { openedToday } from "@/lib/jobs/group-open";
import { canCreateAuditJob, isAuditable } from "@/lib/jobs/service";
import { stageLabel } from "@/lib/jobs/stages";
import { WAITING_RED_DAYS, needsCountPlan, type ToOpen } from "@/lib/jobs/to-open";
import { canOpenJobs, canUseOpenJobs, toOpenFor } from "@/lib/jobs/to-open-service";
import { OTHER_SERVICE_IDEAS, TAX_FORM_GROUPS, TAX_FORM_LABELS, TAX_FORM_NAMES, mainFormFor, taxStageName } from "@/lib/tax/forms";
import { taxFormName } from "@/lib/tax/summary";
import { openJobsAction } from "../clients/actions";
import { GROUP_FORM_ID, GroupOpenForm, type GroupRow } from "./group-form";
import { openGroupAction, undoOpenedAction } from "./group-actions";
import { OpenJobsForm } from "./open-jobs-form";

export const metadata: Metadata = { title: "Open jobs" };

type Search = Promise<{ client?: string | string[]; year?: string | string[]; month?: string | string[]; overdue?: string | string[] }>;

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);
const day = (date: string) => formatDate(new Date(`${date}T00:00:00Z`));

const STATUS = { overdue: ["alert", "Overdue"], now: ["gold", "Open now"], plan: ["muted", "Plan ahead"] } as const;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// The filters keep each other and the chosen company.
const link = (params: { month?: number; overdue?: boolean; client?: string; year?: number }) => {
  const query = new URLSearchParams();
  if (params.month) query.set("month", String(params.month));
  if (params.overdue) query.set("overdue", "1");
  if (params.client) query.set("client", params.client);
  if (params.year) query.set("year", String(params.year));
  const text = query.toString();
  return text ? `/open-jobs?${text}` : "/open-jobs";
};

const chipClass = (on: boolean) =>
  `rounded-full border px-3 py-1 text-xs font-semibold ${on ? "border-navy bg-navy text-gold" : "border-line bg-white text-navy hover:border-cobalt"}`;

// The year-end month and the overdue switch.
function Filters({ rows, month, overdue, chosen }: { rows: ToOpen[]; month: number | undefined; overdue: boolean; chosen: { client?: string; year?: number } }) {
  const inMonth = (number: number) => rows.filter((row) => Number(row.yearEnd.slice(5, 7)) === number).length;
  return (
    <nav aria-label="Filter by year end" className="flex flex-wrap items-center gap-2">
      <Link href={link({ overdue, ...chosen })} className={chipClass(!month)}>
        All year ends
      </Link>
      {MONTHS.map((name, index) =>
        inMonth(index + 1) > 0 || month === index + 1 ? (
          <Link key={name} href={link({ month: index + 1, overdue, ...chosen })} className={chipClass(month === index + 1)}>
            {name} ({inMonth(index + 1)})
          </Link>
        ) : null,
      )}
      <Link href={link({ month, overdue: !overdue, ...chosen })} className={`${chipClass(overdue)} ml-auto`}>
        Overdue only
      </Link>
    </nav>
  );
}

// The companies not yet opened: overdue first, then open now, then plan ahead.
function ToOpenList({ rows, canOpen, keep }: { rows: ToOpen[]; canOpen: boolean; keep: { month?: number; overdue: boolean } }) {
  const pickKey = (row: ToOpen) => `${row.clientId}|${row.year}|${row.form ?? ""}`;
  if (rows.length === 0) return <p className="text-sm text-navy/70">Nothing is waiting to be opened.</p>;
  return (
    <DataTable>
      <thead>
        <tr>
          {canOpen && <th className="w-8" />}
          <th>Company</th>
          <th>Job not opened</th>
          <th>Waiting</th>
          <th>Status</th>
          {canOpen && <th />}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={`${row.clientId} ${row.label}`}>
            {canOpen && (
              <td>
                <input type="checkbox" name="pick" value={pickKey(row)} form={GROUP_FORM_ID} aria-label={`Tick ${row.client}, ${row.label}`} className="h-4 w-4" />
              </td>
            )}
            <td className="min-w-44">
              {row.client}
              {row.lastCounts.length > 0 && <span className="mt-1 block text-xs text-navy/70">Last year: {row.lastCounts.join(" · ")}</span>}
              {needsCountPlan(row) && (
                <span className="mt-1 block text-xs font-semibold text-gold-ink">
                  Year end in {row.yearEndIn} days. Open the job and assign staff for the count.
                </span>
              )}
            </td>
            <td className="min-w-40">
              {row.label}
              <span className="mt-1 block text-xs text-navy/70">
                Year end {day(row.yearEnd)}
                {row.due && ` · submit by ${day(row.due)}`}
              </span>
            </td>
            <td className="whitespace-nowrap">
              {row.waiting === null ? (
                "—"
              ) : row.waiting >= WAITING_RED_DAYS ? (
                <StatusPill tone="alert">{row.waiting} days</StatusPill>
              ) : (
                `${row.waiting} ${row.waiting === 1 ? "day" : "days"}`
              )}
            </td>
            <td>
              <StatusPill tone={STATUS[row.status][0]}>{STATUS[row.status][1]}</StatusPill>
            </td>
            {canOpen && (
              <td>
                <Link href={link({ ...keep, client: row.clientId, year: row.year }) + "#open"} className="font-semibold text-cobalt underline">
                  Open
                </Link>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

// The form for one company, with the jobs waiting for that year already ticked.
async function OpenFor({ viewer, clientId, year, rows }: { viewer: { id: string; role: Role }; clientId: string; year: number; rows: ToOpen[] }) {
  const client = await db.client.findUnique({
    where: { id: clientId },
    include: {
      signingPartners: { select: { partnerId: true } },
      assignedStaff: { select: { staffId: true } },
      auditJobs: { orderBy: { year: "desc" }, select: { id: true, year: true, stage: true } },
      taxJobs: { orderBy: [{ periodEnd: "desc" }, { form: "asc" }], select: { id: true, form: true, title: true, periodEnd: true, stage: true } },
    },
  });
  if (!client || !canCreateAuditJob(viewer, client)) return null;

  const assignedStaffIds = client.assignedStaff.map((row) => row.staffId);
  const people = await clientPeopleOptions({ ...client, signingPartnerIds: client.signingPartners.map((row) => row.partnerId), assignedStaffIds });
  const audited = isAuditable(client);
  const hasTax = client.services.includes("TAX");
  const waiting = rows.filter((row) => row.clientId === client.id && row.year === year);
  const due = waiting.flatMap((row) => (row.form ? [row.form] : []));
  const advance: TaxForm = client.entityType === "SDN_BHD" || client.entityType === "PLT" ? "CP204" : "CP500";
  // The forms opened with most years' work, and any waiting to be opened; the rest are in the list beside them.
  const ticks: TaxForm[] = [...new Set([...(audited ? [] : [mainFormFor(client.entityType)]), advance, "FORM_E" as const, ...due])];
  const formLabel = (form: TaxForm) => (form === "OTHER" ? TAX_FORM_LABELS[form] : `${TAX_FORM_LABELS[form]} — ${TAX_FORM_NAMES[form]}`);

  return (
    <div id="open" className="flex scroll-mt-20 flex-col gap-6">
      <Card title={`Open jobs: ${client.name}`}>
        {audited || hasTax ? (
          <OpenJobsForm
            key={`${client.id} ${year}`}
            action={openJobsAction.bind(null, client.id)}
            year={year}
            audit={audited ? { ticked: waiting.some((row) => !row.form) } : undefined}
            tax={
              hasTax
                ? {
                    ticks: ticks.map((form) => ({ value: form, label: TAX_FORM_LABELS[form], ticked: due.includes(form) })),
                    groups: TAX_FORM_GROUPS.map((group) => ({
                      label: group.label,
                      options: group.forms.filter((form) => !ticks.includes(form)).map((form) => ({ value: form, label: formLabel(form) })),
                    })).filter((group) => group.options.length > 0),
                    ideas: OTHER_SERVICE_IDEAS,
                  }
                : undefined
            }
            counts={audited ? COUNTS.map((count) => ({ value: count.kind, label: count.label, needed: false })) : undefined}
            team={{ seniors: people.seniors, assignable: people.assignable, seniorId: client.seniorId, assignedStaffIds }}
          />
        ) : (
          <p className="text-sm text-navy/70">This company has no audit or tax service.</p>
        )}
        {hasTax && audited && <p className="text-sm text-navy/70">Form C opens by itself once the audit is finalised.</p>}
        {!hasTax && <p className="text-sm text-navy/70">To open tax jobs, tick the Tax service under Client details.</p>}
      </Card>

      {(client.auditJobs.length > 0 || client.taxJobs.length > 0) && (
        <Card title="Jobs already open">
          <ul className="flex flex-col divide-y divide-line text-sm">
            {[
              ...client.auditJobs.map((job) => ({ id: job.id, href: `/jobs/${job.id}`, label: `Audit FY ${job.year}`, stage: stageLabel(job.stage) })),
              ...client.taxJobs.map((job) => ({
                id: job.id,
                href: `/tax-jobs/${job.id}`,
                label: `${taxFormName(job)} · year end ${formatDate(job.periodEnd)}`,
                stage: taxStageName(job.stage, job.form, client.entityType),
              })),
            ].map((job) => (
              <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link href={job.href} className="font-medium text-navy underline hover:text-cobalt">
                  {job.label}
                </Link>
                <StatusPill tone="muted">{job.stage}</StatusPill>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

async function OpenJobs({ searchParams }: { searchParams: Search }) {
  const viewer = await requireStaff();
  if (!canUseOpenJobs(viewer.role)) return <NoPermission />;
  const search = await searchParams;
  const { companies, rows: all } = await toOpenFor(viewer);
  const canOpen = canOpenJobs(viewer.role);
  const chosen = one(search.client);
  const asked = Number(one(search.year));
  const year = Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : new Date().getFullYear();
  const askedMonth = Number(one(search.month));
  const month = Number.isInteger(askedMonth) && askedMonth >= 1 && askedMonth <= 12 ? askedMonth : undefined;
  const overdue = one(search.overdue) === "1";
  const rows = all.filter((row) => (!month || Number(row.yearEnd.slice(5, 7)) === month) && (!overdue || row.status === "overdue"));
  const count = (status: ToOpen["status"]) => all.filter((row) => row.status === status).length;
  const keep = { month, overdue };
  const seniorOf = new Map(companies.map((company) => [company.id, company.seniorId ?? ""]));
  const groupRows: GroupRow[] = rows.map((row) => ({
    key: `${row.clientId}|${row.year}|${row.form ?? ""}`,
    clientId: row.clientId,
    client: row.client,
    year: row.year,
    form: row.form,
    label: row.label,
    seniorId: seniorOf.get(row.clientId) ?? "",
  }));
  const people = canOpen ? await clientPeopleOptions() : null;
  const today = canOpen ? await openedToday(viewer) : [];

  return (
    <div className="flex flex-col gap-6">
      <div className={chosen && canOpen ? "grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]" : "max-w-5xl"}>
        <div className="flex min-w-0 flex-col gap-4">
          <Card title={`To open · ${count("overdue")} overdue, ${count("now")} to open now, ${count("plan")} to plan ahead`}>
            <Filters rows={all} month={month} overdue={overdue} chosen={{ client: chosen, year: chosen ? year : undefined }} />
            <ToOpenList rows={rows} canOpen={canOpen} keep={keep} />
            {!canOpen && <p className="text-sm text-navy/70">View only.</p>}
          </Card>
          {people && (
            <GroupOpenForm
              action={openGroupAction}
              rows={groupRows}
              seniors={people.seniors}
              assignable={people.assignable}
              counts={groupRows.some((row) => row.form === null) ? COUNTS.map((count) => ({ value: count.kind, label: count.label })) : []}
            />
          )}
          {today.length > 0 && (
            <Card title="Opened by you today">
              <p className="text-sm text-navy/75">Changed your mind? A job can be undone today, as long as nothing has been done on it. Who was put in charge stays.</p>
              <ul className="flex flex-col divide-y divide-line text-sm">
                {today.map((job) => (
                  <li key={`${job.kind}-${job.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-medium">{job.client}</span> · {job.label}
                    </span>
                    <form action={undoOpenedAction.bind(null, job.kind, job.id)}>
                      <button type="submit" className={secondaryButtonClass}>
                        Undo
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {canOpen && (
            <details open={!chosen && all.length === 0} className="text-sm text-navy">
              <summary className="cursor-pointer font-medium text-cobalt underline">Open a job for a company that is not listed</summary>
              <form className="mt-2 flex flex-wrap items-end gap-3">
                <label className={labelClass}>
                  Company
                  <select key={chosen} name="client" defaultValue={chosen ?? ""} required className={`${inputClass} !w-80`}>
                    <option value="" disabled>
                      Choose a company
                    </option>
                    {companies.map((company) => (
                      <option key={company.id} value={company.id}>
                        {company.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className={primaryButtonClass}>
                  Show
                </button>
              </form>
            </details>
          )}
        </div>
        {canOpen && chosen && (
          <div className="min-w-0 xl:sticky xl:top-4">
            <OpenFor viewer={viewer} clientId={chosen} year={year} rows={all} />
          </div>
        )}
      </div>
    </div>
  );
}

export default function OpenJobsPage({ searchParams }: PageProps<"/open-jobs">) {
  return (
    <PageShell title="Open jobs">
      <Suspense fallback={null}>
        <OpenJobs searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
