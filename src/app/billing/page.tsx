import type { Metadata } from "next";
import { JOINT_NOW, managedBy } from "@/lib/clients/manager-of";
import Link from "next/link";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { ViewOnly, inputClass, labelClass, primaryButtonClass } from "@/components/ui";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { monthEndFor } from "@/lib/timesheet/month-end";
import { UNBILLED_FLAG_DAYS, daysWaitingFor } from "@/lib/timesheet/billing";
import { canViewBilling, seesEveryBill } from "@/lib/timesheet/lock";
import { BillingTab } from "./billing-tab";

export const metadata: Metadata = { title: "Budget & billing" };

async function Billing({ searchParams }: { searchParams: Promise<{ client?: string | string[] }> }) {
  const viewer = await requireStaff();
  if (!canViewBilling(viewer.role)) return <NoPermission />;
  const raw = (await searchParams).client;
  const chosen = typeof raw === "string" ? raw : null;
  const admin = seesEveryBill(viewer.role);

  // Managers and Partners choose from their own companies; Admin from those with a bill.
  const billed = { timeBillings: { some: {} } };
  const companies = await db.client.findMany({
    where: admin
      ? { OR: [{ auditJobs: { some: billed } }, { taxJobs: { some: billed } }, { adminTimeBillings: { some: {} } }] }
      : { removedAt: null, OR: [managedBy(viewer.id), { partnerId: viewer.id }] },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      managerId: true,
      jointManagers: JOINT_NOW,
      partnerId: true,
      status: true,
      closureCase: { where: { withdrawnAt: null }, select: { id: true } },
      adminTimeBillings: { where: { billedAt: null }, select: { id: true, sentAt: true } },
      auditJobs: { select: { timeBillings: { where: { billedAt: null }, select: { id: true, sentAt: true } } } },
      taxJobs: { select: { timeBillings: { where: { billedAt: null }, select: { id: true, sentAt: true } } } },
    },
  });
  const client = companies.find((company) => company.id === chosen);
  const monthEnd = admin ? [] : await monthEndFor(viewer.id);
  const today = new Date();
  // The oldest unbilled bill decides how long a company has been waiting.
  const oldestDays = (company: (typeof companies)[number]) =>
    Math.max(0, ...company.adminTimeBillings.map((bill) => daysWaitingFor(bill.sentAt, today)), ...[...company.auditJobs, ...company.taxJobs].flatMap((job) => job.timeBillings.map((bill) => daysWaitingFor(bill.sentAt, today))));
  const waiting = companies.filter((company) => company.adminTimeBillings.length > 0 || [...company.auditJobs, ...company.taxJobs].some((job) => job.timeBillings.length > 0));

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <form className="flex flex-wrap items-end gap-3 text-sm">
        <label className={labelClass}>
          Company
          <select key={chosen} name="client" defaultValue={client?.id ?? ""} required className={`${inputClass} !w-80`}>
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

      {client ? (
        <>
          <h2 className="text-xl font-semibold text-navy">{client.name}</h2>
          <BillingTab key={client.id} viewer={viewer} client={client} closed={client.status === "INACTIVE" || client.closureCase !== null} />
        </>
      ) : (
        <div className="flex flex-col gap-2 text-sm text-navy">
          {!admin && (
            <div className="mb-4 flex flex-col gap-2">
              <h2 className="font-semibold">Month end: hours used on open audit jobs</h2>
              {monthEnd.length === 0 && <p className="text-navy/80">No open audit jobs on your companies.</p>}
              <ul className="flex flex-col gap-1">
                {monthEnd.map((row) => (
                  <li key={row.jobId}>
                    <Link href={`/billing?client=${row.clientId}`} className="underline">
                      {row.client}
                    </Link>{" "}
                    {row.fy.replace("FY ", "")}: {row.hours} of {row.budgetHours ?? "no budget"} hours
                    {row.status === "over" && <span className="ml-2 font-semibold text-red-700">Over budget</span>}
                    {row.status === "near" && <span className="ml-2 font-semibold text-amber-700">Near budget</span>}
                    {row.status === "no-budget" && <span className="ml-2 text-navy/80">Set a budget</span>}
                    {row.unratedHours > 0 && <span className="ml-2 text-red-700">{row.unratedHours} h with no hourly rate</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <h2 className="font-semibold">Waiting for Admin to bill</h2>
          {viewer.role === "MASTER_ADMIN" && <ViewOnly>View only. Master Admin reads Budget &amp; billing but does not change it.</ViewOnly>}
          {waiting.length === 0 && <p className="text-navy/80">Nothing is waiting.</p>}
          <ul className="flex flex-col gap-1">
            {waiting.map((company) => (
              <li key={company.id}>
                <Link href={`/billing?client=${company.id}`} className="underline">
                  {company.name}
                </Link>
                <span className={oldestDays(company) >= UNBILLED_FLAG_DAYS ? "ml-2 font-semibold text-red-700" : "ml-2 text-navy/80"}>
                  {oldestDays(company)} days{oldestDays(company) >= UNBILLED_FLAG_DAYS ? " · over 30 days" : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function BillingPage({ searchParams }: PageProps<"/billing">) {
  return (
    <PageShell title="Budget & billing">
      <Suspense fallback={null}>
        <Billing searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}
