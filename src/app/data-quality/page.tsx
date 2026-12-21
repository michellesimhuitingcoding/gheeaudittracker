import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { requireStaff } from "@/lib/current-staff";
import { VIEW_DATA_QUALITY, dataQualityReport } from "@/lib/data-quality/service";
import { formatDate } from "@/lib/deadlines";
import { cp204DatesToReview } from "@/lib/tax/review-dates";
import { formatRinggit } from "@/lib/timecost/timecost";

export const metadata: Metadata = { title: "Data check" };

function Section({ title, hint, count, children }: { title: string; hint: string; count: number; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-navy/15 bg-white p-4">
      <h2 className="font-semibold text-navy">
        {title} <span className={count === 0 ? "text-green-700" : "text-red-700"}>({count})</span>
      </h2>
      <p className="mb-2 text-sm text-navy/80">{hint}</p>
      {count === 0 ? <p className="text-sm text-green-700">All good.</p> : <ul className="flex flex-col gap-1 text-sm text-navy">{children}</ul>}
    </section>
  );
}

async function Report() {
  const viewer = await requireStaff();
  if (!VIEW_DATA_QUALITY.includes(viewer.role)) return <NoPermission />;
  const report = await dataQualityReport();
  const datesToReview = await cp204DatesToReview();
  const link = (id: string, name: string) => (
    <Link href={`/clients/${id}`} className="underline">
      {name}
    </Link>
  );

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <p className="text-sm text-navy/80">A list of gaps to fix. This page only shows them; each fix is made on the usual page.</p>
      <Section title="CP204 and CP204B dates to review" hint="Stored with the earlier calculation. Nothing here is changed for you. Open the job and, if the new date is right, the Master Admin updates it with a reason." count={datesToReview.length}>
        {datesToReview.slice(0, 50).map((row) => (
          <li key={row.jobId}>
            <Link href={`/tax-jobs/${row.jobId}`} className="underline">
              {row.clientName}
            </Link>{" "}
            · {row.form} · period end {formatDate(new Date(`${row.periodEnd}T00:00:00Z`))} · stored {row.stored ? formatDate(new Date(`${row.stored}T00:00:00Z`)) : "none"}, now works out as {row.expected ? formatDate(new Date(`${row.expected}T00:00:00Z`)) : "none"}
            {row.open ? "" : " (finished job)"}
            {row.setByHand ? " (date set by hand)" : ""}
          </li>
        ))}
        {datesToReview.length > 50 && <li>…and {datesToReview.length - 50} more.</li>}
      </Section>
      <Section title="Staff with no hourly rate" hint="Their time counts as RM 0 in the budget. Set the rate under Rates & holidays." count={report.noRate.length}>
        {report.noRate.map((row) => (
          <li key={row.id}>{row.name}</li>
        ))}
      </Section>
      <Section title="Open jobs with no person in charge" hint="Nobody is named to handle the job, or the person in charge has left. Ask the Manager to hand it over on the company." count={report.openNoPic.length}>
        {report.openNoPic.map((row) => (
          <li key={row.id}>
            {link(row.client.id, row.client.name)} · {row.year}{row.client.senior && !row.client.senior.active ? ` · ${row.client.senior.name} has left` : ""}
          </li>
        ))}
      </Section>
      <Section title="Bills marked billed with no invoice number" hint="Older bills, from before the invoice number was required. Latest 200 shown." count={report.unbilledNoInvoice.length}>
        {report.unbilledNoInvoice.map((row) => {
          const client = row.job?.client ?? row.taxJob?.client;
          return (
            <li key={row.id}>
              {client ? link(client.id, client.name) : "Unknown company"} · {formatRinggit(Number(row.amount))}
              {row.billedAt ? ` · billed ${formatDate(row.billedAt)}` : ""}
            </li>
          );
        })}
      </Section>
      <Section title="Companies with no tax number (TIN)" hint="Needed for tax filing. Active companies only." count={report.noTin.length}>
        {report.noTin.map((row) => (
          <li key={row.id}>{link(row.id, row.name)}</li>
        ))}
      </Section>
      <Section
        title="Sdn Bhd with no secretarial firm recorded"
        hint="The secretarial work is not with us, so another firm does it. Audit Administrative record which firm on the client page."
        count={report.noSecretarialFirm.length}
      >
        {report.noSecretarialFirm.map((row) => (
          <li key={row.id}>{link(row.id, row.name)}</li>
        ))}
      </Section>
      <Section
        title="Companies with no active primary Manager"
        hint="The primary Manager has left or was never set. Change the Manager on the company page; a joint Manager can be made the primary."
        count={report.noActiveManager.length}
      >
        {report.noActiveManager.map((row) => (
          <li key={row.id}>
            {link(row.id, row.name)}
            <span className="text-navy/80"> · {row.manager ? `${row.manager.name} (left)` : "no Manager"}{row.jointManagers.length > 0 ? " · has a joint Manager" : ""}</span>
          </li>
        ))}
      </Section>
      <Section title="Possible duplicate company names" hint="Names that match once case, punctuation and 'Sdn Bhd' are ignored. Check before merging by hand." count={report.duplicates.length}>
        {report.duplicates.map((group) => (
          <li key={group[0].id} className="flex flex-wrap gap-x-3">
            {group.map((row) => (
              <span key={row.id}>{link(row.id, row.name)}</span>
            ))}
          </li>
        ))}
      </Section>
    </div>
  );
}

export default function DataQualityPage() {
  return (
    <PageShell title="Data check">
      <Suspense fallback={null}>
        <Report />
      </Suspense>
    </PageShell>
  );
}
