# Source-level assessment: financial periods, rollover, Advance Allocation, Pre-Audit

Compared against branch `claude/wizardly-turing-lk5kp1` at `73bb1f0` (successor of `8d05687`; docs only since).
Status: ASSESSMENT AND PROPOSAL. No code, schema, production data or deployment changed.

## 1. Source-level compatibility assessment

### 1A. Findings confirmed in the code

| # | Your finding | Confirmed? | Evidence (file, function) | Risk |
|---|---|---|---|---|
| B1 | Team is stored at client level; opening a job with a team changes existing jobs | **Yes** | `jobs/service.ts` `createAuditJob` calls `saveTeam(tx, actor.id, clientId, team, client)`; `tax/service.ts` does the same. Team lives in `Client.managerId`, `seniorId`, `ClientAssignedStaff`. About **59 files** read it | **High.** Opening FY2027 with a new PIC changes the PIC on an unfinished FY2026 job |
| B2 | Historical dates derived from the client's *current* year end | **Yes** | `periodEndFor("FORM_C", job.year, client)` used in `jobs/completion.ts` (archive blockers), `jobs/[id]/page.tsx`, `tax/service.ts` (`openFormCForAudit`), `jobs/to-open.ts`, `calendar-deadlines.ts`, `deadlines.ts`, `commercial/*`, `home/plan-service.ts` | **High.** Change a company's year end from 30 Jun to 31 Dec and every old audit and Form C lookup points at the wrong date |
| B2b | `AuditJob` unique on (clientId, year) | **Yes** | `@@unique([clientId, year])` | **Medium.** A change of year end can produce two periods ending in the same calendar year (for example a short period). The second cannot be created. `TaxJob` is safer: it already stores `periodEnd` |
| B3 | Form C follows audit completion; Form E is automatic | **Yes** | `openFormCForAudit` (idempotent by clientId + FORM_C + periodEnd); `openDueFormEJobs` (Feb to Jun) | Low if preserved. Risk is a second path (rollover) creating Form C too |
| B4 | Open Jobs has a 12-month backward window | **Yes** | `to-open.ts`: `behind = monthsOn(today, -12)`; years `thisYear-1 ... +2` | **Medium.** A 2023 period never opened silently disappears from the list |
| B5 | Daily tasks, cron, backup, leavers | **Yes, all exist** | `daily/tasks.ts`, `api/cron/stale-jobs/route.ts`, `instrumentation.ts`, `resignation/service.ts`, `backup/service.ts` | Must remain untouched; rollover is added as one more safe step |

### 1B. Additional risks I found

| # | Risk | Detail |
|---|---|---|
| R1 | "Done today" is in memory | `scheduler.ts` `doneFor` is lost on restart. Harmless today (tasks idempotent), but rollover needs a durable ledger |
| R2 | No lock between runs | Two overlapping runs are only protected by unique keys and Serializable retries |
| R3 | Backlog jobs share the *current* team | After a new period activates, old unfinished jobs show whatever the client team is now |
| R4 | Pre-Audit stage move | `checkStageMove` allows PRE_AUDIT to READY by Partner, or Manager when delegated. The new form must go through this path, not around it |
| R5 | `createAuditJob` writes the team **inside** the same transaction as the job | Any rollover activation reusing it inherits the B1 behaviour unless changed |
| R6 | Form C open guard | `openFormCForAudit` looks up `periodEnd` from `year + current FYE`. After an FYE change it may fail to find (duplicate) or wrongly find the job |

### 1C. Affected files by change area

| Area | Files (read or change) |
|---|---|
| Period relationship | `prisma/schema.prisma`, `jobs/service.ts`, `jobs/completion.ts`, `jobs/to-open*.ts`, `tax/service.ts`, `tax/forms.ts`, `calendar-deadlines.ts`, `deadlines.ts`, `notifications/deadlines.ts`, `commercial/{defaults,planning,portfolio,card}.ts`, `home/plan-service.ts`, `jobs/[id]/page.tsx`, `clients/[id]/page.tsx` |
| Team separation | `clients/team.ts` (`saveTeam`, `teamProblem`), `jobs/service.ts`, `tax/service.ts`, `jobs/group-open.ts`, `jobs/open.ts`, plus the ~59 readers via a helper |
| Rollover | `daily/tasks.ts` (one added step), new `rollover/` library, new ledger table |
| Pre-Audit | `jobs/stages.ts`, `jobs/preaudit-delegation.ts`, `jobs/deadline.ts`, `jobs/service.ts` (`applyStageMove`), job page |
| Monitor, Workload, Home, Calendar | `monitor/page.tsx`, `workload/page.tsx`, `home/*`, `calendar/page.tsx` (read-only additions) |

