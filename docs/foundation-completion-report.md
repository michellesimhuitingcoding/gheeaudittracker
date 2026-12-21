# Financial-period foundation: completion report, comparison and proposals

Date: 21/12/2026. Branch `claude/wizardly-turing-lk5kp1`. Sandbox and fictional data only. Nothing merged, deployed or migrated in production.

## 1. What was finished (items 1 to 4)

| # | Requirement | What now happens | Where |
|---|---|---|---|
| 1 | Older unfinished jobs keep their people | When the standing team changes, anyone named on the newest team record of a period that still has unfinished work stays on the company as assisting staff, marked with that period (`ClientAssignedStaff.retainedForPeriodId`). They keep list access, Timesheet, Job Dashboard, workload and notifications. The team form shows and saves the standing team only. | `periods/access.ts`, `clients/{team,bulk,service,managers}.ts`, migration `20270212000000_period_access` |
| 1 | Access ends correctly | Ends when the period has no unfinished work (daily sync), when the account is deactivated (existing leaver controls), or on a deliberate handover (tick "Older unfinished jobs move to the new people too" on bulk reassignment or the client form). A handover writes a `HANDOVER` team record. | same |
| 2 | Form E and other calendar-year returns | Own billing identity `CY-<year>` when the company has no single period ending that year; they join the period only when exactly one period ends in that year. A tax charge cannot be put on a period that has no tax job. Re-sending replaces the unbilled amount (no second charge). Old bills, billing history and timecost are untouched. | `timesheet/{company-budget,billing}.ts`, `periods/dates.ts` |
| 3 | Labels | "FY 2026 (year end 30/06/2026)" shown only when a company has two audits in one year: Timesheet, Jobs board and drawer, Workload, Home alerts, Open Jobs, client page, Month-end list. | `periods/label.ts` and callers |
| 4 | Dashboard Form C | Follows each period's own year end; a Form C job's own due date wins; filed jobs drop out; no date is invented for a changed year end. | `dashboard/service.ts` |

Fix found by the new tests: freezing an older job's team no longer rewrites it on a later change (an older job keeps the team it was opened with).

## 2. Item 5: restriction kept, and a proposed exceptional correction (document only, not built)

**Kept today.** `correctPeriod` refuses to change a period end when a tax job is linked or sales or fees are recorded. Nothing moves sales, fees, tax jobs or issued billing. There is no reassignment function.

**Proposal, if a real mistake ever needs it (Master Admin plus Partner, one record at a time):**

| Step | Rule |
|---|---|
| 1. Request | Master Admin raises it with the company, the wrong and right period end, the reason, and the evidence (SSM or LHDN document). |
| 2. Impact list | The system lists every linked record: audit and tax jobs, sales and fee revisions, time billings, timesheet entries. Nothing is changed yet. |
| 3. Two approvals | A Partner who is not the requester approves. Master Admin alone cannot. |
| 4. Never moved | Issued bills and billed time stay as they are. Sales and fee figures are not edited: a new revision is added on the right period, and the old one is marked "entered against the wrong period" (append-only). |
| 5. Record | One append-only entry: who, when, reason, evidence, before and after, and the affected list. |
| 6. Not allowed | Bulk use, silent use, moving billed or filed items, deleting any record. |

Example: Form C was opened against 31/12/2026 but the SSM record shows 30/06/2026. Only the unbilled job link moves, after both approvals, and the audit log shows why.

## 3. Item 6: browser test, two periods ending in 2026 (Playwright on `ghee_walk`, fictional data)

Company "Twin Year Co": periods 30/06/2026 and 31/12/2026, two audits, one Form E.

| Check | Result |
|---|---|
| Manager sees both periods on the client page | PASS |
| Manager changes the person in charge (Senior 1 to Junior 1) | PASS; Senior 1 kept as retained for the older period |
| Old PIC still lists the company | PASS |
| Timesheet picker: both audits distinct, plus Form E | PASS ("FY 2026 (year end 30/06/2026)", "(year end 31/12/2026)", "Form E 2026") |
| Time recorded by the old PIC on each of the three jobs | PASS (2 h, 3 h, 1 h; database shows each on the right job) |
| Jobs board and Workload labels | PASS |
| Calendar | PASS: January 2027 shows SSM statements for YE 30 Jun 2026; July 2027 for YE 31 Dec 2026 |
| Monitor | PASS: company listed |
| Billing: CY bucket separate, each job billed once | PASS: Form E RM 900 under calendar-year returns; audits RM 5,000 (30/06) and RM 4,000 (31/12); one `TimeBilling` per job |
| Month-end alert label | Found failing (said "2026" for both), fixed, re-checked in code and type checks |

Not browser-tested: Partner-only views of the same company, and the "Still working an older job" line on the client card (the Manager card view shows only the standing team; the line is in the details block).

## 4. Item 7: comparison with the original package

**Method.** The 1,123-row baseline manifest was checked mechanically against the current branch.

| Manifest kind | Rows | Still present |
|---|---|---|
| Page routes | 30 | 30 |
| API methods | 5 | 5 |
| Server actions | 98 | 98 |
| Prisma models / enums / enum values | 38 / 22 / 145 | all |
| Prisma fields | 587 | 587 |
| Migrations | 71 | 71 |
| Test sources, admin scripts, daily tasks, scheduler config | 116 / 2 / 7 / 1 | all |

The 206-row control register: every source file still exists. "Present" means it exists. It does not mean it was run: the manifest's runtime column is still NOT RUN and the register refresh is a later stage.

**Deliberate changes to the original.** `AuditJob` unique (company, year) became unique by `periodId` (year is a label). Standing-team reads now ignore retained rows.

**Added since the original source.** Joint Managers and Manager change reasons; annual sales and fees; Secretarial reads every client and Partner firm-wide Monitor (C1/C4); financial periods (dates, correction history, team records); retained access; calendar-year billing identity; period labels; period-based dashboard Form C.

**Disconnected, deferred or untested**

| Item | Status |
|---|---|
| Notification texts, `notes-section`, audit-page names, secretarial jobs, extension and Pre-Audit delegation text still say "FY 2026" only | Deferred (cosmetic) |
| `PeriodTeam` is a record; permissions come from the retained rows | By design |
| Retained staff count as assisting, so PIC-only powers on the older job sit with the new PIC or Manager | Known limit |
| A change of primary Manager keeps no access for the old Manager except through joint terms | Deliberate handover |
| Tax job cannot be moved to another period | Kept (see item 5) |
| Full handover screen | Not built (not requested) |
| Pre-Audit, advance allocation, rollover, scheduling of announcements, OT check, Away request, 50-user real-server test, control-register refresh | Not started |
| Real Windows server, HTTPS | Not tested; HTTPS deferred |

## 5. Item 8: PostgreSQL shutdowns

- The log shows 15 "not properly shut down; automatic recovery" lines since 18/12 and no "received shutdown request" line. The server was killed, not stopped.
- `uptime` after a gap showed "up 1 min": the sandbox container restarts between turns and kills the Postgres I started by hand. Recovery always completed.
- **Verdict: sandbox-specific.** The app uses a standard connection pool and the scheduler retries every 15 minutes.
- Production: run PostgreSQL 18 as a Windows service set to start automatically, enable backups (the app has them) and put the server on a UPS.
