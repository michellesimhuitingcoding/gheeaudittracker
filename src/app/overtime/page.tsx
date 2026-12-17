import type { Metadata } from "next";
import { Suspense } from "react";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable, StatusPill, primaryButtonClass } from "@/components/ui";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import {
  type ClaimLine,
  STATUS_LABELS,
  canClaimOvertime,
  canViewApprovedClaims,
  canViewOvertime,
  closingDate,
  monthName,
  openClaimMonths,
} from "@/lib/overtime/rules";
import { overtimeFor } from "@/lib/overtime/service";
import { MANAGER_ROLES, isManagerRole } from "@/lib/roles";
import { getSettings } from "@/lib/settings/service";
import { decideOvertimeAction, submitOvertimeAction } from "./actions";
import { DecideClaimForm, SubmitClaimForm } from "./overtime-forms";

export const metadata: Metadata = { title: "Overtime claims" };

const claimInclude = {
  staff: { select: { name: true } },
  manager: { select: { name: true } },
  signedBy: { select: { name: true } },
  returnedBy: { select: { name: true } },
} as const;

const tone = (status: keyof typeof STATUS_LABELS) => (status === "SIGNED" ? "cobalt" : status === "RETURNED" ? "alert" : "gold");
const monthKey = ({ year, month }: { year: number; month: number }) => `${year}-${String(month).padStart(2, "0")}`;

