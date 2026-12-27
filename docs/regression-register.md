# Regression register: Phase 0 (branch `claude/wizardly-turing-lk5kp1`)

Environment: sandbox PostgreSQL 16, synthetic data only. No live data, no production change.
Result key: PASS (automated test run), CODE (changed and type-checked, not clicked in a browser), NOT RUN.

| ID | Item | Change | Test | Result |
|---|---|---|---|---|
| QA01 | MBRS before acknowledgement | `src/lib/jobs/secretarial.ts`, job page, Secretarial list | `closing.db.test.ts` (archive test) | PASS (service); CODE (screens) |
| QA02 | New job for removed or gone company | `newJobBlocked` in `src/lib/clients/working.ts`; `createAuditJob`, `createTaxJob` | `phase0.db.test.ts` | PASS |
| QA03 | New time on a removed company's job | `src/lib/timesheet/service.ts` (add only, edits allowed) | `phase0.db.test.ts` | PASS |
| QA05 | Undo refusal hidden | `undo-button.tsx`, `group-actions.ts` | `phase0.db.test.ts` | PASS (service); CODE (button) |
| QA06 | Duplicate timesheet submit | token column and check, form hidden field | `phase0.db.test.ts` (sequential and concurrent) | PASS (service); CODE (form) |
| QA09 | Tax-only bill removes pending audit bill | `sendCompanyBill` keeps unsent part | `phase0.db.test.ts`, `billing.db.test.ts` | PASS |
| QA10 | Undo job with budget or work | `workOnJob` in `group-open.ts` | `phase0.db.test.ts` | PASS |
| QA11 | Two billing statuses | `settleBillingGroup`, `settleAuditJobBilled`, `settleTaxJobBilled` | `phase0.db.test.ts` | PASS |
| QA13 | "Not assigned" label | `group-form.tsx` | none (label) | CODE |
| QA18 | Secretarial `/timesheet` | `src/app/timesheet/page.tsx` | none | CODE |
| QA25 | Withdraw wording | `src/lib/closures/service.ts` | none | CODE |
| C2 | Master Admin rescue needs reason | `completeAdminStep`, `completeTaxAdminStep`, `AdminStepButton` | `closing.db.test.ts`, `phase0.db.test.ts` | PASS (service); CODE (form) |
| Restore | Restore test over 5 s | 60 s limit, timing measured | `restore.db.test.ts` | PASS |

Full run on this branch (Step 1 complete): tsc clean, ESLint clean, 369 unit tests, 220 database tests (48 files), production build OK, fresh migrations apply and match the schema (no drift). Browser walkthrough on synthetic data: appointment, future appointment, three-Manager limit, collapsible history, role restrictions, termination, former and future Manager lose access, concurrent appointment, Master Admin rescue forms, undo, duplicate timesheet click, Secretarial timesheet message, billing from joint Manager to Admin.

