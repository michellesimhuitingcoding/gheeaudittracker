import type { Metadata } from "next";
import { picLine } from "@/lib/clients/pic-line";
import { stillOurClient } from "@/lib/clients/working";
import { isTaxJobFinished } from "@/lib/tax/forms";
import { DespatchFlag } from "@/components/despatch-flag";
import { despatchPending } from "@/lib/jobs/despatch-flag";
import Link from "next/link";
import { Suspense } from "react";
import { ClosureBadge } from "@/components/closure-badge";
import { PageShell } from "@/components/page-shell";
import { JobsTabs } from "@/components/jobs-tabs";
import { Card, DataTable, StatusPill } from "@/components/ui";
import { NoPermission } from "@/components/no-permission";
import { clientListFilter } from "@/lib/clients/permissions";
import { isSecretarialRole } from "@/lib/roles";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import {
  TAX_FILTERS,
  TAX_FILTER_LABELS,
  TAX_FORM_LABELS,
  taxStageName,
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
  if (isSecretarialRole(viewer.role)) return <NoPermission />;
  const search = await searchParams;
  const filter = parseTaxFilter(first(search.filter));
  const showDone = first(search.done) === "1";
  const today = todayInMyt();

  // Staff see their own clients' tax jobs and Managers those they manage or sourced.
  const all = await db.taxJob.findMany({
    where: { client: { AND: [clientListFilter(viewer) ?? { id: "none" }, stillOurClient] } },
    include: {
      stageChanges: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
      client: { select: { id: true, name: true, entityType: true, closureCase: { where: { withdrawnAt: null }, select: { type: true, stage: true } }, manager: { select: { name: true } }, senior: { select: { name: true } }, assignedStaff: { select: { staff: { select: { name: true } } } } } },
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
        <Link href="/cp204" className="ml-auto rounded-full border border-gold bg-gold/15 px-4 py-1.5 font-semibold text-navy hover:border-navy">
          CP204 follow-up
        </Link>
        <Link href={href(filter, !showDone)} className="text-navy underline hover:text-cobalt">
          {showDone ? "Hide finished jobs" : "Show finished jobs"}
        </Link>
      </nav>

      <DataTable>
        <thead>
          <tr>
            <th>Client</th>
            <th>Form</th>
            <th>Year end</th>
            <th>Stage</th>
            <th>Submitted</th>
            <th>MITRS</th>
            {showDone && <th>Tax paid</th>}
            <th>Manager</th>
            <th>PIC</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => {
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
                  <StatusPill tone={isTaxJobFinished(job) ? "cobalt" : job.stage === "DOCS_IN" ? "muted" : "gold"}>
                    {taxStageName(job.stage, job.form, job.client.entityType)}
                  </StatusPill>
                  {despatchPending({ kind: "tax", stage: job.stage, despatchedAt: job.despatchedAt, noDespatch: job.noDespatch, finishedAt: job.stageChanges[0]?.at ?? job.createdAt }) && (
                    <span className="ml-2"><DespatchFlag /></span>
                  )}
                </td>
                <td className="whitespace-nowrap">{job.submittedOn ? formatDate(job.submittedOn) : "—"}</td>
                <td className="whitespace-nowrap">{job.mitrsUploadedAt ? formatDate(job.mitrsUploadedAt) : "—"}</td>
                {showDone && <td className="whitespace-nowrap">{job.taxPaidOn ? formatDate(job.taxPaidOn) : "—"}</td>}
                <td>{job.client.manager?.name ?? "—"}</td>
                <td>{picLine(job.client.senior?.name, job.client.assignedStaff.map((row) => row.staff.name))}</td>
              </tr>
            );
          })}
          {jobs.length === 0 && (
            <tr>
              <td colSpan={showDone ? 9 : 8} className="text-navy/80">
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
