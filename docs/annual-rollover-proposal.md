# GHEE SPACE: Automatic Annual Rollover (PROPOSAL, nothing built yet)

Status: for Michelle's approval. No code, schema, production data or deployment has been changed.
Rule used throughout: the system never says "year-end close". Time simply moves on, and the system keeps preparing the next period by itself.

---

## 1. Code review: what already helps, and what is missing

### 1A. Already supports rollover (keep, reuse)

| # | Existing function | Where | What it already does for rollover |
|---|---|---|---|
| 1 | Self-running daily scheduler | `instrumentation.ts`, `daily/scheduler.ts` | Starts with the server, runs at once on start-up, re-checks every 15 minutes, retries after a failure |
| 2 | Idempotent daily tasks | `daily/tasks.ts` | Reminders, leaver deactivation, Form E, CP204 reminders, backup. Safe to run twice |
| 3 | Next-period suggestions | `jobs/to-open.ts` (`jobsToOpen`) | Works from each company's year end. Looks 1 year back and 2 years ahead. Never hardcodes a year. Flags overdue |
| 4 | Duplicate protection | Schema: `AuditJob (clientId, year)`, `TaxJob (clientId, form, periodEnd, title)` + Serializable transactions | A second job for the same period is refused |
| 5 | Form E auto-open | `tax/service.ts` (`openDueFormEJobs`) | The only job type created with no click. Opens 1 Feb to 30 Jun |
| 6 | Backlog across years | `jobs/backlog.ts` | Unfinished audits from older years stay open and are shown separately |
| 7 | Calendar deadlines by formula | `calendar-deadlines.ts`, `ssm/dates.ts` | Audit, SSM and tax dates are calculated from year end, so they roll forward on their own |
| 8 | Sales and fee history | `commercial/*` | Append-only, keyed by financial period. Carry-forward is already labelled "Carried forward" and never shows as zero |
| 9 | Leavers | `resignation/service.ts` | Staff are deactivated on their last day and their joint Manager terms end. History stays |
| 10 | History is never deleted | Jobs, timesheets, billing, audit log | Nothing is keyed to "the current year", so nothing is overwritten by time passing |

### 1B. Missing (this is what rollover must add)

| # | Gap | Why it matters |
|---|---|---|
| G1 | **Team is stored per company, not per period.** Manager, PIC (`seniorId`), assisting staff and joint Managers sit on the Client. | Planning next year's team today would change this year's team. Requirement 9 cannot be met without a per-period plan |
| G2 | **Audit and tax jobs are not created automatically** (only Form E). A Manager must click Open Jobs. | Requirement 4 |
| G3 | **No "planned job" state.** A job either exists (active) or does not. | Needed so future work can be prepared and amended without touching current work |
| G4 | **Secretarial has no job record.** It exists only as calendar dates. | Needs a decision (see Question 2) |
| G5 | **No run ledger.** "Done today" is held in server memory only. | After a restart nothing records what was prepared, what failed, or what was skipped. Requirement 12 needs a visible, durable record |
| G6 | **No lock between two runs.** | Two overlapping runs could race. Requirement 10 |
| G7 | **Year-end changes are not handled per period.** Changing the year end on the Client changes every period. | Requirement 11. Needs an "effective from" rule |
| G8 | **No discontinued-service or inactive-client rule for planning.** | Requirement 11 |
| G9 | **Resigned staff stay named on client allocations.** | Rollover must propose a replacement, not copy a leaver |
| G10 | **Capacity, Calendar, Home and Monitor read current jobs only.** | They need to read planned allocations too (labelled "planned") |
| G11 | **Pre-Audit does not exist yet** (the build I am about to start). | Good news: I will build it as one record per audit job, so each new period is automatically fresh |

---

## 2. Core idea: four states, one record per period

Every company has one **Period Plan** for each financial period. The plan moves by itself:

```
PLANNED  ->  READY TO OPEN  ->  ACTIVE  ->  (finished / history)
 (draft)      (year end near)    (real jobs)
```

| State | What it means | Who can change it | Counted in |
|---|---|---|---|
| **Planned** | Auto-created. Team and references copied forward as a proposal | Manager (primary, joint), Partner, Master Admin | Planning view and "Planned" capacity only |
| **Ready to open** | Trigger date reached; still editable | Same | Open Jobs list |
| **Active** | Real audit / tax jobs exist, team applied to the job | Existing job rules | Everything, as today |
| **Skipped / Discontinued** | Not needed (see section 6) | Manager | History only |

**Nothing active is ever edited by rollover.** Planned records are separate rows. Today's current-year team on the Client is untouched until the plan activates.

### New records (additive, nothing removed)

