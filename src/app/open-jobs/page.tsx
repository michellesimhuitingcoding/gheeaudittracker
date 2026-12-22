import { ambiguousYears, fyLabel } from "@/lib/periods/label";
import { commercialOverview } from "@/lib/commercial/portfolio";
import { mayListFees } from "@/lib/commercial/permissions";
import { figureText } from "@/lib/commercial/rules";
import { managerLabel, managerIdsOf, JOINT_NOW, withJoint } from "@/lib/clients/manager-of";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FilterForm } from "@/app/clients/filter-form";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { PlansView } from "./plans-view";
import { PlanningTabsBar } from "@/components/planning-tabs";
import { Card, DataTable, StatusPill, ViewOnly, inputClass, labelClass, primaryButtonClass } from "@/components/ui";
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
import { OpenList, type OpenRow } from "./group-form";
import { openGroupAction, undoOpenedAction } from "./group-actions";
import { isJointOnly } from "@/lib/jobs/joint-decision";
import { OpenJobsForm } from "./open-jobs-form";
import { UndoButton } from "./undo-button";

export const metadata: Metadata = { title: "Job Planning & Allocation" };

type Search = Promise<{ manager?: string | string[]; client?: string | string[]; year?: string | string[]; month?: string | string[]; overdue?: string | string[]; view?: string | string[]; page?: string | string[]; bucket?: string | string[]; ye?: string | string[]; status?: string | string[] }>;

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
function Filters({ rows, month, overdue }: { rows: ToOpen[]; month: number | undefined; overdue: boolean }) {
  const inMonth = (number: number) => rows.filter((row) => Number(row.yearEnd.slice(5, 7)) === number).length;
  return (
    <nav aria-label="Filter by year end" className="flex flex-wrap items-center gap-2">
      <Link href={link({ overdue })} className={chipClass(!month)}>
        All year ends
      </Link>
      {MONTHS.map((name, index) =>
        inMonth(index + 1) > 0 || month === index + 1 ? (
          <Link key={name} href={link({ month: index + 1, overdue })} className={chipClass(month === index + 1)}>
            {name} ({inMonth(index + 1)})
          </Link>
        ) : null,
      )}
      <Link href={link({ month, overdue: !overdue })} className={`${chipClass(overdue)} ml-auto`}>
        Overdue only
      </Link>
    </nav>
  );
}

