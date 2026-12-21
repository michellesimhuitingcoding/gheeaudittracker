import { Card, DataTable, StatusPill } from "@/components/ui";
import type { Role } from "@/generated/prisma/enums";
import { formatDate } from "@/lib/deadlines";
import { BILLING_ROLES } from "@/lib/jobs/stages";
import { canSeeRate } from "@/lib/timecost/permissions";
import { formatRinggit } from "@/lib/timecost/timecost";
import { adminBills, companyBudget } from "@/lib/timesheet/company-budget";
import { UNBILLED_FLAG_DAYS, daysWaitingFor } from "@/lib/timesheet/billing";
import { canAdvanceLock } from "@/lib/timesheet/lock";
import { setJobBudgetAction, markTimeBilledAction } from "../jobs/actions";
import { JobBudgetForm, MarkBilledForm } from "../jobs/job-forms";
import { setTaxJobBudgetAction } from "../tax-jobs/actions";
import { sendAdminWorkBillAction, sendCompanyBillAction } from "../clients/actions";
import { AdminWorkBillForm, CompanyBillForm } from "./bill-form";

type Viewer = { id: string; role: Role };
type Year = Awaited<ReturnType<typeof companyBudget>>[number];

function OverUnder({ actual }: { actual: Year["lines"][number]["actual"] }) {
  const byCost = actual.costVariance !== null;
  const value = byCost ? actual.costVariance : actual.hoursVariance;
  if (value === null) return <span className="text-navy/80">No budget</span>;
  const text = byCost ? formatRinggit(Math.abs(value)) : `${Math.abs(value)} h`;
  if (value > 0) return <StatusPill tone="alert">Over {text}</StatusPill>;
  return <StatusPill tone="cobalt">{value < 0 ? `Under ${text}` : "On budget"}</StatusPill>;
}

function ProfitLoss({ billed, cost }: { billed: number | null; cost: number }) {
  if (billed === null) return <span className="text-navy/80">—</span>;
  const profit = Math.round((billed - cost) * 100) / 100;
  return <StatusPill tone={profit < 0 ? "alert" : "cobalt"}>{profit < 0 ? "Loss" : "Profit"} {formatRinggit(Math.abs(profit))}</StatusPill>;
}