| JM | Joint Managers: model, service, central permissions, screens | `managers.ts`, `manager-of.ts`, `manager-card.ts`, `managers-card.tsx`, `ClientJointManager` | `managers.db.test.ts`, `managers-wiring.db.test.ts`, `managers-dates.db.test.ts`; browser walkthrough | PASS |
| JM2 | Effective dates, three-Manager cap, withdraw, leaver, primary change keeps PIC, concurrent appointment, reasons hidden from others | `managers.ts`, `manager-card.ts` | `managers-dates.db.test.ts` (12) and browser | PASS |
| JM3 | Primary Manager change: compulsory reason, effective date, team snapshot, reasons hidden from others, legacy shown as Not recorded | `managers.ts` (`recordManagerChange`), `service.ts`, `bulk.ts`, `manager-card.ts` | `managers-dates.db.test.ts`, `clients.db.test.ts`; browser | PASS |
| SV | Clear save confirmation (tick, time, scrolled into view) | `form-message.tsx` | browser | PASS |
| FS1 | Annual sales and agreed fees: append-only revisions, statuses, sources, permissions, concurrency, YoY, baseline, totals | `src/lib/commercial/*`, `commercial-card.tsx`, `pre-audit-financials.tsx`, workload, open jobs, monitor | `rules.test.ts`, `commercial.db.test.ts`; browser | PASS |
| C2b | Master Admin stage-move rescue reason (audit and tax) | `isStageRescue`, `isTaxStageRescue`, `StageMoveForm` | `managers-dates.db.test.ts`; browser | PASS |
| C1C4 | Secretarial may read any client's ordinary details (still no jobs, notes, payment); Partner Monitor is firm-wide with an own-portfolio toggle; Secretarial has no Monitor; workload counts show whole workload while sales and fees add up only for companies the viewer may see | `secretarial-access.ts`, `monitor/page.tsx`, `portfolio.ts`, `workload/page.tsx` | `secretarial-access.db.test.ts`, `commercial.db.test.ts`, `monitor.test.ts` | PASS (unit, DB); browser check pending |
| FP1 | Financial periods: one permanent client, one `FinancialPeriod` per period end; audit and non-calendar tax jobs linked; period pinned before a year end change; Form C after audit keeps the audit's period; confirm worked-out dates; backup counts include periods | `periods/*`, `jobs/service.ts`, `jobs/completion.ts`, `tax/service.ts`, `clients/service.ts`, `clients/[id]/periods-card.tsx`, `backup/restore.ts`, migration `20270210000000` | `periods.db.test.ts`, `dates.test.ts`; migration check on populated copy; browser | PASS |
| FP2 | Period dates (start, end, short/long, unknown never guessed); authorised correction with source, reason, history and stale-screen refusal; several periods in one calendar year; one audit per period (database rule + trigger); Open Jobs, bulk opening, backlog, Calendar, budget, billing and sales pre-fill follow the period | `periods/{span,service,dates}.ts`, `jobs/{service,to-open*,group-open,open,backlog}.ts`, `calendar-deadlines.ts`, `timesheet/{company-budget,billing}.ts`, `commercial/{planning,defaults}.ts`, migration `20270211000000` | `span.test.ts`, `connections.test.ts`, `periods-b.db.test.ts`; populated-copy migration check; browser (year end change, correction) | PASS |
| FP3 | Period team record: team written down for unfinished periods before the standing team changes (job opening, bulk assignment, client edit); finished periods untouched; no permission effect | `periods/team.ts`, `clients/{team,bulk,service}.ts` | `periods-b.db.test.ts` | PASS (record only; see workflow.md for what is not yet period-based) |
| FP4 | Retained access: people on an older unfinished period keep the company (assisting, marked with the period); standing team form shows standing only; ends on finish, leaver or handover | `periods/access.ts`, `clients/{team,bulk,service,managers}.ts`, `daily/tasks.ts` | `periods/access.db.test.ts` (7); browser (Twin Year Co) | PASS |
| FP5 | Calendar-year returns have their own billing identity (`CY-year`), no duplicate charge, old bills untouched | `timesheet/{company-budget,billing}.ts`, `periods/dates.ts` | `periods/billing-labels.db.test.ts`; browser billing | PASS |
| FP6 | Exact period shown in labels only where a year is ambiguous (Timesheet, Jobs, Workload, Home, Open Jobs, month-end) | `periods/label.ts` | `billing-labels.db.test.ts`; browser | PASS (notification text deferred) |
| FP7 | Dashboard Form C follows period year ends and job due dates | `dashboard/service.ts` | `periods/dashboard-formc.db.test.ts` | PASS |
| PA1 | Pre-Audit record: one per audit job (period); versions never overwritten; opens when the job reaches Pre-audit; never for Ready or later jobs | `preaudit/{content,service,permissions,labels}.ts`, migration `20270213000000_pre_audit` | `preaudit.db.test.ts`, `preaudit.test.ts` | PASS |
| PA2 | Staff form: 11 document categories, findings, sales (shared record), proposed work, submission minimum, Junior-only team, draft saving | `jobs/[id]/pre-audit/*` | `preaudit.db.test.ts`; browser (Twin Year Co) | PASS |
| PA3 | Manager review (mandatory), return with reason (new version), send; Partner approve, return, delegate by name for one version; stale and double approval refused | `preaudit/service.ts` | `preaudit.db.test.ts`, `jobs.db.test.ts`, `managers-wiring.db.test.ts`, `notifications.db.test.ts`; browser | PASS |
| PA4 | One approval transition to Ready (decision and stage move in one transaction); generic stage move and old delegate route cannot leave Pre-audit | `jobs/stages.ts`, `preaudit/service.ts` | `stages.test.ts`, `preaudit.db.test.ts` | PASS |
| PA5 | Effective PIC for this job and period (period team record), retained access gives no role; job-page team change moves that job's period only; role, active, locked and last day re-read at each action | `preaudit/service.ts`, `jobs/team.ts` | `preaudit.db.test.ts` | PASS |

Not yet done (later phases): joint Managers, Pre-Audit form, fees and sales baseline, advance plan, announcements scheduling, OT check, Away request, control-register refresh against the 206 baseline rows, real-server pilot and 50-user tests.

## Stage 2D connections (21/12/2026)

