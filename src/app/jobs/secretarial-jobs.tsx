import Link from "next/link";
import { AdminStepButton } from "@/app/jobs/job-forms";
import { completeSecretarialStepAction } from "@/app/jobs/actions";
import { SECRETARIAL_HEADS_UP_STAGES, SECRETARIAL_JOB_STAGES } from "@/lib/clients/permissions";
import { stillOurClient } from "@/lib/clients/working";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { todayInMyt } from "@/lib/format";
import { canRecordSecretarial } from "@/lib/jobs/secretarial";
import { SECRETARIAL_STAGES, SECRETARIAL_STEP_LABELS, STAGE_LABELS, secretarialStepDone } from "@/lib/jobs/stages";
import type { Role } from "@/generated/prisma/enums";

// What Secretarial need and nothing more: the companies at finalisation, and two dates for each.
// The date the report and XBRL were acknowledged, and the date the MBRS was submitted.
export async function SecretarialJobs({ viewer, mine }: { viewer: { id: string; role: Role }; mine: boolean }) {
  const [jobs, headsUp] = await Promise.all([
    db.auditJob.findMany({
      where: { archivedAt: null, client: stillOurClient, stage: { in: [...SECRETARIAL_JOB_STAGES] } },
      select: {
        id: true,
        year: true,
        stage: true,
        xbrlGeneratedAt: true,
        reportAcknowledgedAt: true,
        mbrsSubmittedAt: true,
        reportAcknowledgedBy: { select: { name: true } },
        mbrsSubmittedBy: { select: { name: true } },
        client: {
          select: {
            name: true,
            secretarialId: true,
            secretarialAssistantId: true,
            secretarial: { select: { name: true } },
            secretarialAssistant: { select: { name: true } },
          },
        },
      },
    }),
    db.auditJob.findMany({
      where: { archivedAt: null, client: stillOurClient, stage: { in: [...SECRETARIAL_HEADS_UP_STAGES] } },
      orderBy: [{ year: "desc" }, { createdAt: "asc" }],
      select: { id: true, year: true, stage: true, client: { select: { name: true } } },
    }),
  ]);

  const today = todayInMyt();
  const canRecord = canRecordSecretarial(viewer.role);
  const finished = (job: (typeof jobs)[number]) => job.reportAcknowledgedAt !== null && job.mbrsSubmittedAt !== null;
  const isMine = (job: (typeof jobs)[number]) => job.client.secretarialId === viewer.id || job.client.secretarialAssistantId === viewer.id;
  const shown = mine ? jobs.filter(isMine) : jobs;
  const rows = [...shown].sort(
    (a, b) => Number(finished(a)) - Number(finished(b)) || a.client.name.localeCompare(b.client.name) || b.year - a.year,
  );
  const waiting = rows.filter((job) => !finished(job)).length;

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-navy/80">
        Companies at finalisation. When you receive the report and XBRL, record the date you acknowledged them. Then record the date the MBRS was submitted.
      </p>

      <nav aria-label="Whose companies" className="flex flex-wrap gap-1 text-sm">
        <Link
          href="/jobs"
          aria-current={!mine ? "page" : undefined}
          className={!mine ? "rounded-md bg-cobalt px-3 py-1.5 text-white" : "rounded-md border border-line bg-white px-3 py-1.5 text-navy hover:border-cobalt"}
        >
          All companies ({jobs.length})
        </Link>
        <Link
          href="/jobs?mine=1"
          aria-current={mine ? "page" : undefined}
          className={mine ? "rounded-md bg-cobalt px-3 py-1.5 text-white" : "rounded-md border border-line bg-white px-3 py-1.5 text-navy hover:border-cobalt"}
        >
          Mine ({jobs.filter(isMine).length})
        </Link>
      </nav>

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
                  // The Assistant helps only on the companies they are appointed to.
                  const mayRecord = canRecord && (viewer.role !== "SECRETARIAL_ASSISTANT" || job.client.secretarialAssistantId === viewer.id);
                  const cell = (step: "ACKNOWLEDGE" | "MBRS") => {
                    const on = step === "ACKNOWLEDGE" ? job.reportAcknowledgedAt : job.mbrsSubmittedAt;
                    const by = step === "ACKNOWLEDGE" ? job.reportAcknowledgedBy : job.mbrsSubmittedBy;
                    if (on) {
                      return (
                        <span>
                          {formatDate(on)}
                          {by && <span className="block text-xs text-navy/80">by {by.name}</span>}
                        </span>
                      );
                    }
                    if (ready && canRecord && !mayRecord) return <span className="text-navy/80">Not appointed to you</span>;
                    if (!ready || !mayRecord) {
                      return <span className="text-navy/80">{job.xbrlGeneratedAt ? "Waiting" : "Waiting for the report and XBRL"}</span>;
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
                          FY {job.year} · {job.stage ? STAGE_LABELS[job.stage] : ""}
                        </span>
                      </td>
                      <td>
                        {job.client.secretarial?.name ?? <span className="text-navy/80">Not assigned</span>}
                        {job.client.secretarialAssistant && <span className="block text-xs text-navy/80">Assistant: {job.client.secretarialAssistant.name}</span>}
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
                  {job.client.name} <span className="text-navy/80">· FY {job.year}</span>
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
