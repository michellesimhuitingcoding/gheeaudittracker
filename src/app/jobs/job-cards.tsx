import { Card, DataTable } from "@/components/ui";
import type { Role, TimesheetCategory, TimesheetLock } from "@/generated/prisma/enums";
import { formatDate } from "@/lib/deadlines";
import { formatDateTime } from "@/lib/format";
import type { FormState } from "@/lib/form-state";
import { formatRinggit } from "@/lib/timecost/timecost";
import type { BillingTarget } from "@/lib/timesheet/billing";
import { LOCK_LABELS, canAdvanceLock, nextLock } from "@/lib/timesheet/lock";
import { CATEGORY_LABELS } from "@/lib/timesheet/permissions";
import { canViewTimesheetOf } from "@/lib/timesheet/visibility";
import { markTimeBilledAction, sendBillFigureAction, setTimeLockAction } from "./actions";
import { BillFigureForm, JobTeamForm, TimesheetLockButton } from "./job-forms";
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

type Billing = {
  id: string;
  upTo: Date;
  hours: { toString(): string };
  amount: { toString(): string };
  billedAt: Date | null;
  sentBy: { name: string };
  billedBy: { name: string } | null;
};

export function TimesheetCard({
  viewer,
  client,
  entries,
  billings,
  lock,
  reviewed,
  billed,
  target,
  lockedTo,
  compare,
  advanceAction,
}: {
  viewer: { id: string; role: Role };
  client: { managerId: string | null; partnerId: string | null };
  entries: Entry[];
  billings: Billing[];
  lock: TimesheetLock;
  reviewed: { by: string; at: Date } | null;
  billed: { by: string; at: Date } | null;
  target: BillingTarget;
  lockedTo: Date | null;
  compare: { budgetHours: number | null; budgetCost: number | null; hours: number; cost: number };
  advanceAction: Action;
}) {
  const visible = entries.filter((entry) => canViewTimesheetOf(viewer, entry.staff));
  const total = Math.round(entries.reduce((sum, entry) => sum + Number(entry.hours), 0) * 100) / 100;
  const lockTo = nextLock(lock);
  // The Manager and Partner settle the figure; they and Admin are the only ones who see amounts.
  const settles = canAdvanceLock(viewer, client, "REVIEWED");
  const seesAmount = canAdvanceLock(viewer, client, "BILLED");
  const waiting = billings.find((row) => !row.billedAt);

  return (
    <div id="timesheet" className="scroll-mt-20">
      <Card title="Timesheet on this job">
        {visible.length === 0 ? (
          <p className="text-sm text-navy/70">{entries.length === 0 ? "No time logged yet." : "No entries you can read."}</p>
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
        {lock === "OPEN" && (settles || lockedTo) && (
          <div className="flex flex-col gap-2 border-t border-line pt-4">
            <p className="text-sm text-navy">
              {lockedTo ? (
                <>
                  Time up to <strong>{formatDate(lockedTo)}</strong> is locked.
                </>
              ) : (
                "Time is not locked."
              )}
              <span className="text-navy/60"> Time for later days can still be logged.</span>
            </p>
            {settles && (
              <div className="flex flex-wrap gap-3">
                <TimesheetLockButton action={setTimeLockAction.bind(null, target, true)} label="Lock up to today" />
                {lockedTo && <TimesheetLockButton action={setTimeLockAction.bind(null, target, false)} label="Unlock" />}
              </div>
            )}
          </div>
        )}
        {(settles || (seesAmount && billings.length > 0)) && (
          <div className="flex flex-col gap-3 border-t border-line pt-4">
            <h3 className="text-sm font-semibold text-navy">Bill</h3>
            {settles && (
              <p className="text-sm text-navy">
                Budget: <strong>{compare.budgetHours === null ? "no hours set" : `${compare.budgetHours} h`}</strong>
                {compare.budgetCost !== null && <> · <strong>{formatRinggit(compare.budgetCost)}</strong></>}
                <span className="block">
                  Actual: <strong>{compare.hours} h</strong> · <strong>{formatRinggit(compare.cost)}</strong>
                </span>
              </p>
            )}
            {billings.length > 0 && (
              <ul className="flex flex-col divide-y divide-line text-sm text-navy">
                {billings.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <span>
                      <span className="font-semibold">{formatRinggit(Number(row.amount))}</span>
                      <span className="text-navy/60">
                        {" "}
                        · sent by {row.sentBy.name} on {formatDate(row.upTo)}
                      </span>
                      <span className="block">
                        {row.billedAt ? `Billed on ${formatDate(row.billedAt)}${row.billedBy ? ` by ${row.billedBy.name}` : ""}` : "Waiting for Admin to bill"}
                      </span>
                    </span>
                    {!row.billedAt && seesAmount && <TimesheetLockButton action={markTimeBilledAction.bind(null, row.id)} label="Mark billed" />}
                  </li>
                ))}
              </ul>
            )}
            {settles && <BillFigureForm action={sendBillFigureAction.bind(null, target)} current={waiting ? Number(waiting.amount).toFixed(2) : ""} />}
          </div>
        )}
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <p className="text-sm text-navy">
            Whole job: <strong>{LOCK_LABELS[lock]}</strong>
            {lock === "OPEN" && <span className="text-navy/60"> · close it only when no more time will be logged</span>}
          </p>
          {reviewed && (
            <p className="text-sm text-navy/70">
              Reviewed by {reviewed.by} at {formatDateTime(reviewed.at)}
            </p>
          )}
          {billed && (
            <p className="text-sm text-navy/70">
              Billed by {billed.by} at {formatDateTime(billed.at)}
            </p>
          )}
          {lockTo && canAdvanceLock(viewer, client, lockTo) && (
            <TimesheetLockButton action={advanceAction} label={lockTo === "REVIEWED" ? "Close timesheet for the whole job" : "Mark whole job Billed"} />
          )}
        </div>
      </Card>
    </div>
  );
}