| ID | Behaviour | Evidence (observed) |
|---|---|---|
| PA6 | Home, Monitor, notifications name the real next actor (preparer, Manager, signing Partner or named delegate); one notice per person; exact period label | `connections.db.test.ts`; browser screenshots h1, n1, m1 |
| PA7 | Same-section stale save refused; other sections still save; changed sales, team, counts, documents or period block approval until re-review | `connections.db.test.ts` |
| PA8 | Calendar separates Proposed and Approved plan; shown only to people on the job | browser c1 |
| PA9 | Monitor lists every open audit period of a company; Client Details shows "Still working an older job"; month-end Billing shows exact period | browser m1, m2, m3 |
| PA10 | Full engagement: CP204 and Form E independent; Form C opens once on the audit period; printing and billing never mark MBRS, MITRS or Form C | `engagement.db.test.ts` |
| PA11 | Re-sending a bill replaces only that part; issued invoices untouched | `billing-labels.db.test.ts` |

Run on 21/12/2026: tsc and ESLint clean; unit 397 pass; DB 275 pass; build OK; fresh migrations plus drift "No difference detected" (including `20270214000000_pre_audit_source_stamp`). Control rows (206) remain NOT RUN at runtime; 1,123 manifest rows were symbol-checked only. The manifest count discrepancy is not yet reconciled.

## Round 2 (21/12/2026): early Form C, Monitor filters, all forms

| ID | Behaviour | Evidence (observed) |
|---|---|---|
| EF1 | Early Form C: only in Final review, only the Manager, PIC or assigned staff, one canonical job under concurrent presses, automatic trigger reuses it | `early-form-c.db.test.ts`; browser fc1, fc2 |
| EF2 | Reconciliation blocks Manager review, Partner review, Finalisation and Client OK exits; sales revision, audit sent back, or audit not final make it invalid or unavailable; ordinary Form C not gated | `early-form-c.db.test.ts`; browser fc3, fc4 |
| MF1 | Monitor service and detail filters, calculated engagement status, once-per-company totals | `engagement.test.ts` (unit); browser mon-all, mon-audit, mon-tax, mon-secretarial, mon-preaudit |
| AF1 | All 25 tax form codes open; calendar-year forms have no period; Form C due dates per period; Enterprise Form B runs to despatch with no Partner step; Form PT needs its own MITRS | `all-forms.db.test.ts` |
| RT1 | 31 routes (30 baseline plus the Pre-Audit page) x 4 roles rendered without error | `docs/route-runtime-evidence-2026-12-21.csv`: 116 checks, 0 failures, 1 route has no record in test data (`/closures/[id]`) |
| RT2 | 206 control rows: 180 have route rendering evidence only, 26 not run, **0 clicked** | `docs/control-register-runtime-2026-12-21.csv` |
| MN1 | Manifest reconciled: 1,123 data rows plus one header line = 1,124 lines. Per-kind counts add up to 1,123 (587+145+116+98+71+38+30+22+7+5+2+1+1). | counted from the baseline CSV |

Known gaps: CP204 short-period dates; CP204B absent; Fees on the review screen not browser-checked as Junior or Senior.

## Round 3 (21/12/2026): tax basis period and Monitor accuracy

| ID | Behaviour | Evidence |
|---|---|---|
| TX1 | CP204 deadline matches LHDN's four published examples; CP204B matches PR 6/2021 examples 6 and 7 | `forms.test.ts` |
| TX2 | CP204 on a short, long or combined period follows the confirmed basis start; a hand-changed date is kept; no extra return is created | `basis.db.test.ts` |
| TX3 | Individual and Enterprise Form B both run to printing, billing and despatch | `all-forms.db.test.ts` |
| MF2 | An old closed job does not complete the latest period; filters need one job to meet all of them | `engagement.test.ts` |

Deliberate changes to existing tests: CP204 expected dates moved one day earlier (forms, basis, to-open, calendar, tax tests); one Monitor filter expectation corrected because it asserted the old bug; the form-code count is 26; one slow test given a longer timeout.

## Round 4, stage 1 (21/12/2026): permissions, CP204B, dates to review

