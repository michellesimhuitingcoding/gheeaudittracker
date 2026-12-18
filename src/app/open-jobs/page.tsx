import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable, StatusPill, inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import type { Role, TaxForm } from "@/generated/prisma/enums";
import { clientPeopleOptions } from "@/lib/clients/queries";
import { COUNTS } from "@/lib/counts/kinds";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { canCreateAuditJob, isAuditable } from "@/lib/jobs/service";
import { stageLabel } from "@/lib/jobs/stages";
import type { ToOpen } from "@/lib/jobs/to-open";
import { canOpenJobs, canUseOpenJobs, toOpenFor } from "@/lib/jobs/to-open-service";
import { OTHER_SERVICE_IDEAS, TAX_FORM_GROUPS, TAX_FORM_LABELS, TAX_FORM_NAMES, mainFormFor, taxStageName } from "@/lib/tax/forms";
import { taxFormName } from "@/lib/tax/summary";
import { openJobsAction } from "../clients/actions";
import { OpenJobsForm } from "./open-jobs-form";

export const metadata: Metadata = { title: "Open jobs" };

type Search = Promise<{ client?: string | string[]; year?: string | string[] }>;

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);
const day = (date: string) => formatDate(new Date(`${date}T00:00:00Z`));

const STATUS = { overdue: ["alert", "Overdue"], now: ["gold", "Open now"], plan: ["muted", "Plan ahead"] } as const;

// The companies not yet opened, a year end at a time.
function ToOpenList({ rows, canOpen }: { rows: ToOpen[]; canOpen: boolean }) {
  if (rows.length === 0) return <p className="text-sm text-navy/70">Nothing is waiting to be opened.</p>;
  const groups = new Map<string, ToOpen[]>();
  for (const row of rows) groups.set(row.yearEnd, [...(groups.get(row.yearEnd) ?? []), row]);
  return (
    <div className="flex flex-col gap-4">
      {[...groups].map(([yearEnd, group]) => {
        const companies = new Set(group.map((row) => row.clientId)).size;
        return (
          <section key={yearEnd} className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-navy">
              Year end {day(yearEnd)} · {companies} {companies === 1 ? "company" : "companies"}
            </h3>
            <DataTable>
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Job not opened</th>
                  <th>Must be submitted by</th>
                  <th>Status</th>
                  {canOpen && <th />}
                </tr>
              </thead>
              <tbody>
                {group.map((row) => (
                  <tr key={`${row.clientId} ${row.label}`}>
                    <td>{row.client}</td>
                    <td>{row.label}</td>
                    <td className="whitespace-nowrap">{row.due ? day(row.due) : "—"}</td>
                    <td>
                      <StatusPill tone={STATUS[row.status][0]}>{STATUS[row.status][1]}</StatusPill>
                    </td>
                    {canOpen && (
                      <td>
                        <Link href={`/open-jobs?client=${row.clientId}&year=${row.year}#open`} className="font-semibold text-cobalt underline">
                          Open
                        </Link>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </section>
        );
      })}
    </div>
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
            counts={audited ? COUNTS.map((count) => ({ value: count.kind, label: count.label, needed: client[count.flag] })) : undefined}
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
  const { companies, rows } = await toOpenFor(viewer);
  const canOpen = canOpenJobs(viewer.role);
  const chosen = one(search.client);
  const asked = Number(one(search.year));
  const year = Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : new Date().getFullYear();
  const count = (status: ToOpen["status"]) => rows.filter((row) => row.status === status).length;

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <Card title={`To open · ${count("overdue")} overdue, ${count("now")} to open now, ${count("plan")} to plan ahead`}>
        <ToOpenList rows={rows} canOpen={canOpen} />
        {!canOpen && <p className="text-sm text-navy/70">View only.</p>}
      </Card>
      {canOpen && (
        <form className="flex flex-wrap items-end gap-3 text-sm">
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
      )}
      {canOpen && chosen && <OpenFor viewer={viewer} clientId={chosen} year={year} rows={rows} />}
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
