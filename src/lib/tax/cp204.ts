// The CP204 follow-up list: for each tax estimate still running, where its three revision reminders stand.
export type RevisionState = "done" | "overdue" | "open" | "later";

export type Cp204Job = {
  id: string;
  client: { id: string; name: string };
  periodEnd: string;
  stage: string;
  reminders: { month: number; status: "OPEN" | "REVISED" | "NO_CHANGE"; opensOn: string; dueOn: string; submittedOn: string | null }[];
};

export type Cp204Row = {
  id: string;
  clientId: string;
  client: string;
  periodEnd: string;
  stage: string;
  reminders: { month: number; state: RevisionState; label: string; dueOn: string }[];
  // The reminder that needs doing next: the earliest one not answered.
  next: { month: number; dueOn: string; state: RevisionState } | null;
};

const stateOf = (reminder: Cp204Job["reminders"][number], today: string): RevisionState =>
  reminder.status !== "OPEN" ? "done" : reminder.dueOn < today ? "overdue" : reminder.opensOn <= today ? "open" : "later";

const LABELS: Record<RevisionState, string> = { done: "Answered", overdue: "Overdue", open: "Ask the client", later: "Not yet" };
const URGENCY: Record<RevisionState, number> = { overdue: 0, open: 1, later: 2, done: 3 };

export function cp204Rows(jobs: Cp204Job[], today: string): Cp204Row[] {
  const rows = jobs.map((job) => {
    const reminders = [...job.reminders]
      .sort((a, b) => a.month - b.month)
      .map((reminder) => {
        const state = stateOf(reminder, today);
        const label = reminder.status === "REVISED" ? "Revised" : reminder.status === "NO_CHANGE" ? "No change" : LABELS[state];
        return { month: reminder.month, state, label, dueOn: reminder.dueOn };
      });
    const next = reminders.find((reminder) => reminder.state !== "done") ?? null;
    return { id: job.id, clientId: job.client.id, client: job.client.name, periodEnd: job.periodEnd, stage: job.stage, reminders, next: next ? { month: next.month, dueOn: next.dueOn, state: next.state } : null };
  });
  // Overdue first, then the ones to ask now, then by the nearest due date. Fully answered ones last.
  return rows.sort(
    (a, b) =>
      URGENCY[a.next?.state ?? "done"] - URGENCY[b.next?.state ?? "done"] ||
      (a.next?.dueOn ?? "9999").localeCompare(b.next?.dueOn ?? "9999") ||
      a.client.localeCompare(b.client),
  );
}