| ID | Behaviour | Evidence |
|---|---|---|
| PM1 | A Partner who is not the company's Partner or a signing partner cannot confirm or correct a period or confirm a basis period. The company's Manager, own Partner, signing partner and Master Admin can. **This tightens an earlier permission.** | `review-dates.db.test.ts` |
| TX4 | CP204B is 30 days before the relevant closing date, counted as for CP204 (31 days before the date). Both PR 6/2021 examples pass, plus leap-year, mid-month and early-March dates. | `forms.test.ts` |
| TX5 | A CP204B closing date no longer creates a financial period (it had been able to change another job's basis period). | `basis.db.test.ts` |
| DQ1 | CP204 and CP204B stored dates that differ from the corrected rule are listed read-only in the Data check; nothing is changed | `review-dates.db.test.ts` |
| DQ2 | An open job whose person in charge has left is listed in the Data check | `review-dates.db.test.ts` |

Full run: 410 unit, 293 database, ESLint and build clean.

## Round 5, stage A (21/12/2026): Job Planning & Allocation menu, investment holding

| ID | Behaviour | Evidence |
|---|---|---|
| JP1 | One menu item "Job Planning & Allocation" replaces "Open jobs" and "Job Allocation Listing". Tabs: Job Planning (Manager grades and Master Admin), Current Allocation and Staff Capacity (as the old Job Allocation Listing permission). Old pages, bulk assignment, manual opening and Undo are unchanged. | `navigation.test.ts`; browser check as Manager, Senior 1, Partner, Secretarial |
| JP2 | Staff Capacity is read-only. No salary, rate, commission or payment status. Sales and agreed fees only for roles that may list fees. | browser check (fees shown to Manager and Partner only) |
| JP3 | Backlog = an open audit job for a period older than another open period of the same company. Dormant and investment holding are counted separately. | `capacity.test.ts` |
| IH1 | Investment holding is an optional Yes / No / Not recorded field, separate from Active or Dormant. A save that does not send it leaves it unchanged and logs no false change. | `clients.db.test.ts` |

Deliberate test change: `navigation.test.ts` now asserts the `planning` key and tabs instead of `openJobs` and `workload`.
Full run: 414 unit, 294 database, ESLint clean, build OK, fresh migrations through `20270218` with "No difference detected".
Not done yet: saved plans, rollover (preview only), Audit/Tax teams.

## Round 5, stage A corrections (21/12/2026): period teams, backlog, handover, Partner view

| ID | Behaviour | Evidence |
|---|---|---|
| JP4 | Staff Capacity credits each audit and tax job to the team recorded for its own financial period; jobs without a period record use the standing team. | `capacity.test.ts`, `capacity.db.test.ts` (2025 job stays with Senior A after 2026 opened with Senior B) |
| JP5 | Current Allocation also shows each job under its period team (financial-period integration gap closed). | code change in `workload/page.tsx`; DB test on the shared loader |
| JP6 | Backlog = unfinished work for a period older than the latest ended period, whether the newer period is open, finished, unopened or with another PIC. Backlog, Overdue (past due, after any SSM extension) and Not yet opened are separate counts. | `capacity.test.ts`, `capacity.db.test.ts` (backlog unchanged after the newer job is finished) |
| JP7 | Partners open Job Planning firm-wide, read-only. Opening and allocating stay with the company's Manager; a Partner's open request is refused by the server. **Widens read access for Partners, as approved.** | `capacity.db.test.ts`, `navigation.test.ts`, browser check |
| HO1 | A leaver (last day set) keeps existing work. Open jobs and unopened jobs due after the last day, and the standing team for future periods, are flagged. Nothing is reassigned and no replacement is suggested. | `capacity.test.ts`, `capacity.db.test.ts` |
| HO2 | An open job whose PIC or assistant has left, or with no active Manager, is flagged. Away dates are a warning only and are never flagged for reassignment. | `capacity.test.ts`, `capacity.db.test.ts` |
| HO3 | "Needs attention" is shown to the company's own Manager, and firm-wide to Partners and the Master Admin. Not to Seniors, Juniors or Admin. | `capacity.test.ts`, browser check |
| AW1 | The Away reason shows only to the person, the Manager grades, Partners and the Master Admin, on Staff Capacity and Current Allocation. Others see the dates only. **Narrows what Seniors, Juniors and Admin saw on Current Allocation.** | `capacity.test.ts`, browser check (Junior cannot see "Medical leave"; Senior 1 sees their own) |
| NV1 | Sidebar says "Job Planning"; page heading stays "Job Planning & Allocation". | `navigation.test.ts`, browser check |
| PF1 | Staff Capacity loads in under 1 second with 5,500 staff and 4,700 companies (was 19 seconds before indexing by person). | timed on the test database |

Deliberate test change: `navigation.test.ts` now expects Partners to have the Job Planning tab.
Full run: 421 unit, 300 database, ESLint clean, build OK. No schema change in this stage.
Not changed: Partner Monitor lists companies by today's standing PIC (company view, by design). Away reasons elsewhere (Staff directory, Pre-Audit warnings to Manager and Partner) are unchanged.

## Stage 1 final integration (21/12/2026): enforcement, not only display

Each row below was reproduced as a failing test on commit `585c382` and passes after the change.

| ID | Finding | Fix | Evidence |
|---|---|---|---|
| EN1 | People kept on for an older period (retainedForPeriodId) passed company-level checks, so they could move the **newer** audit job. | `scopeJob` narrows the company's assisting staff to the job's own period right after the job is loaded, before any check. Used in audit stage moves and closing steps, secretarial steps, despatch, XBRL/MITRS/archive, all tax actions, early Form C, timesheets. | `periods/enforcement.db.test.ts` (failed 4 of 6 on `585c382`) |
| EN2 | Same, for timesheets: time could be logged to the newer audit and tax jobs. | as EN1 (`loggableJob`, `loggableTaxJob`) | `enforcement.db.test.ts` |
| EN3 | Same, for tax: documents received on a newer Form C and on calendar-year returns (Form E). | as EN1; jobs with no period (Form E, CP204B, calendar forms) are the standing team's only | `enforcement.db.test.ts` |
| EN4 | Same, for internal notes on a newer job. | notes check the job's period | `enforcement.db.test.ts` |
| EN5 | Kept people still act on their own older job; the standing team keeps its existing right to older jobs; access ends when the period is finished; history stays. | unchanged behaviour, now tested | `enforcement.db.test.ts` |
| MO1 | MBRS showed Completed for a finished audit with no MBRS recorded (only open audits were checked). | every audit job counts | `engagement.test.ts`, `monitor/obligations.db.test.ts` |
| MO2 | Missing latest Form B: Form B (and BE, P, TF) fell under "Other tax", which showed Completed when nothing was open, even with the latest year never opened. | new "main return" line, judged against the latest ended period exactly as Form C | `engagement.test.ts`, `obligations.db.test.ts` |
| MO3 | Form C versus MITRS: a Form C at Filed (waiting only for MITRS) showed as an open return. | Form C judged on its own filing; MITRS shows "to record" or "waiting for the return to be filed" | `engagement.test.ts`, `obligations.db.test.ts` |
| MO4 | Service-period filter: "Tax" with a period matched companies whose audit had that period (and the reverse). | the period follows the chosen service's jobs | `engagement.test.ts`, browser check |
| TO1 | Same-year obligations: a return counted as opened if any job of that form ended in the same calendar year, so the second period's Form B or CP204 (30/06 and 31/12) was never listed. | matched on the exact period end | `to-open.test.ts`, `obligations.db.test.ts` |

Monitor's status is now built by `src/lib/monitor/engagement-service.ts` (was inline in the page) so it can be tested against the database. Behaviour otherwise unchanged.
Full run: 426 unit, 310 database, ESLint clean, build OK. No schema change. Browser: Monitor for Partner, Manager and Master Admin with service and period filters and page 2, 12 of 12.
Not changed, by design: viewing. People kept on for an older period may still open the company and read its other jobs; they can no longer act on them. Managers and Partners keep company-level rights.

## Multi-period retained access and Monitor urgency (21/12/2026)

| ID | Finding | Fix | Evidence |
|---|---|---|---|
| MP1 | A person kept on for two or more older unfinished periods could act on only one (one assignment row per person and company). | The row is the company-level viewing grant only. The right to act on a job comes from the newest team recorded for that job's own period, while that period is unfinished. Any number of older periods work; unrelated newer periods give nothing. | `multi-period.db.test.ts` (FY2024 + FY2025 Senior A, FY2026 Senior B); failed on `2a1e806` |
| MP2 | Tax work counted as unfinished until stage Done, so a Form B (or other return with closing steps) at Despatch kept older access open forever. | One shared rule, `unfinishedPeriodWhere`, uses the open-tax-job rule: complete once despatch is recorded or marked not needed. | `multi-period.db.test.ts` (Form B FY2024 despatched, FY2025 no despatch) |
| MP3 | Opening a Form C automatically (and opening a job with no team chosen) re-recorded the period's team as today's team: a silent handover of the older job. | An automatic opening records a team only for a period that has none. A team chosen by the Manager at opening still applies. | `enforcement.db.test.ts` |
| MP4 | Anyone who could edit the company could tick "move older jobs". | Only the company's Manager (primary or joint) or the company's own Partner. The move is recorded (period team record HANDOVER plus audit log). A Manager can now make the move on its own, without another change on the company. | `multi-period.db.test.ts`; existing Partner handover tests still pass |
| MU1 | Monitor urgency used only the newest open audit. | Every open period older than the latest ended period raises the flag: amber; red and overdue once its own due date (after any SSM extension) has passed. | `engagement.test.ts`, `obligations.db.test.ts` |
| MU2 | MBRS still owed after a complete audit, and MITRS after a filed Form C or PT, were not shown as urgent. | Listed apart on the Monitor row under "After filing", amber. | `engagement.test.ts`, `obligations.db.test.ts` |

Full run: 427 unit, 316 database, ESLint clean, build OK. No schema change. Monitor browser check 12 of 12.
Kept: company-level viewing for kept-on staff; fee and Away-reason restrictions unchanged.

## Job Planning foundation: saved plans and rollover preview (21/12/2026)

| ID | Behaviour | Evidence |
|---|---|---|
| JPL1 | A plan is a note for the future: saving it changes no live team, job, assigned staff, access or period team record. Every save and withdrawal is kept and audit-logged. | `plans.db.test.ts` (before/after snapshot) |
| JPL2 | Only the company's own Manager (primary or joint) saves or withdraws a plan. Partner and Master Admin read the whole firm, read-only. Another Manager, Senior, Admin and Secretarial cannot. | `plans.db.test.ts`; browser check |
| JPL3 | Preview: the saved plan for the period is used; with none, the standing team is carried forward with no approval step. | `rollover.test.ts`, `plans.db.test.ts` |
| JPL4 | Inactive, resigned or leaving staff are never given work: dropped from the proposal, flagged "needs a decision", and no replacement is chosen. A plan naming one is refused. | `rollover.test.ts`, `plans.db.test.ts` |
| JPL5 | Away dates are a warning only; they never block or change the proposal. Missing person in charge or Manager stays visible. | `rollover.test.ts` |
| JPL6 | A period that already has a team record is never overwritten; older unfinished periods are listed as staying with their recorded team. | `rollover.test.ts`, `plans.db.test.ts` |
| JPL7 | The preview is read-only: viewing it creates no job, period or team record. Rollover is off; nothing activates it. | `plans.db.test.ts` |

New table `JobPlan` (migration `20270219000000_job_plan`): applied to the test and walk databases only; fresh-migration drift check "No difference detected". Not applied to any production database.
UI: Job Planning tab, new view "Next-period plans (preview)", 25 per page, "needs a decision" first, expandable rows. The Jobs to open view, bulk assignment, manual opening and Undo are unchanged.
Full run: 436 unit, 323 database, ESLint clean, build OK. Browser: Manager, Partner, Senior, Secretarial (10 of 10).

### Job Planning corrections (21/12/2026)

| ID | Item | Test | Result |
|---|---|---|---|
| JPC1 | Future, current-unopened and older-unopened kept apart; plans survive a year change; incorporation date and changed year end respected; several-year simulation | `rollover.test.ts`, `plans.db.test.ts` | PASS |
| JPC2 | 18-month horizon (configurable), year-end and status filters, planned versus actual capacity | `rollover.test.ts`, `plans.db.test.ts` | PASS |
| JPC3 | Stale save, simultaneous saves, simultaneous withdrawals, withdraw only newest, withdrawal wording | `plans.db.test.ts` | PASS |
| JPC4 | Server re-check of role, active status, leaver, Manager authority, client eligibility; activation re-check | `plans.db.test.ts` | PASS |
| JPC5 | Saved plans, period teams and assignments in backup, test restore and restore; wrong phrase changes nothing | `restore.db.test.ts` | PASS |

Full run: tsc and ESLint clean, 445 unit tests, 334 database tests. No new migration. Not applied to any production database. Automatic rollover remains off.

### Job Planning: integration improvements and rollover sandbox (21/12/2026)

| ID | Item | Test | Result |
|---|---|---|---|
| JPI1 | Opened by service-specific job on the period; team record alone does not count | `rollover.test.ts`, `lifecycle.db.test.ts` | PASS |
| JPI2 | Historical exceptions beyond 36 months; nothing manufactured; review only | same | PASS |
| JPI3 | Withdrawal shows and rechecks the replacement; confirmed against undecided capacity | same | PASS |
| JPI4 | Draft, ready, activated; activation rechecks inside the transaction | `lifecycle.db.test.ts` | PASS |
| JPI5 | Run ledger, lease, restart recovery, duplicate prevention, concurrent runs and manual opening, suppression, activation date | `lifecycle.db.test.ts` | PASS |
| JPI6 | Backup and restore count rollover runs and ledger | `restore.db.test.ts` | PASS |

Two new migrations (`20270220000000_rollover_ledger`, `20270221000000_rollover_item_manual`) applied to test and walk databases only. Fresh-migration drift check: No difference detected. Rollover is off and unscheduled.

## Final integration round (21/12/2026)
- Switch-off during an active run (lifecycle.db.test), handover (handover.db.test), monthly overtime check (overtime.db.test), populated-upgrade check, Monitor year-end filter.
- Full run: tsc, ESLint clean; 453 unit; 366 database; build clean; fresh-migration drift "No difference detected".
- Browser link sweep on the sandbox: 61 pass, 13 blocked (state not seeded), 4 tool errors, 0 failures. Button sweep not completed.

## Approved refinements round (21/12/2026): targeted regression
- PL-06: shared default unchanged; only Partner or Master Admin can set; validation (roles, one primary and two joint Managers, active staff); Tax job reads the Tax team while the Audit job keeps the shared team; visibility; future-dated and open-job coverage; return to shared; capacity counts by service. (src/lib/teams/service-team.db.test.ts)
- Admin overtime and OT revision controls (src/lib/timesheet/overtime.db.test.ts).
- Selective handover, including all-or-nothing rollback (src/lib/staff/handover.db.test.ts).
- Manual opening with Ready plans; daily scheduler call (src/lib/planning/lifecycle.db.test.ts, src/lib/daily/rollover-daily.db.test.ts).

## Consolidated test, 21/12/2026
- Handover page: Junior now sees "no permission" (was open); Partner can look but not move; Manager moves one job or one plan only (PeriodTeam or JobPlan changes by exactly one row, audit entry written).
- Admin overtime logged with no client; no hours reach any job; Secretarial still has no timesheet.
- Overtime claim: identical re-check refused, revised check with reason recorded.
- Separate Tax team: Manager cannot set it; Partner sets and returns it; both audit-logged.

## Pilot Feedback Centre
- Off: no button, no access, nothing stored. On: submit, double-click stored once, own-only view for staff, all for management and reviewers, status update, filter, rating averages, CSV, switch-off keeps records.

## Partner Monitor period connections (22/12/2026)
- Unit: completed, archived, not-opened and per-period form filters (engagement.test.ts).
- Database: period facts for a finished period, an older unfinished period and a period with no job (obligations.db.test.ts).
- Browser: Monitor stage filters Completed and Not opened, exact period with per-period status lines, year and quarter, page 2 keeps the filter. Secretarial listing separates two periods ending in the same year (checked with a temporary change to sandbox data, then restored).
- 10 users, reads and writes: all timesheet and note saves stored exactly once.

## Staff trial preparation (22/12/2026)
- Permission unit test: Partner "own portfolio" includes separate-team companies (permissions.test.ts).
- Trial accounts: all 23 logins checked (20 sign in; the locked, switched-off and former Secretarial accounts are refused as intended).
- Checklist cross-check (private): 118 checks, 64 passed in the real roles, 3 blocked by existing rules or open decisions, 51 not run by Claude (need the staff testers). No failures.
- Secretarial: printing-first, XBRL-first and missing-XBRL notices; acknowledgement, MBRS (gate, once only, audit-logged), separate MITRS; two periods in one year; external-service client.
- Monitor: filter counts agree with the database for exact period, stage, form and Secretarial filters; page 2 has no repeats; Partner Two own portfolio shows the 4 separate-Tax-team companies.
- Mixed 10-user run (reads, timesheet saves, job notes): no errors, no lost or duplicate saves.

## 22/12/2026 Round 3 (test tools and fixture only)
- T01.08 Partner One cannot act on a Partner Two job: pass (fixture P08M).
- Sign-in burst vs daily work reported separately: pass in container.
- Backup/restore round trip: pass. Popup in real Chrome: pass except the human Allow click.

## 22/12/2026 Round 4 (joint Manager Accept/Decline)
- DB tests `joint-decision.db.test.ts`: joint-only detection from the database; decline needs a reason; decline changes no job, period, joint term, team or plan; Partner and Manager notified; every active Partner when none named; accept opens once and logs; two Managers opening at the same moment give one job; group opening skips joint-only companies.
- Browser (trial DB, Chrome): primary Manager screen unchanged; joint Manager sees read-only team, Accept, Decline; short reason refused; decline reaches Partner One; accept opens one audit job and keeps the joint term.
- Secretarial Manager and PIC filters: counts match the database (PIC 99 of 99). Manager B shows 87 against 83 where B is primary, because joint-Manager companies are included.

- Access rule recorded: Secretarial roles see Payment status and Sourced-by (read-only) and filter by Manager and PIC; no amounts.

## 23/12/2026 Defect fixed: pages crashed over http on the office network
- `crypto.randomUUID` exists only on https and localhost. On `http://<office address>` the Timesheet entry page crashed for every role that logs time, and the Give Feedback form would have crashed once pilot mode was on. Replaced with `clientId()` (uses `getRandomValues`).
- Verified over a non-secure network address: five roles open Timesheet, 7 of 7 timesheet and 9 of 9 note saves seen, feedback saved, 0 errors. Earlier tests ran on localhost only, which hid it.

## 26/12/2026 Trial feedback quick fixes
- Unit: 458 passed. Database: 398 passed, 1 five-second timeout in settings.db.test.ts that passed when rerun alone. Build clean.
- Browser: entity list shows Sole proprietorship; sales form closes after save and the figure shows. Partnership skip is covered by the unit test only (no Partnership company in the trial data).

## 26/12/2026 Folded review details and next-step line
- Unit 459 passed; database (preaudit, dashboard, home, jobs) 65 passed; lint, types and build clean. Full database suite not rerun.
- Browser: Partner and Manager see the fold closed; next-step lines checked for draft, submitted and sent-to-Partner.

## 26/12/2026 No review points and extension requests
- Unit 459 passed; full database suite 399 passed; lint, types, build clean. No migration.
- Browser: Partner sees the extension heading and Decide opens the decision; the tick moved a Partner review to Clear review and recorded "No review points".

## 26/12/2026 No review points on tax reviews
- Unit 459 passed; database (tax, jobs) 74 passed; lint, types, build clean. Full database suite not rerun for this step.
- Browser: a Manager review on a Form C job cleared with the tick and recorded "No review points".

## 26/12/2026 Consolidated refinements, first batch
- Unit 461 and database 399 passed; lint, types, build clean. No migration.
- Browser: Junior saved the marked checklist and it reloaded; Partner sees the summary at 1366x768. One expectation in monitor.test.ts changed for the no-form case.
- Not yet tested: Manager send and Partner approve on screen with checklist data; SSM extension date on screen.

## 26/12/2026 Consolidated refinements, second batch
- Sourced-by optional (migration 20270301000000), several documents per save, Request update, Monitor filters.
- Unit 461 and database 401 passed; lint, types, build clean. Browser checks passed for monitor filters, Request update, multi-document save and the empty Sourced-by option.
- One unit expectation changed because Sourced-by is no longer required (approved).
- Not tested: Windows office server, other-device access, 10-user run.

## 26/12/2026 Partner Home checklist
- Unit 462 passed; database (home, counts, dashboard) 10 passed; lint, types, build clean. Full database suite last run before this change (401 passed).
- Browser at 1366x768: counts shown, approval link opens the review screen, Manager Home unchanged. Not checked on screen: a line disappearing after approval.

## 26/12/2026 Jobs summary by Manager / year end
- Unit 463 passed; types, lint, build clean. Browser: both groupings, a figure opening the matching count (112), Manager does not see the summary.
- Trial data has December year ends only. Database suite not rerun since the Partner checklist change; due before staff retest.

## 26/12/2026 Full regression before staff retest (code at 4a35ca0)
- Lint and types clean. Unit 463 passed. Build clean.
- Database: 401 passed on an empty database. On the long-used test database one reminder test exceeds the 5 s limit (thousands of leftover rows); it passes with more time.
- Migrations: fresh install (95) and upgrade of a copy from 93 applied; client, audit job and staff counts unchanged; no schema drift.
- Browser: 14 main pages for each account that can log in, no server or script errors; locked, inactive and former accounts could not log in. A Partner approval from the Home checklist moved the job to Ready and removed the line.
- Not tested: Windows office server, other-device access, 10-user load, the retest sheet with real staff.
- 27/12/2026: owner approved applying migration 20270301000000 (Sourced-by optional) to the office trial database, after a backup. Not yet applied.

## 28/12/2026 Home checklist for all roles
- Unit 465 passed; database 401 passed on an empty database; types, lint and build clean.
- Browser: Home opened for 9 roles with the expected lists.
- Not tested: Windows office server; a database test for the CP204 list and for the Partner no longer being copied on backlog reminders.

## 28/12/2026 Consolidated regression (Home, overdue wording, CP204 oversight)
- Lint, types, build clean. Unit 466 passed (after keeping decisions in Today). Database 401 passed on an empty database; the last change is Home display only. No migration.
- Browser: Home for 9 accounts; monitor filters; Jobs summary; Staff Capacity.
- Expectations changed by instruction: a late Pre-Audit is no longer counted as statutory overdue on the monitor.
- Open: statutory overdue lists are long on trial data (66 to 201); SSM annual return has no completion record so is not listed; Windows office server not tested.

## 28/12/2026 Historical lodgement (migration 20270302000000, additive, sandbox only)
- Unit 467 and database 402 passed (empty database); types, lint, build clean.
- Migration applied to a copy of the sandbox: client, audit job and period counts unchanged; no schema drift.
- Browser: record on a company page, Home and monitor verify lists, Jobs summary. Correction and withdrawal checked by database test only.
- Expectation changed by instruction: an older year's unrecorded lodgement is "to verify", not confirmed overdue.
- Gaps: no file upload (evidence is a reference); periods not recorded in the system cannot be chosen; Calendar still lists the statutory date; not tested on the office server.

## 28/12/2026 Allocation page fit and company type filter
- Unit 467 passed; types, lint, build clean. Database tests not rerun (display only, no data change).
- Browser: four Job Planning tabs at 1366 and 1920 wide with no sideways scroll; filter All 154, Sdn Bhd 140, Sole proprietor 7 open jobs.
- Not tested: phone widths, the office PC.
- Changed the same day by instruction: sole proprietor and partnership share one filter button. PLT and Individual stay under All companies only.
- Then associations joined the same button (instruction). No due date changed: Form TF stays 30 April, or 30 June with business income (edited on the job).
- Staff Capacity given the same company type buttons (instruction).
- Tax audit / investigation column added to Staff Capacity (instruction); matched on the job name.
- Tax paid field and column moved to after submission (instruction); display only, recording rule unchanged.
- Home urgent list grouped into four (instruction); display only.
