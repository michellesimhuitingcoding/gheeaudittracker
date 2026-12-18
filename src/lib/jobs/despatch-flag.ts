// The "Despatch not done" remark. It replaces chasing: nobody is sent a notice, but the job shows the remark
// wherever it is listed until its despatch is recorded or marked as nothing to hand over.

// Jobs finished before this day carry no remark, so the history of old jobs is not flagged all at once.
export const DESPATCH_FLAG_FROM = "2026-12-18";

type Job = {
  kind: "audit" | "tax";
  stage: string | null;
  despatchedAt: Date | null;
  noDespatch: boolean;
  // When the job reached its last stage (the last stage change, or when it was opened).
  finishedAt: Date;
};

// Audits are finished at their last stage; tax jobs at Despatch (closing forms) or Done.
export function despatchPending(job: Job): boolean {
  const finished = job.kind === "audit" ? job.stage === "DESPATCH" : job.stage === "DESPATCH" || job.stage === "DONE";
  if (!finished || job.despatchedAt || job.noDespatch) return false;
  return job.finishedAt >= new Date(`${DESPATCH_FLAG_FROM}T00:00:00Z`);
}