function YearFigures({ year, viewer, client }: { year: Year; viewer: Viewer; client: { id: string; managerId: string | null; jointManagers?: { staffId: string }[]; partnerId: string | null } }) {
  // The Manager and Partner see budget and profit; Admin sees only what there is to bill.
  const settles = canAdvanceLock(viewer, client, "REVIEWED");
  // Each bill once, however many parts it has.
  const bills = new Map<
    string,
    { id: string; amount: number; sentBy: string; sentOn: Date; sentAt: Date; billedAt: Date | null; billedBy: string | null; invoiceNo: string | null; free: string[]; charged: boolean }
  >();
  for (const bill of year.lines.flatMap((line) => line.bills)) {
    const key = bill.groupId ?? bill.id;
    const seen = bills.get(key);
    const free = bill.noChargeReason ? [bill.noChargeReason] : [];
    const charged = !bill.noChargeReason && Number(bill.amount) > 0;
    if (seen) {
      seen.amount += Number(bill.amount);
      seen.free.push(...free);
      seen.charged = seen.charged || charged;
      seen.invoiceNo = seen.invoiceNo ?? bill.invoiceNo;
    } else {
      bills.set(key, { id: bill.id, amount: Number(bill.amount), sentBy: bill.sentBy.name, sentOn: bill.upTo, sentAt: bill.sentAt, billedAt: bill.billedAt, billedBy: bill.billedBy?.name ?? null, invoiceNo: bill.invoiceNo, free, charged });
    }
  }
  const now = new Date();

  return (
    <div className="flex flex-col gap-6">
      {settles && (
        <Card title={`Budget and profit, ${year.title}`}>
          <DataTable>
            <thead>
              <tr>
                <th>Job</th>
                <th>Budget</th>
                <th>Actual (from timesheets)</th>
                <th>Over / under</th>
                <th>Billed</th>
                <th>Profit / loss</th>
              </tr>
            </thead>
            <tbody>
              {year.lines.map((line) => (
                <tr key={line.kind}>
                  <td>
                    {line.label}
                    {line.detail && <span className="block text-xs text-navy/80">{line.detail}</span>}
                  </td>
                  <td>
                    {line.actual.budgetHours === null ? "—" : `${line.actual.budgetHours} h`}
                    {line.actual.budgetCost !== null && <span className="block text-xs text-navy/80">{formatRinggit(line.actual.budgetCost)}</span>}
                  </td>
                  <td>
                    {line.actual.hours} h<span className="block text-xs text-navy/80">{formatRinggit(line.actual.cost)}</span>
                    {line.actual.unratedHours > 0 && <span className="block text-xs text-gold-ink">{line.actual.unratedHours} h have no hourly rate</span>}
                  </td>
                  <td>
                    <OverUnder actual={line.actual} />
                  </td>
                  <td>
                    {line.billed === null ? "Not billed yet" : formatRinggit(line.billed)}
                    {line.waiting && <span className="block text-xs text-navy/80">With Admin</span>}
                  </td>
                  <td>
                    <ProfitLoss billed={line.billed} cost={line.actual.cost} />
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>

          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-semibold text-cobalt">Set the budget</summary>
            <div className="mt-3 flex flex-col gap-4">
              {year.budgets.map((job) => (
                <div key={job.id}>
                  <p className="mb-1 text-sm font-semibold text-navy">{job.label}</p>
                  <JobBudgetForm
                    action={(job.kind === "audit" ? setJobBudgetAction : setTaxJobBudgetAction).bind(null, job.id)}
                    budgetHours={job.hours?.toString() ?? ""}
                    budgetCost={job.cost?.toFixed(2) ?? ""}
                  />
                </div>
              ))}
            </div>
          </details>

          {year.lines.map((line) => (
            <details key={line.kind} className="mt-3">
              <summary className="cursor-pointer text-sm font-semibold text-cobalt">
                Who logged the actual hours: {line.label}
              </summary>
              {line.entries.length === 0 ? (
                <p className="mt-2 text-sm text-navy/80">No time logged yet.</p>
              ) : (
                <div className="mt-2 max-h-80 overflow-auto">
                  <DataTable>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Staff</th>
                        <th>Work done</th>
                        <th>Hours</th>
                        <th>Time cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {line.entries.map((entry) => (
                        <tr key={entry.id}>
                          <td className="whitespace-nowrap">{formatDate(entry.date)}</td>
                          <td>{entry.staff.name}</td>
                          <td className="whitespace-pre-wrap">{entry.note ?? "—"}</td>
                          <td>{entry.hours.toString()}</td>
                          {/* A cost gives away the hourly rate, so it follows who may see that. */}
                          <td>{entry.staff.hourlyRate !== null && canSeeRate(viewer, entry.staff) ? formatRinggit(Number(entry.hours) * Number(entry.staff.hourlyRate)) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </DataTable>
                </div>
              )}
            </details>
          ))}
        </Card>
      )}

      <Card title={`Bill, ${year.title}`}>
        {bills.size > 0 && (
          <ul className="flex flex-col divide-y divide-line text-sm text-navy">
            {[...bills.values()].map((bill) => (
              <li key={bill.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span>
                  <span className="font-semibold">{bill.amount > 0 ? formatRinggit(bill.amount) : "No charge"}</span>
                  <span className="text-navy/80"> · sent by {bill.sentBy} on {formatDate(bill.sentOn)}</span>
                  <span className="block">
                    {bill.billedAt ? (
                      <>
                        Billed on {formatDate(bill.billedAt)}
                        {bill.billedBy ? ` by ${bill.billedBy}` : ""}
                        {bill.invoiceNo ? ` · Invoice ${bill.invoiceNo}` : ""}
                      </>
                    ) : (
                      <>
                        Waiting for Admin to bill{" "}
                        {daysWaitingFor(bill.sentAt, now) >= UNBILLED_FLAG_DAYS ? (
                          <StatusPill tone="alert">Unbilled {daysWaitingFor(bill.sentAt, now)} days</StatusPill>
                        ) : (
                          <span className="text-navy/80">· {daysWaitingFor(bill.sentAt, now)} days</span>
                        )}
                      </>
                    )}
                  </span>
                  {bill.free.length > 0 && <span className="block text-xs text-navy/80">No charge: {bill.free.join("; ")}</span>}
                </span>
                {!bill.billedAt && BILLING_ROLES.includes(viewer.role) && <MarkBilledForm action={markTimeBilledAction.bind(null, bill.id)} needsInvoice={bill.charged} />}
              </li>
            ))}
          </ul>
        )}
        {settles ? (
          <CompanyBillForm
            action={sendCompanyBillAction.bind(null, client.id, year.periodEnd)}
            parts={year.lines.map((line) => ({
              name: line.kind,
              label: line.label,
              detail: `${line.detail ? `${line.detail} · ` : ""}time cost ${formatRinggit(line.actual.cost)}`,
              current: line.waiting && !line.waiting.noChargeReason ? Number(line.waiting.amount).toFixed(2) : "",
              noCharge: line.waiting?.noChargeReason ?? undefined,
            }))}
          />
        ) : (
          bills.size === 0 && <p className="text-sm text-navy/80">Nothing to bill yet.</p>
        )}
      </Card>
    </div>
  );
}

// A bill for admin work on a company that has changed auditor or is closing (a clearance letter, say). No job is
// open for it and no hours are logged, so the Manager or Partner just sets the amount, or no charge with a reason.
async function AdminWorkSection({ viewer, client, closed }: { viewer: Viewer; client: { id: string; managerId: string | null; jointManagers?: { staffId: string }[]; partnerId: string | null }; closed: boolean }) {
  const { bills, waiting } = await adminBills(client.id);
  if (!closed && bills.length === 0) return null;
  const settles = canAdvanceLock(viewer, client, "REVIEWED");
  const admin = BILLING_ROLES.includes(viewer.role);
  if (!settles && !admin && bills.length === 0) return null;
  const now = new Date();

  return (
    <Card title="Admin work (clearance letters and similar)">
      {settles && (
        <AdminWorkBillForm action={sendAdminWorkBillAction.bind(null, client.id)} current={waiting && !waiting.noChargeReason ? Number(waiting.amount).toFixed(2) : ""} />
      )}
      {bills.length > 0 && (
        <ul className="flex flex-col divide-y divide-line text-sm text-navy">
          {bills.map((bill) => (
            <li key={bill.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <span>
                <span className="font-semibold">{bill.noChargeReason ? "No charge" : formatRinggit(Number(bill.amount))}</span>
                <span className="text-navy/80"> · sent by {bill.sentBy.name} on {formatDate(bill.upTo)}</span>
                <span className="block">
                  {bill.billedAt ? (
                    <>
                      Billed on {formatDate(bill.billedAt)}
                      {bill.billedBy ? ` by ${bill.billedBy.name}` : ""}
                      {bill.invoiceNo ? ` · Invoice ${bill.invoiceNo}` : ""}
                    </>
                  ) : (
                    <>
                      Waiting for Admin to bill{" "}
                      {daysWaitingFor(bill.sentAt, now) >= UNBILLED_FLAG_DAYS ? (
                        <StatusPill tone="alert">Unbilled {daysWaitingFor(bill.sentAt, now)} days</StatusPill>
                      ) : (
                        <span className="text-navy/80">· {daysWaitingFor(bill.sentAt, now)} days</span>
                      )}
                    </>
                  )}
                </span>
                {bill.noChargeReason && <span className="block text-xs text-navy/80">No charge: {bill.noChargeReason}</span>}
              </span>
              {!bill.billedAt && admin && <MarkBilledForm action={markTimeBilledAction.bind(null, bill.id)} needsInvoice={!bill.noChargeReason && Number(bill.amount) > 0} />}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export async function BillingTab({ viewer, client, closed }: { viewer: Viewer; client: { id: string; managerId: string | null; jointManagers?: { staffId: string }[]; partnerId: string | null }; closed: boolean }) {
  const [latest, ...earlier] = await companyBudget(client.id);
  return (
    <div className="flex flex-col gap-6">
      {latest ? <YearFigures year={latest} viewer={viewer} client={client} /> : <p className="text-sm text-navy/80">No jobs have been opened yet.</p>}
      {earlier.map((year) => (
        <details key={year.periodEnd}>
          <summary className="cursor-pointer text-sm font-semibold text-cobalt">{year.title}</summary>
          <div className="mt-3">
            <YearFigures year={year} viewer={viewer} client={client} />
          </div>
        </details>
      ))}
      <AdminWorkSection viewer={viewer} client={client} closed={closed} />
    </div>
  );
}
