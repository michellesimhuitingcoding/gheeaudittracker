import { Card, DataTable } from "@/components/ui";
import type { Role, TimesheetCategory, TimesheetLock } from "@/generated/prisma/enums";
import { formatDate } from "@/lib/deadlines";
import type { FormState } from "@/lib/form-state";
import type { BillingTarget } from "@/lib/timesheet/billing";
import { canAdvanceLock } from "@/lib/timesheet/lock";
import { CATEGORY_LABELS } from "@/lib/timesheet/permissions";
import { canViewTimesheetOf } from "@/lib/timesheet/visibility";
import { setTimeLockAction } from "./actions";
import { JobTeamForm, TimesheetLockButton } from "./job-forms";
import type { TeamChoice } from "./team-fields";

// Cards the audit job page and the tax job page both show.

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

// Who does the work. `choice` is given to the client's Manager, who may change it here.
export function TeamCard({
  action,
  choice,
  senior,
  assigned,
}: {
  action: Action;
  choice: TeamChoice | null;
  senior: string | null;
  assigned: string[];
}) {
  return (
    <div id="people" className="scroll-mt-20">
      <Card title="Who handles it">
        {choice ? (
          <JobTeamForm action={action} team={choice} />
        ) : (
          <p className="text-sm text-navy">
            Person in charge: <span className="font-semibold">{senior ?? "not assigned"}</span>
            <span className="block">Assisting staff: {assigned.join(", ") || "none"}</span>
          </p>
        )}
      </Card>
    </div>
  );
}

type Entry = {
  id: string;
  date: Date;
  category: TimesheetCategory;
  hours: { toString(): string };
  note: string | null;
  staff: { id: string; name: string; role: Role };
};


export function TimesheetCard({
  viewer,
  client,
  entries,
  lock,
  target,
  lockedTo,
}: {
  viewer: { id: string; role: Role };
  client: { managerId: string | null; jointManagers?: { staffId: string }[]; partnerId: string | null };
  entries: Entry[];
  lock: TimesheetLock;
  target: BillingTarget;
  lockedTo: Date | null;
}) {
  const visible = entries.filter((entry) => canViewTimesheetOf(viewer, entry.staff));
  const total = Math.round(entries.reduce((sum, entry) => sum + Number(entry.hours), 0) * 100) / 100;
  // The Manager and Partner lock the time.
  const settles = canAdvanceLock(viewer, client, "REVIEWED");

  return (
    <div id="timesheet" className="scroll-mt-20">
      <Card title="Timesheet on this job">
        {visible.length === 0 ? (
          <p className="text-sm text-navy/80">{entries.length === 0 ? "No time logged yet." : "No entries you can read."}</p>
        ) : (
          <div className="max-h-80 overflow-auto">
            <DataTable>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Who</th>
                  <th>Category</th>
                  <th>Hours</th>
                  <th>What was done</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((entry) => (
                  <tr key={entry.id}>
                    <td className="whitespace-nowrap">{formatDate(entry.date)}</td>
                    <td>{entry.staff.name}</td>
                    <td>{CATEGORY_LABELS[entry.category]}</td>
                    <td>{entry.hours.toString()}</td>
                    <td className="whitespace-pre-wrap">{entry.note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </div>
        )}
        {entries.length > 0 && (
          <p className="text-sm text-navy">
            Total logged on this job: <strong>{total} h</strong>
          </p>
        )}
        {(settles || lockedTo || lock !== "OPEN") && (
          <div className="flex flex-col gap-2 border-t border-line pt-4">
            <p className="text-sm text-navy">
              {lock !== "OPEN" ? (
                "The whole job is locked."
              ) : lockedTo ? (
                <>
                  Time up to <strong>{formatDate(lockedTo)}</strong> is locked.
                </>
              ) : (
                "Time is not locked."
              )}
              {lock === "OPEN" && <span className="text-navy/80"> Time for later days can still be logged.</span>}
            </p>
            {settles && (
              <div className="flex flex-wrap gap-3">
                {lock === "OPEN" && <TimesheetLockButton action={setTimeLockAction.bind(null, target, true)} label="Lock timesheet" />}
                {(lockedTo || lock !== "OPEN") && <TimesheetLockButton action={setTimeLockAction.bind(null, target, false)} label="Unlock" />}
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
