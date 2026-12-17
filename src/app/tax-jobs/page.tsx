import type { Metadata } from "next";
import { isTaxJobFinished } from "@/lib/tax/forms";
import Link from "next/link";
import { Suspense } from "react";
import { ClosureBadge } from "@/components/closure-badge";
import { PageShell } from "@/components/page-shell";
import { JobsTabs } from "@/components/jobs-tabs";
import { Card, DataTable, StatusPill } from "@/components/ui";
import { clientListFilter } from "@/lib/clients/permissions";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import {
  TAX_FILTERS,
  TAX_FILTER_LABELS,
  TAX_FORM_LABELS,
  taxStageName,
  daysUntil,
  dueTone,
  inTaxFilter,
  parseTaxFilter,
} from "@/lib/tax/forms";
import { canOpenFormEJobs } from "@/lib/tax/permissions";
import { openFormEJobsAction } from "./actions";
import { OpenFormEForm } from "./tax-forms";

export const metadata: Metadata = { title: "Jobs" };

type Search = { filter?: string | string[]; done?: string | string[] };
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

async function TaxJobs({ searchParams }: { searchParams: Promise<Search> }) {
  const viewer = await requireStaff();
  const search = await searchParams;
  const filter = parseTaxFilter(first(search.filter));
  const showDone = first(search.done) === "1";
  const today = todayInMyt();

  // Staff see their own clients' tax jobs and Managers those they manage or sourced.
  const all = await db.taxJob.findMany({
    where: { client: clientListFilter(viewer) ?? { id: "none" } },
    include: {
      client: { select: { id: true, name: true, entityType: true, closureCase: { where: { withdrawnAt: null }, select: { type: true, stage: true } }, manager: { select: { name: true } }, senior: { select: { name: true } } } },
    },
  });
  const open = all.filter((job) => showDone || !isTaxJobFinished(job));
  const jobs = open
    .filter((job) => inTaxFilter(filter, job))
    .sort((a, b) => {
      const da = a.dueDate?.getTime() ?? Number.POSITIVE_INFINITY;
      const db_ = b.dueDate?.getTime() ?? Number.POSITIVE_INFINITY;
      return da - db_ || a.client.name.localeCompare(b.client.name);
    });
  const count = (key: (typeof TAX_FILTERS)[number]) => open.filter((job) => inTaxFilter(key, job)).length;
  const href = (key: string, done = showDone) => `/tax-jobs?filter=${key}${done ? "&done=1" : ""}`;

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="Tax job filters">
        {TAX_FILTERS.map((key) => (
          <Link
            key={key}
            href={href(key)}
            className={`rounded-full border px-4 py-1.5 font-medium ${
              filter === key ? "border-navy bg-navy text-white" : "border-line bg-white text-navy hover:border-cobalt"
            }`}
          >
            {TAX_FILTER_LABELS[key]} · {count(key)}
          </Link>
        ))}
        <Link href={href(filter, !showDone)} className="ml-auto text-navy underline hover:text-cobalt">
          {showDone ? "Hide finished jobs" : "Show finished jobs"}
        </Link>
      </nav>

      <DataTable>
        <thead>
          <tr>
            <th>Client</th>
            <th>Form</th>
            <th>Year end</th>
            <th>Due date</th>
            <th>Stage</th>
            <th>Submitted</th>
            <th>MITRS</th>
            <th>Manager</th>
            <th>PIC</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => {
            const due = job.dueDate ? job.dueDate.toISOString().slice(0, 10) : null;
            const days = due ? daysUntil(due, today) : null;
            return (
              <tr key={job.id}>
                <td>
                  <Link href={`/tax-jobs/${job.id}`} className="font-medium text-navy underline hover:text-cobalt">
                    {job.client.name}
                  </Link>{" "}
                  <ClosureBadge closure={job.client.closureCase} />
                </td>
                <td>{job.title ? `${TAX_FORM_LABELS[job.form]}: ${job.title}` : TAX_FORM_LABELS[job.form]}</td>
                <td>{formatDate(job.periodEnd)}</td>
                <td>
                  {due && job.dueDate ? (
                    <span className="flex flex-wrap items-center gap-2">
                      {formatDate(job.dueDate)}
                      {!isTaxJobFinished(job) && days !== null && (
                        <StatusPill tone={dueTone(days)}>{days < 0 ? `${-days}d overdue` : `${days}d left`}</StatusPill>
                      )}
                      {job.dueDateEditedAt && <span className="text-xs text-navy/60">edited</span>}
                    </span>
                  ) : (
                    <span className="text-navy/60">Not set</span>
                  )}
                </td>
                <td>
                  <StatusPill tone={isTaxJobFinished(job) ? "cobalt" : job.stage === "DOCS_IN" ? "muted" : "gold"}>
                    {taxStageName(job.stage, job.form, job.client.entityType)}
                  </StatusPill>
                </td>
                <td className="whitespace-nowrap">{job.submittedOn ? formatDate(job.submittedOn) : "—"}</td>
                <td className="whitespace-nowrap">{job.mitrsUploadedAt ? formatDate(job.mitrsUploadedAt) : "—"}</td>
                <td>{job.client.manager?.name ?? "—"}</td>
                <td>{job.client.senior?.name ?? "—"}</td>
              </tr>
            );
          })}
          {jobs.length === 0 && (
            <tr>
              <td colSpan={9} className="text-navy/70">
                No tax jobs here. Open one from a client&rsquo;s page.
              </td>
            </tr>
          )}
        </tbody>
      </DataTable>

      {canOpenFormEJobs(viewer.role) && (
        <Card title="Form E (employer's return)">
          <p className="text-sm text-navy/80">
            Form E jobs open by themselves from 1 February for every active client that has employees, or an E number, and
            where we file it (a client with an E number but no staff gets an empty return). Use this button only to open them
            early or to catch up. Jobs already open are left alone. Set the Form E fields on each client&rsquo;s page.
          </p>
          <OpenFormEForm action={openFormEJobsAction} defaultYear={Number(today.slice(0, 4)) - (today.slice(5, 7) < "07" ? 1 : 0)} />
        </Card>
      )}
    </div>
  );
}

export default function TaxJobsPage({ searchParams }: PageProps<"/tax-jobs">) {
  return (
    <PageShell title="Jobs">
      <Suspense fallback={null}>
        <JobsTabs active="tax" />
      </Suspense>
      <Suspense fallback={null}>
        <TaxJobs searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