| Record | Purpose |
|---|---|
| `PeriodPlan` (one per company + period end) | State, copied references, source period, `manuallyAmendedAt` |
| `PeriodPlanStaff` | Proposed Manager, joint Managers, PIC, assistants for that period, with role |
| `PlannedJob` (audit / tax form / secretarial item) | Planned items with due dates, link to the real job once opened |
| `RolloverRun` (ledger) | Each run: date, window, created, skipped, failed, reason. Visible to Master Admin as a read-only health line |

Unique key on `PeriodPlan` is (company, period end); on `PlannedJob` it is (plan, kind, form). This blocks duplicates at database level, not only in code.

---

## 3. The complete workflow

```
Server starts / every 15 min / daily 
        |
        v
 [1] Take a lock (database advisory lock). If another run holds it, stop quietly.
        |
        v
 [2] Work out the window from TODAY (never a fixed year):
     for each ACTIVE company with a service: every period whose year end falls
     from (12 months back) to (openJobsMonthsAhead + planning horizon, default 18 months ahead)
        |
        v
 [3] For each missing period: create PeriodPlan (PLANNED) - skip if one exists
        |       copy team, references, services  (section 4)
        v
 [4] Create PlannedJobs the services need: audit, tax forms, secretarial items
        |
        v
 [5] Trigger date reached? PLANNED -> READY TO OPEN  (appears in Open Jobs)
        |
        v
 [6] Activation (section 5): create the REAL job through the existing createAuditJob / createTaxJob
        |
        v
 [7] Refresh: capacity, Calendar, Home reminders, Monitor read the new state
        |
        v
 [8] Write RolloverRun ledger + audit log entry (system actor). Release lock.
```

**Catch-up (Req 12).** The window in step 2 always reaches back 12 months, and every step is "create only if missing". So after a shutdown of one day or six months, the first run after restart builds everything that should exist by now, in the correct order. The ledger shows what was caught up and from when. A run that fails halfway is simply repeated; finished parts are skipped.

**No staff action (Req 14).** Nobody presses a rollover button. Managers only review and amend plans if they wish. Master Admin only sees a health line (last run OK / failed), as with the backup page today.

---

## 4. What is carried forward

| Item | Rule | Label shown |
|---|---|---|
| Manager | Copied if still active and still a Manager | "Proposed" |
| Joint Managers | Copied only if their term is open and they are active | "Proposed" |
| PIC and assisting staff | Copied if active, not resigning before the period, and service still needed. A leaver is left **blank** with "Needs a replacement" | "Proposed" / "Needs replacement" |
| Annual sales | Last Finalised, else Confirmed, else Preliminary figure, with its period | "Planning reference (FY2026)", never "actual" |
| Audit fee, Tax fee | Latest agreed revision per service. Not annualised | "Planning reference" |
| Counts needed (stock, cash, PPE) | From last year's job, as the existing hint does | "Last year needed" |
| Pre-Audit | **Not copied.** A new blank Pre-Audit is created when the audit job activates | "Fresh" |
| Timesheets, overtime, timecost, billing, payment status, approvals, notes | **Never copied.** They belong to the old job and stay there | n/a |

If no reference exists, the plan shows "Not recorded", never RM 0.00.

---

## 5. How a planned job becomes an active job

| Trigger | Action |
|---|---|
| Today reaches `openJobsMonthsAhead` before the year end (the existing Open Jobs setting) | Plan becomes **Ready to open**; row appears in Open Jobs, already filled with the planned team |
| Year end has passed and the job is not open | Row turns red "Overdue to open" (existing behaviour) |
| Manager clicks Open (or the system auto-opens, see Question 1) | The existing `createAuditJob` / `createTaxJob` runs with the plan's team. The plan stores the job id |
| Job exists | Plan becomes **Active**. The team now lives on the job, exactly as today |

Safeguards:
- Activation uses the same Serializable transaction and unique keys, so two Managers or the scheduler cannot create two jobs.
- A staff member **manually amended** in a plan is never overwritten by a later rollover run (`manuallyAmendedAt` is respected).
- The Client's current-year team is only updated when the plan activates and it is the current period.

---

## 6. Edge cases (Req 11)

| Case | Rule |
|---|---|
| Inactive or dormant company | No new plans. Existing plans for future periods are marked Skipped, not deleted. Reactivation rebuilds missing plans next run |
| Resigned / inactive staff | Dropped from proposals; slot shows "Needs replacement"; Manager notified once |
| Change of financial year end | Entered with an **effective-from period**. Past periods keep their old year end. Future plans are rebuilt only if not manually amended, otherwise flagged for review. A short or long period shows its month count (the existing sales rule) |
| New company | Plans start from its first year end after incorporation. No team to copy, so "Needs allocation" |
| Discontinued service | Service ends with an effective date; later plans omit that service; earlier jobs untouched |
| Closure case in progress | No new plans after the closure effective date |
| Unfinished jobs and backlog | Never closed or moved. They stay open across years and stay in the backlog list |

---

