// Who may act on one job, as opposed to who may see the company.
//
// A company's assisting staff rows are of two kinds: the standing team (retainedForPeriodId null), and people kept on only
// for an older unfinished period (retainedForPeriodId = that period). The kept people may still see the company, but they may
// act only on the job for their own period. A job with no period (calendar-year tax forms, CP204B) is the standing team's.
export type AssignmentRow = { staffId: string; retainedForPeriodId?: string | null };

export function staffOnJob(rows: readonly AssignmentRow[], periodId: string | null | undefined): string[] {
  return rows.filter((row) => !row.retainedForPeriodId || (!!periodId && row.retainedForPeriodId === periodId)).map((row) => row.staffId);
}

// The same rows, kept whole (for callers that need each person's role too).
export function rowsOnJob<T extends AssignmentRow>(rows: readonly T[], periodId: string | null | undefined): T[] {
  return rows.filter((row) => !row.retainedForPeriodId || (!!periodId && row.retainedForPeriodId === periodId));
}

// Narrows a loaded job's company team to the people who may act on this job. Call it straight after loading the job, before
// any permission check, so every existing check (Manager, person in charge, assigned staff) then reads per job.
export function scopeJob<J extends { periodId: string | null; client: { assignedStaff: AssignmentRow[] } }>(job: J): J {
  (job.client as { assignedStaff: AssignmentRow[] }).assignedStaff = rowsOnJob(job.client.assignedStaff, job.periodId);
  return job;
}