// The list for someone who cannot open jobs (the Master Admin reads it).
function ReadOnlyList({ rows, managerOf }: { rows: ToOpen[]; managerOf: Map<string, string> }) {
  if (rows.length === 0) return <p className="text-sm text-navy/80">Nothing is waiting to be opened.</p>;
  return (
    <DataTable>
      <thead>
        <tr>
          <th>Company</th>
          <th>Manager</th>
          <th>Job not opened</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={`${row.clientId} ${row.label}`}>
            <td>{row.client}</td>
            <td>{managerOf.get(row.clientId) ?? "No Manager yet"}</td>
            <td>
              {row.label}
              <span className="mt-1 block text-xs text-navy/80">{detailOf(row)}</span>
            </td>
            <td>
              <StatusPill tone={toneOf(row)}>{statusOf(row)}</StatusPill>
            </td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

const detailOf = (row: ToOpen) => `Year end ${day(row.yearEnd)}${row.due ? ` · submit by ${day(row.due)}` : ""}`;
const statusOf = (row: ToOpen) => (row.waiting === null ? STATUS[row.status][1] : `${STATUS[row.status][1]} · ${row.waiting} ${row.waiting === 1 ? "day" : "days"}`);
const toneOf = (row: ToOpen): "alert" | "gold" | "muted" => (row.status === "overdue" || (row.waiting ?? 0) >= WAITING_RED_DAYS ? "alert" : STATUS[row.status][0] === "gold" ? "gold" : "muted");

// The form for one company, with the jobs waiting for that year already ticked.
async function OpenFor({ viewer, clientId, year, rows }: { viewer: { id: string; role: Role }; clientId: string; year: number; rows: ToOpen[] }) {
  const client = await db.client.findUnique({
    where: { id: clientId },
    include: {
      jointManagers: JOINT_NOW,
      signingPartners: { select: { partnerId: true } },
      assignedStaff: { select: { staffId: true, retainedForPeriodId: true } },
      auditJobs: { orderBy: [{ year: "desc" }, { period: { endsOn: "desc" } }], select: { id: true, year: true, clientId: true, period: { select: { endsOn: true } }, stage: true } },
      taxJobs: { orderBy: [{ periodEnd: "desc" }, { form: "asc" }], select: { id: true, form: true, title: true, periodEnd: true, stage: true } },
    },
  });
  if (!client || !canCreateAuditJob(viewer, withJoint(client))) return null;

  const jointOnly = await isJointOnly(viewer, clientId);
  const ambiguous = await ambiguousYears();
  const assignedStaffIds = client.assignedStaff.filter((row) => !row.retainedForPeriodId).map((row) => row.staffId);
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
            joint={jointOnly ? { yearEnd: [...new Set(waiting.map((row) => row.yearEnd))].length === 1 ? waiting[0]?.yearEnd : undefined } : undefined}
          />
        ) : (
          <p className="text-sm text-navy/80">This company has no audit or tax service.</p>
        )}
        {hasTax && audited && <p className="text-sm text-navy/80">Form C opens by itself once the audit is finalised.</p>}
        {!hasTax && <p className="text-sm text-navy/80">To open tax jobs, tick the Tax service under Client details.</p>}
      </Card>

      {(client.auditJobs.length > 0 || client.taxJobs.length > 0) && (
        <Card title="Jobs already open">
          <ul className="flex flex-col divide-y divide-line text-sm">
            {[
              ...client.auditJobs.map((job) => ({ id: job.id, href: `/jobs/${job.id}`, label: `Audit ${fyLabel(job, ambiguous)}`, stage: stageLabel(job.stage) })),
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
  const view = one(search.view) === "plans" ? "plans" : "open";
  const switcher = (
    <nav aria-label="Job Planning views" className="flex flex-wrap gap-2 text-sm">
      {[["open", "Jobs to open", "/open-jobs"], ["plans", "Next-period plans (preview)", "/open-jobs?view=plans"]].map(([key, label, link]) => (
        <Link key={key} href={link} aria-current={key === view ? "page" : undefined} className={`rounded-full border px-3 py-1 ${key === view ? "border-navy bg-navy text-white" : "border-line text-navy hover:border-cobalt"}`}>
          {label}
        </Link>
      ))}
    </nav>
  );
  if (view === "plans") {
    const pageNo = Math.max(1, Math.min(500, Number.parseInt(one(search.page) ?? "1", 10) || 1));
    const bucketRaw = one(search.bucket);
    const bucket = bucketRaw === "CURRENT" || bucketRaw === "HISTORICAL" || bucketRaw === "EXCEPTION" ? bucketRaw : "FUTURE";
    const yearEnd = /^\d{4}-\d{2}-\d{2}$/.test(one(search.ye) ?? "") ? one(search.ye)! : "";
    const status = ["decide", "plan", "carry"].includes(one(search.status) ?? "") ? one(search.status)! : "";
    return (
      <div className="flex flex-col gap-4">
        {switcher}
        <PlansView viewer={viewer} filters={{ bucket, yearEnd, status, page: pageNo }} />
      </div>
    );
  }
  const { companies, rows: everyRow } = await toOpenFor(viewer);
  const canOpen = canOpenJobs(viewer.role);
  // Partners and the Master Admin read every Manager's list and can narrow it to one Manager.
  const managerOf = new Map(companies.map((company) => [company.id, managerLabel(company.manager?.name, company.jointManagers) ?? ""]));
  const managerChoices = [
    ...new Map(
      companies.flatMap((company) => [
        ...(company.managerId ? [[company.managerId, company.manager?.name ?? ""] as const] : []),
        ...company.jointManagers.map((row) => [row.staffId, row.staff.name] as const),
      ]),
    ).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1]));
  const managerFilter = canOpen ? undefined : one(search.manager);
  // A company is on a Manager's list whether they are its primary or a joint Manager, and is listed once.
  const companyManagerIds = new Map(companies.map((company) => [company.id, managerIdsOf({ managerId: company.managerId, jointManagerIds: company.jointManagers.map((row) => row.staffId) }).length > 0 ? managerIdsOf({ managerId: company.managerId, jointManagerIds: company.jointManagers.map((row) => row.staffId) }) : ["none"]]));
  const all = managerFilter ? everyRow.filter((row) => companyManagerIds.get(row.clientId)?.includes(managerFilter)) : everyRow;
  const chosen = one(search.client);
  const asked = Number(one(search.year));
  const year = Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : new Date().getFullYear();
  const askedMonth = Number(one(search.month));
  const month = Number.isInteger(askedMonth) && askedMonth >= 1 && askedMonth <= 12 ? askedMonth : undefined;
  const overdue = one(search.overdue) === "1";
  const rows = all.filter((row) => (!month || Number(row.yearEnd.slice(5, 7)) === month) && (!overdue || row.status === "overdue"));
  const count = (status: ToOpen["status"]) => all.filter((row) => row.status === status).length;
  const seniorOf = new Map(companies.map((company) => [company.id, company.seniorId ?? ""]));
  // Sales and agreed fees for the year of each job, for the Manager's own companies. Each state stays distinct.
  const years = [...new Set(rows.map((row) => row.year))];
  const overviews = mayListFees(viewer.role) ? new Map(await Promise.all(years.map(async (y) => [y, await commercialOverview(viewer, y)] as const))) : null;
  const openRows: OpenRow[] = rows.map((row) => ({
    key: `${row.clientId}|${row.year}|${row.yearEnd}|${row.form ?? ""}`,
    yearEnd: row.yearEnd,
    clientId: row.clientId,
    client: row.client,
    year: row.year,
    form: row.form,
    label: row.label,
    detail: detailOf(row),
    status: statusOf(row),
    tone: toneOf(row),
    hint: row.lastCounts.length > 0 ? `Last year: ${row.lastCounts.join(" · ")}` : null,
    warning: needsCountPlan(row) ? `Year end in ${row.yearEndIn} days. Open the job and assign staff for the count.` : null,
    seniorId: seniorOf.get(row.clientId) ?? "",
    commercial: (() => {
      const figures = overviews?.get(row.year)?.byClient.get(row.clientId);
      return figures ? { sales: figureText(figures.sales), audit: figureText(figures.audit), tax: figureText(figures.tax) } : undefined;
    })(),
  }));
  const people = canOpen ? await clientPeopleOptions() : null;
  const today = canOpen ? await openedToday(viewer) : [];

  return (
    <div className="flex flex-col gap-6">
      {switcher}
      <div className="flex max-w-6xl flex-col gap-4">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title={`To open · ${count("overdue")} overdue, ${count("now")} to open now, ${count("plan")} to plan ahead`}>
            <Filters rows={all} month={month} overdue={overdue} />
            {canOpen && people ? (
              <OpenList
                action={openGroupAction}
                rows={openRows}
                seniors={people.seniors}
                assignable={people.assignable}
                counts={COUNTS.map((item) => ({ value: item.kind, label: item.label }))}
              />
            ) : (
              <>
                <ViewOnly>View only. Partners and the Master Admin read every Manager&apos;s list. Only the company&apos;s Manager opens jobs or assigns staff.</ViewOnly>
                <FilterForm>
                  <label className="flex flex-col gap-1 text-navy">
                    Manager
                    <select name="manager" defaultValue={managerFilter ?? ""} className={inputClass + " !w-60"}>
                      <option value="">All Managers</option>
                      {managerChoices.map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                      <option value="none">No Manager yet</option>
                    </select>
                  </label>
                  {managerFilter && (
                    <Link href="/open-jobs" className="py-2 text-navy/80 underline">
                      Clear
                    </Link>
                  )}
                </FilterForm>
                <ReadOnlyList rows={rows} managerOf={managerOf} />
              </>
            )}
          </Card>
          {today.length > 0 && (
            <details className="rounded-lg border border-line bg-white text-sm text-navy">
              <summary className="cursor-pointer px-4 py-3 font-semibold">Opened by you today ({today.length}). Open this to undo one.</summary>
              <div className="flex flex-col gap-2 border-t border-line p-4">
                <p className="text-navy/80">A job can be undone today, as long as nothing has been done on it. Who was put in charge stays.</p>
                <ul className="flex flex-col divide-y divide-line">
                  {today.map((job) => (
                    <li key={`${job.kind}-${job.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span>
                        <span className="font-medium">{job.client}</span> · {job.label}
                      </span>
                      {job.undoable ? (
                        <UndoButton action={undoOpenedAction.bind(null, job.kind, job.id)} />
                      ) : (
                        <span className="text-sm text-navy/80">Work has started, so this cannot be undone.</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          )}
          {canOpen && (
            <details open={!chosen && all.length === 0} className="text-sm text-navy">
              <summary className="cursor-pointer font-medium text-cobalt underline">Need a job that is not in the list? (extra tax forms, other services)</summary>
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
          <div className="min-w-0">
            <OpenFor viewer={viewer} clientId={chosen} year={year} rows={all} />
          </div>
        )}
      </div>
    </div>
  );
}

export default function OpenJobsPage({ searchParams }: PageProps<"/open-jobs">) {
  return (
    <PageShell title="Job Planning & Allocation">
      <Suspense fallback={null}>
        <PlanningTabsBar active="planning" />
      </Suspense>
      <Suspense fallback={null}>
        <OpenJobs searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