## 7. Connections: every existing module stays linked

| Module | How it connects |
|---|---|
| Open Jobs | Reads Ready-to-open plans; same screen, same permissions |
| Client Details | New "Future periods" card (read-only for others, editable for the Manager) |
| Advance Allocation | This **is** the planning screen for Planned plans |
| Staff Capacity and Workload | Separate "Planned" column; current load unchanged. Away dates already shown |
| Calendar | Planned items appear dotted "Planned"; become solid on activation |
| Home | Reminders: "Needs replacement", "Ready to open", "Overdue to open" for the right Manager only |
| Partner Monitoring | Counts of plans by state; firm-wide, with the existing own-portfolio toggle |
| Pre-Audit | Fresh record created on activation |
| Fees and sales | Planning references only; fees hidden from Seniors and Juniors as now |
| Audit log | System-actor entries; append-only |
| Timesheet, overtime, billing, payment | Untouched |

---

## 8. Visual mock-ups (layout only; existing login and layout unchanged)

### A. Client Details: "Future periods" card
```
+-- Future periods ------------------------------------------------------+
| FY ending 31 Dec  Status            Team (proposed)         Reference  |
| ---------------------------------------------------------------------- |
| current           ACTIVE            (as today)              -          |
| next              PLANNED           Mgr: A. Tan  PIC: B. Lim           |
|                   Edited 3 Jan by A. Tan  "Amended"         Sales: RM 1.2m (FY prior, Confirmed)
|                                                             Audit fee: RM 8,000 (planning reference)
| next + 1          PLANNED           Mgr: A. Tan  PIC: -- Needs replacement
|                                                             Not recorded
|                                              [Amend team]  [Skip period] |
+------------------------------------------------------------------------+
```

### B. Advance Allocation (Manager)
```
Period: [ next year v ]   View: [ My portfolio | Whole firm ]
+-----------------+----------+----------+------------+---------------+
| Company         | Manager  | PIC      | Assistants | State         |
+-----------------+----------+----------+------------+---------------+
| ABC Sdn Bhd     | A. Tan   | B. Lim   | C. Wong    | PLANNED       |
| XYZ Enterprise  | A. Tan   | (leaver) | -          | NEEDS REPLACEMENT |
| New Co Sdn Bhd  | -        | -        | -          | NEEDS ALLOCATION  |
+-----------------+----------+----------+------------+---------------+
Capacity: B. Lim  current 6 | planned 4 | away 2 weeks in March
Banner when you save: "Saved at 10:42. This changes the plan only, not current jobs."
```

### C. Open Jobs (existing screen, one extra column)
```
Company     Year   Job     Due         Status         Planned team
ABC Sdn Bhd 2027   Audit   30 Jun      READY TO OPEN  A. Tan / B. Lim   [Open]
```

### D. Master Admin health line (read-only, no action)
```
Rollover: last run today 03:15 OK. Created 12 plans, skipped 340 (already existed).
Caught up after restart on 2 Jan: 4 plans.     No action needed.
```

---

## 9. Hard rules (checklist for tests)

1. No year number in code or data; all dates come from today and each company's year end.
2. Running the job twice, or at the same time, creates nothing new (tests with parallel runs).
3. Server off for days or months, then on: everything missing is created; ledger says so.
4. A manually amended future allocation survives every later run.
5. Current-year assignments do not change when a future plan is amended.
6. Existing 370 unit and 220 database tests still pass; new tests added per step.
7. No migration on production without your approval. Sandbox only.

## 10. Build order (after you approve)

| Step | Content | Tested by |
|---|---|---|
| R1 | Tables, `RolloverRun`, advisory lock, plan creation and carry-forward (no screens) | DB tests: duplicates, concurrency, catch-up, leavers, inactive |
| R2 | Activation through existing job creation; Open Jobs column | DB tests + browser |
| R3 | Client "Future periods" card and Advance Allocation screen | Browser |
| R4 | Capacity, Calendar, Home, Monitor connections | Browser + regression |
| R5 | Year-end change, discontinued service, closure, health line | DB tests |

Pre-Audit is built first (already approved), as one record per audit job, so R2 gives every new period a fresh one.

## 11. Questions I need you to decide

1. **Auto-open or Manager click?** Plans, teams and deadlines will be prepared automatically. Should the real audit and tax jobs also open automatically (my recommendation for tax forms already on the Form E pattern), or should the Manager still click Open once the plan shows "Ready to open"? Auto-opening an audit starts the clock and may email reminders to staff.
2. **Secretarial:** a calendar item only (as now), or a real job record with stages? Recommendation: planned item with due dates only, no stages, until you specify a workflow.
3. **Planning horizon:** how many months ahead should plans be prepared? Recommendation: 18 months.
4. **Replacement of a leaver:** leave blank and notify the Manager (recommended), or default to the Manager as PIC?
