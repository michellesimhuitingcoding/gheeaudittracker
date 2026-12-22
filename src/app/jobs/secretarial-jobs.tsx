import Link from "next/link";
import { FilterForm } from "@/app/clients/filter-form";
import { AdminStepButton } from "@/app/jobs/job-forms";
import { completeSecretarialStepAction } from "@/app/jobs/actions";
import { SECRETARIAL_HEADS_UP_STAGES, SECRETARIAL_JOB_STAGES } from "@/lib/clients/permissions";
import { stillOurClient } from "@/lib/clients/working";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { ambiguousYears, fyLabel } from "@/lib/periods/label";
import { canRecordSecretarial } from "@/lib/jobs/secretarial";
import { SECRETARIAL_STAGES, SECRETARIAL_STEP_LABELS, STAGE_LABELS, secretarialStepDone } from "@/lib/jobs/stages";
import type { Role } from "@/generated/prisma/enums";

// What Secretarial need and nothing more: the companies at finalisation, and two dates for each.
// The date the report and XBRL were acknowledged, and the date the MBRS was submitted.
export async function SecretarialJobs({ viewer, filter }: { viewer: { id: string; role: Role }; filter: string }) {
  const ambiguous = await ambiguousYears();
  const [jobs, headsUp, secretaries] = await Promise.all([
    db.auditJob.findMany({
      where: { archivedAt: null, client: { AND: [stillOurClient, { services: { has: "SECRETARIAL" } }] }, stage: { in: [...SECRETARIAL_JOB_STAGES] } },
      select: {
        id: true,
        clientId: true,
        year: true,
        period: { select: { endsOn: true } },
        stage: true,
        xbrlGeneratedAt: true,
        reportAcknowledgedAt: true,
        mbrsSubmittedAt: true,
        reportAcknowledgedBy: { select: { name: true, role: true } },
        mbrsSubmittedBy: { select: { name: true, role: true } },
        client: {
          select: {
            name: true,
            secretarialId: true,
            secretarial: { select: { name: true } },
          },
        },
      },
    }),
    db.auditJob.findMany({
      where: { archivedAt: null, client: { AND: [stillOurClient, { services: { has: "SECRETARIAL" } }] }, stage: { in: [...SECRETARIAL_HEADS_UP_STAGES] } },
      orderBy: [{ year: "desc" }, { createdAt: "asc" }],
      select: { id: true, clientId: true, year: true, period: { select: { endsOn: true } }, stage: true, client: { select: { name: true } } },
    }),
    db.staff.findMany({ where: { active: true, role: "SECRETARIAL" }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  const today = todayInMyt();
  const canRecord = canRecordSecretarial(viewer.role);
  const finished = (job: (typeof jobs)[number]) => job.reportAcknowledgedAt !== null && job.mbrsSubmittedAt !== null;
  // Everyone sees every company. The list can be narrowed to one Secretarial's companies, or to those with nobody assigned.
  const shown = filter === "none" ? jobs.filter((job) => !job.client.secretarialId) : filter ? jobs.filter((job) => job.client.secretarialId === filter) : jobs;
  const rows = [...shown].sort(
    (a, b) => Number(finished(a)) - Number(finished(b)) || a.client.name.localeCompare(b.client.name) || b.year - a.year || (b.period?.endsOn.getTime() ?? 0) - (a.period?.endsOn.getTime() ?? 0),
  );
  const waiting = rows.filter((job) => !finished(job)).length;

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-navy/80">
        Companies at finalisation. When you receive the report and XBRL, record the date you acknowledged them. Then record the date the MBRS was submitted.
      </p>

      <FilterForm>
        <label className="flex flex-col gap-1 text-navy">
          Secretarial
          <select name="secretarial" defaultValue={filter} className="rounded-md border border-line bg-white px-3 py-2 text-sm text-navy">
            <option value="">All Secretarial</option>
            {secretaries.map((person) => (
              <option key={person.id} value={person.id}>
                {person.id === viewer.id ? `${person.name} (me)` : person.name}
              </option>
            ))}
            <option value="none">Not assigned</option>
          </select>
        </label>
        {filter && (
          <Link href="/jobs" className="py-2 text-navy/80 underline">
            Clear
          </Link>
        )}
      </FilterForm>

      <section aria-label="Companies at finalisation" className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-navy">At finalisation ({waiting} waiting)</h2>
        {rows.length === 0 ? (
          <p className="rounded-lg border border-line bg-white p-4 text-sm text-navy/80">No company has reached finalisation yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Secretarial</th>
                  <th>Report and XBRL acknowledged</th>
                  <th>MBRS submitted</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((job) => {
                  const ready = Boolean(job.xbrlGeneratedAt) && job.stage !== null && SECRETARIAL_STAGES.includes(job.stage);
                  const cell = (step: "ACKNOWLEDGE" | "MBRS") => {
                    const on = step === "ACKNOWLEDGE" ? job.reportAcknowledgedAt : job.mbrsSubmittedAt;
                    const by = step === "ACKNOWLEDGE" ? job.reportAcknowledgedBy : job.mbrsSubmittedBy;
                    if (on) {
                      return (
                        <span>
                          {formatDate(on)}
                          {by && (
                            <span className="block text-xs text-navy/80">
                              {by.role === "SECRETARIAL_ASSISTANT" ? "Assisted by" : "by"} {by.name}
                            </span>
                          )}
                        </span>
                      );
                    }
                    if (!ready || !canRecord) {
                      return <span className="text-navy/80">{job.xbrlGeneratedAt ? "Waiting" : "Waiting for the report and XBRL"}</span>;
                    }
                    if (step === "MBRS" && !job.reportAcknowledgedAt) {
                      return <span className="text-navy/80">Acknowledge the report first</span>;
                    }
                    const text = SECRETARIAL_STEP_LABELS[step];
                    return (
                      <AdminStepButton
                        action={completeSecretarialStepAction.bind(null, job.id, step)}
                        label="Save date"
                        dateLabel={text.dateLabel}
                        today={today}
                      />
                    );
                  };
                  return (
                    <tr key={job.id} className={finished(job) ? "!bg-line/60" : ""}>
                      <td>
                        <Link href={`/jobs/${job.id}`} className="font-medium underline">
                          {job.client.name}
                        </Link>
                        <span className="block text-xs text-navy/80">
                          {fyLabel(job, ambiguous)} · {job.stage ? STAGE_LABELS[job.stage] : ""}
                        </span>
                      </td>
                      <td>
                        {job.client.secretarial?.name ?? <span className="text-navy/80">Not assigned</span>}
                      </td>
                      <td>{cell("ACKNOWLEDGE")}</td>
                      <td>{secretarialStepDone("ACKNOWLEDGE", job) ? cell("MBRS") : <span className="text-navy/80">After the report is acknowledged</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {headsUp.length > 0 && (
        <section aria-label="Coming up" className="rounded-lg border border-line bg-white p-4">
          <h2 className="text-sm font-semibold text-navy">Coming up ({headsUp.length})</h2>
          <p className="mb-3 text-xs text-navy/80">These audits are close to finalisation. Plan the MBRS and get ready to acknowledge the report and the XBRL.</p>
          <ul className="divide-y divide-line text-sm text-navy">
            {headsUp.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span>
                  {job.client.name} <span className="text-navy/80">· {fyLabel(job, ambiguous)}</span>
                </span>
                <span className="text-xs text-navy/80">{job.stage ? STAGE_LABELS[job.stage] : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