## 2. Proposed architecture: one shared foundation

```
Client (permanent, never duplicated)
  |
  +-- FinancialPeriod  (NEW)  clientId, startsOn, endsOn, months, source
  |       unique (clientId, endsOn)   |  year-end rule remembered AT THAT TIME
  |
  +-- AuditJob   year (kept) + periodId (NEW, nullable)      unchanged unique (clientId, year)
  +-- TaxJob     periodEnd (kept) + periodId (NEW, nullable)  unchanged unique key
  +-- ClientSalesRevision / ClientFeeRevision  keyed by periodEnd (already)  -> linked by endsOn, no copy
  |
  +-- PeriodPlan  (NEW, one per FinancialPeriod)  state PLANNED > READY > ACTIVE | SKIPPED
  |       +-- PeriodPlanStaff   proposed Manager, joint Managers, PIC, assistants
  |       +-- PlannedJob        audit / tax form / secretarial item (links to real job once opened)
  |
  +-- AuditPreAudit (one per AuditJob)  -> period comes from the job, nothing duplicated
  |
  RolloverRun (ledger)  +  database advisory lock
```

### How the three features share it
| Feature | Uses | Does not do |
|---|---|---|
| Rollover | Creates `FinancialPeriod` and `PeriodPlan` rows, ahead and back | Never edits an active job or the current team |
| Advance Allocation | Edits `PeriodPlanStaff` only | Does not touch `Client` team or any job |
| Pre-Audit | Hangs on `AuditJob` (so on the period) | Never creates a job, never assigns staff, never approves on save |