function Lines({ lines }: { lines: ClaimLine[] }) {
  return (
    <DataTable>
      <thead>
        <tr>
          <th>Date</th>
          <th>Hours</th>
          <th>Client</th>
          <th>Job</th>
          <th>Work done</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line, index) => (
          <tr key={index}>
            <td className="whitespace-nowrap">{formatDate(new Date(`${line.date}T00:00:00Z`))}</td>
            <td>{line.hours}</td>
            <td>{line.client}</td>
            <td>{line.job}</td>
            <td>{line.note || "—"}</td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

async function Overtime() {
  const viewer = await requireStaff();
  if (!canViewOvertime(viewer.role)) return <NoPermission />;
  const claimant = canClaimOvertime(viewer.role);
  const approver = isManagerRole(viewer.role) || viewer.role === "PARTNER";
  const payroll = canViewApprovedClaims(viewer.role);
  const { otSubmissionDay } = await getSettings();

  const [mine, waiting, approved, managers] = await Promise.all([
    db.overtimeClaim.findMany({ where: { staffId: viewer.id }, include: claimInclude, orderBy: [{ year: "desc" }, { month: "desc" }] }),
    db.overtimeClaim.findMany({
      where: isManagerRole(viewer.role)
        ? { status: "SUBMITTED", managerId: viewer.id }
        : viewer.role === "PARTNER"
          ? { status: "REVIEWED" }
          : { id: "none" },
      include: claimInclude,
      orderBy: { submittedAt: "asc" },
    }),
    db.overtimeClaim.findMany({
      where: payroll ? { status: "SIGNED" } : isManagerRole(viewer.role) ? { managerId: viewer.id, status: { in: ["REVIEWED", "SIGNED"] } } : { id: "none" },
      include: claimInclude,
      orderBy: [{ year: "desc" }, { month: "desc" }, { staff: { name: "asc" } }],
      take: 200,
    }),
    db.staff.findMany({ where: { active: true, role: { in: [...MANAGER_ROLES] } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  // The months the person can send now: the open ones, and any returned to them.
  const periods = claimant
    ? [
        ...openClaimMonths(todayInMyt(), otSubmissionDay),
        ...mine.filter((claim) => claim.status === "RETURNED").map((claim) => ({ year: claim.year, month: claim.month })),
      ].filter((item, index, all) => all.findIndex((other) => monthKey(other) === monthKey(item)) === index)
    : [];
  const months = await Promise.all(periods.map(async (period) => ({ period, ...(await overtimeFor(viewer.id, period)) })));
  const downloadMonths = payroll ? [...new Map(approved.map((claim) => [monthKey(claim), claim])).values()] : [];

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <p className="text-sm text-navy/70">
        {otSubmissionDay ? `Claims for a month close on day ${otSubmissionDay} of the next month.` : "There is no closing date."} Overtime comes from your
        timesheet; send it to your Manager, then a Partner approves it.
      </p>

      {months.map(({ period, lines, managerId }) => {
        const claim = mine.find((item) => monthKey(item) === monthKey(period));
        const locked = claim && claim.status !== "SUBMITTED" && claim.status !== "RETURNED";
        const closes = closingDate(period, otSubmissionDay);
        const total = lines.reduce((sum, line) => sum + line.hours, 0);
        return (
          <Card key={monthKey(period)} title={`My claim for ${monthName(period)}`}>
            <p className="text-sm text-navy">
              <strong>{total}</strong> overtime hours on your timesheet{closes ? ` · closes ${formatDate(closes)}` : ""}
              {claim && (
                <span className="ml-2">
                  <StatusPill tone={tone(claim.status)}>{STATUS_LABELS[claim.status]}</StatusPill>
                </span>
              )}
            </p>
            {claim?.status === "RETURNED" && (
              <p className="text-sm font-semibold text-gold-ink">
                Returned by {claim.returnedBy?.name}: {claim.returnReason}
              </p>
            )}
            {!locked && lines.length > 0 && (
              <>
                <Lines lines={lines} />
                <SubmitClaimForm
                  action={submitOvertimeAction}
                  period={`${period.year}-${period.month}`}
                  managers={managers}
                  defaultManagerId={claim?.managerId ?? managerId}
                  label={claim ? "Send again" : "Submit to Manager"}
                />
              </>
            )}
            {!locked && lines.length === 0 && <p className="text-sm text-navy/70">No overtime logged for this month.</p>}
          </Card>
        );
      })}

      {approver && (
        <section aria-label="Waiting for you" className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-navy/70">To approve ({waiting.length})</h2>
          {waiting.length === 0 && <p className="text-sm text-navy/70">Nothing waiting for you.</p>}
          {waiting.map((claim) => (
            <Card key={claim.id} title={`${claim.staff.name} · ${monthName(claim)} · ${Number(claim.hours)} hours`}>
              <Lines lines={claim.lines as ClaimLine[]} />
              {viewer.role === "PARTNER" && <p className="text-sm text-navy/70">Approved by {claim.manager.name} (Manager).</p>}
              <DecideClaimForm action={decideOvertimeAction.bind(null, claim.id)} />
            </Card>
          ))}
        </section>
      )}

      {downloadMonths.length > 0 && (
        <Card title="Download for payroll">
          <div className="flex flex-wrap gap-3">
            {downloadMonths.map((claim) => (
              <a key={monthKey(claim)} href={`/overtime/export?month=${monthKey(claim)}`} className={primaryButtonClass}>
                Excel: {monthName(claim)}
              </a>
            ))}
          </div>
        </Card>
      )}

      {[
        { title: "My claims", rows: mine },
        { title: "Approved claims", rows: approved },
      ]
        .filter((list) => list.rows.length > 0)
        .map((list) => (
          <section key={list.title} aria-label={list.title} className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-navy/70">{list.title}</h2>
            <DataTable>
              <thead>
                <tr>
                  <th>Staff</th>
                  <th>Month</th>
                  <th>Hours</th>
                  <th>Status</th>
                  <th>Manager</th>
                  <th>Partner</th>
                </tr>
              </thead>
              <tbody>
                {list.rows.map((claim) => (
                  <tr key={claim.id}>
                    <td>{claim.staff.name}</td>
                    <td>{monthName(claim)}</td>
                    <td>{Number(claim.hours)}</td>
                    <td>
                      <StatusPill tone={tone(claim.status)}>{STATUS_LABELS[claim.status]}</StatusPill>
                    </td>
                    <td>{claim.manager.name}</td>
                    <td>{claim.signedBy ? `${claim.signedBy.name}, ${formatDate(claim.signedAt!)}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </section>
        ))}
    </div>
  );
}

export default function OvertimePage() {
  return (
    <PageShell title="Overtime claims">
      <Suspense fallback={null}>
        <Overtime />
      </Suspense>
    </PageShell>
  );
}
