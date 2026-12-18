import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { JobsTabs } from "@/components/jobs-tabs";
import { NoPermission } from "@/components/no-permission";
import { PageShell } from "@/components/page-shell";
import { Card, DataTable, StatusPill } from "@/components/ui";
import { clientListFilter } from "@/lib/clients/permissions";
import { picLine } from "@/lib/clients/pic-line";
import { stillOurClient } from "@/lib/clients/working";
import { requireStaff } from "@/lib/current-staff";
import { db } from "@/lib/db";
import { formatDate, isoDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { isSecretarialRole } from "@/lib/roles";
import { cp204Rows, type RevisionState } from "@/lib/tax/cp204";
import { taxStageName } from "@/lib/tax/forms";

export const metadata: Metadata = { title: "CP204 follow-up" };

const TONE: Record<RevisionState, "alert" | "gold" | "muted" | "cobalt"> = { overdue: "alert", open: "gold", later: "muted", done: "cobalt" };
const day = (value: string) => formatDate(new Date(`${value}T00:00:00Z`));

async function Cp204() {
  const viewer = await requireStaff();
  if (isSecretarialRole(viewer.role)) return <NoPermission />;
  const today = todayInMyt();
  // Staff follow up their own clients; Audit Administrative and the other Admin roles see every client.
  const filter = clientListFilter(viewer) ?? { id: "none" };
  const jobs = await db.taxJob.findMany({
    where: { form: "CP204", periodEnd: { gte: new Date(`${today}T00:00:00Z`) }, client: { AND: [filter, stillOurClient] } },
    select: {
      id: true,
      stage: true,
      form: true,
      periodEnd: true,
      client: { select: { id: true, name: true, entityType: true, senior: { select: { name: true } }, manager: { select: { name: true } }, assignedStaff: { select: { staff: { select: { name: true } } } } } },
      revisionReminders: { select: { month: true, status: true, opensOn: true, dueOn: true, submittedOn: true } },
    },
  });
  const rows = cp204Rows(
    jobs.map((job) => ({
      id: job.id,
      client: { id: job.client.id, name: job.client.name },
      periodEnd: isoDate(job.periodEnd),
      stage: taxStageName(job.stage, job.form, job.client.entityType),
      reminders: job.revisionReminders.map((reminder) => ({ month: reminder.month, status: reminder.status, opensOn: isoDate(reminder.opensOn), dueOn: isoDate(reminder.dueOn), submittedOn: reminder.submittedOn ? isoDate(reminder.submittedOn) : null })),
    })),
    today,
  );
  const people = new Map(jobs.map((job) => [job.id, picLine(job.client.senior?.name, job.client.assignedStaff.map((row) => row.staff.name), "No PIC") + " · " + (job.client.manager?.name ?? "No Manager")]));
  const overdue = rows.filter((row) => row.next?.state === "overdue").length;
  const ask = rows.filter((row) => row.next?.state === "open").length;

  return (
    <div className="flex max-w-6xl flex-col gap-4">
      <JobsTabs active="cp204" />
      <Card title={`CP204 follow-up · ${overdue} overdue, ${ask} to ask the client now, ${rows.length} running`}>
        <p className="text-sm text-navy/80">
          Ask the client in the 6th, 9th and 11th month of the basis period whether to revise the tax estimate. Open the job to record the answer.
        </p>
        {rows.length === 0 ? (
          <p className="text-sm text-navy/80">No CP204 estimate is running.</p>
        ) : (
          <DataTable>
            <thead>
              <tr>
                <th>Company</th>
                <th>Basis period ends</th>
                <th>6th month</th>
                <th>9th month</th>
                <th>11th month</th>
                <th>Follow up</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="min-w-40 font-medium">{row.client}</td>
                  <td className="whitespace-nowrap">{day(row.periodEnd)}</td>
                  {row.reminders.map((reminder) => (
                    <td key={reminder.month} className="whitespace-nowrap">
                      <StatusPill tone={TONE[reminder.state]}>{reminder.label}</StatusPill>
                      {reminder.state !== "done" && <span className="mt-1 block text-xs text-navy/80">by {day(reminder.dueOn)}</span>}
                    </td>
                  ))}
                  <td className="min-w-40 text-sm">{people.get(row.id)}</td>
                  <td>
                    <Link href={`/tax-jobs/${row.id}`} className="whitespace-nowrap font-semibold text-cobalt underline">
                      Open job
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </Card>
    </div>
  );
}

export default function Cp204Page() {
  return (
    <PageShell title="CP204 follow-up">
      <Suspense fallback={null}>
        <Cp204 />
      </Suspense>
    </PageShell>
  );
}