### Period rules (answers B2)
- `FinancialPeriod` stores its own start and end. A change of year end creates a **new rule from an effective period**; earlier periods keep their dates. Short and long periods carry their month count (the sales logic already handles this).
- Existing jobs are linked by a **migration backfill** using year + year end *as they are today*. Anything that cannot be verified is flagged "Date derived, please confirm" and is never guessed silently.
- All readers move to `job.period.endsOn`; where `periodId` is empty they fall back to today's formula, so nothing breaks mid-way.
- **Conflict to decide:** the key (clientId, year) cannot hold two periods in one calendar year. Option A: keep it and refuse (today's behaviour, safe but limiting). Option B: replace it with (clientId, periodId) in a separate, approved migration. I recommend B, later, after backfill is verified.

### Team separation (answers B1, R3, R5)
| Layer | Meaning | Where |
|---|---|---|
| Proposed | Future team for a period | `PeriodPlanStaff` |
| Effective | Team today | Existing `Client` fields (unchanged, so the 59 readers keep working) |
| On activation | Proposed becomes effective **only** when no older unfinished job would be affected, or the Manager chooses "apply to all open periods" | Single guarded function |

**Conflict to decide:** if the firm uses one team per company across all open periods (as today), this is enough. If you want an old backlog job to keep its old team after a new team starts, we need a per-job team snapshot. That touches many readers, so I would do it as its own step and only if you want it.

### Recovery (answers A6, B5)
- `RolloverRun` ledger row per run (started, finished, created, skipped, failed, reason).
- `pg_try_advisory_xact_lock`: a second run stops quietly.
- Every create is "insert if missing", protected by unique keys, so an interrupted run is simply repeated.
- Window always reaches back, so catch-up after months off needs no special code.
- Runs from the existing daily task. Existing steps are untouched.

### Rolling horizon (answers A5)
`planningMonthsAhead` setting (default 18, range 6 to 36) counted from each client's own year end. Nothing mentions a year number. Backlog is never cut off by age.

## 3. Automatic job-opening policy

Default keeps **today's behaviour**; nothing changes until you pick.

| Job | Default | Option |
|---|---|---|
| Plans, teams, deadlines, references | Automatic | n/a |
| Form E | Automatic (existing, Feb to Jun) | unchanged |
| Form C | Automatic when its audit completes (existing `openFormCForAudit`) | unchanged; rollover never creates it |
| Other recurring tax forms (CP204, Form B/BE etc.) | Manager confirms from Open Jobs ("Open all ready", up to 100) | Setting per form: Automatic |
| Audit | Manager confirms | Setting: Automatic only when the plan's team is complete and unamended-by-others |
| Secretarial | Calendar item with due dates | Job record only if you specify stages |
| Older unresolved periods (past 12 months) | **Listed, never auto-created** | Manager confirms each, because the history is unverified |

Duplicate protection: existing unique keys, plus `PlannedJob` unique (plan, kind, form), plus the same Serializable transaction. Form C and Form E checks are reused as they are.

## 4. Preservation and connection matrix

| Module | Preserved how | Connection to new foundation | Risk |
|---|---|---|---|
| Master Listing, Client Details (all staff) | Unchanged permissions | New read-only "Periods" strip | Low |
| Joint Managers, dates, reasons, rescue | Untouched tables | Plan copies only open terms of active staff | Low |
| Shared Audit and Tax team, future split | Client team kept | Plan has a service flag per slot for later separation | Low |
| Advance Allocation, capacity | New screen on `PeriodPlanStaff` | Capacity adds a "Planned" column; Away already read | Medium (new queries) |
| Firm-wide Partner Monitoring | Existing | Adds backlog by age, secretarial, planned allocation | Low |
| Signing authority | Unchanged | Plan never changes signing partners | Low |
| Pre-Audit | Existing deadline confirmation, extensions, stage history, delegation fields kept | New tables only; Ready move via `applyStageMoveTx` | **Medium** (changes how PRE_AUDIT moves) |
| Annual sales and fees | Existing append-only records | Linked by `endsOn`; no copy | Low |
| Calendar, Home, announcements, notes, queries, documents | Unchanged | Calendar and Home add "Planned" items | Low |
| Audit and Tax stages, closure, Secretarial | Unchanged | Closure stops new plans | Low |
| Timesheet, overtime, timecost, budget, billing, discount, payment | Untouched | None; nothing copied between periods | Low |
| Audit log | Append-only | System-actor entries | Low |
| Commission, payroll | Not added | n/a | n/a |
| Cron, backup, leavers, CP204 | Untouched | Rollover is one extra step | Low |

## 5. Interface changes (only these three)

**Client Details, "Financial periods" strip (read-only for most)**
```
Periods    FY ended 30 Jun 2025  Audit: Finalisation   Tax: Filed
           FY ended 31 Dec 2026* Audit: Planned         (short period, 6 months; year end changed)
           *Date confirmed by Manager 4 Jan
```
**Open Jobs, new panel at the bottom**
```
Older obligations not yet opened (3)   - not created automatically
 ABC Sdn Bhd   FY ended 30 Jun 2023   Audit   [Review and open]  [Mark not required (reason)]
```
**Advance Allocation** as in the earlier mock-up (planned team beside current team, banner "changes the plan only, not current jobs").

## 6. Regression test plan

| # | Scenario | Pass condition |
|---|---|---|
| T1 | Year-end transition (clock moved across 31 Dec) | Next period planned once; no 2027 literal in code (grep test) |
| T2 | Change of year end (Jun to Dec) | Old period dates unchanged; new rule applies from effective period; no duplicate Form C |
| T3 | Short and long periods | Month count correct; sales comparison still handles it |
| T4 | Several years of backlog (2022 to 2026 unfinished) | All stay listed; none auto-created; none lost by the 12-month window |
| T5 | Concurrent creation (parallel runs and parallel Manager click) | One plan, one job; second run exits via lock |
| T6 | Server restart and long outage | First run recreates all missing periods; ledger shows catch-up |
| T7 | Interrupted run (fail halfway) | Repeat completes; nothing doubled |
| T8 | Future allocation change | Current team and open jobs unchanged; amended plan not overwritten by later run |
| T9 | Resigned staff | Slot blank, Manager notified once; history intact |
| T10 | Form C trigger | Created only at audit completion; rollover never duplicates |
| T11 | Form E trigger | Still automatic Feb to Jun, once |
| T12 | Pre-Audit | Saving never approves; approval and Ready move are atomic; stale version refused; no duplicate audit job |
| T13 | Permissions | Fees hidden from Senior/Junior; Secretarial still no jobs or payment |
| T14 | Full existing suite | All 370 unit and 220 database tests still pass |

## 7. Conflicts and risks needing your decision

| # | Decision | My recommendation |
|---|---|---|
| D1 | Replace unique (clientId, year) with (clientId, periodId)? | Yes, but as a separate migration after the backfill is checked |
| D2 | Do old backlog jobs keep their old team, or share the current client team? | Share (as today) for now; per-job snapshot later only if you want it |
| D3 | Audit job auto-open or Manager confirm? | Manager confirm by default; optional automatic setting |
| D4 | Backfilled period dates that cannot be verified | Flag for Manager confirmation, never guess |
| D5 | Migration of live data | Not before your written approval; sandbox only |

## 8. Proposed order (after approval)
1. `FinancialPeriod`, backfill, readers with fallback (T2, T3, T14).
2. `PeriodPlan`, ledger, lock, catch-up (T1, T4 to T7, T9).
3. Team separation and activation guard (T8, T10, T11).
4. Pre-Audit on the shared foundation (T12).
5. Advance Allocation screens, then Monitor, Capacity, Home, Calendar.
Each step: tsc, lint, unit, DB, build, drift check and browser test, reported before the next.
