# Stage 2D: gap review and designs for approval (nothing below is built)

Date 21/12/2026. Sandbox branch, fictional data. Read with the latest Pre-Audit, Audit, Tax and Partner Monitoring handover.

## 1. What the build supports today, and what it does not

| Handover item | Status in the current build |
|---|---|
| One Pre-Audit per audit job and period, versions, mandatory Manager review, named per-version delegation, one approval to Ready | Built and tested |
| Section-level concurrency, stale-approval check when sales, team, counts, documents or period change | Built in Stage 2D, tested |
| Home, Monitor, Calendar, notifications follow the real next actor and exact period | Built in Stage 2D, tested and browser-checked |
| Old whole-job delegation honoured | Not honoured. A job already at Pre-audit gets a Draft; its deadline and extensions are kept. |
| Form C opens once, on the audit's own period, when Final review is finished | Built (earlier), re-tested in the full engagement test |
| Form C, MBRS and MITRS are separate facts; none marks another | Built, tested end to end |
| CP204, CP204A, Form E independent of the audit and Pre-Audit | Built, tested (untouched by the audit lifecycle) |
| All 25 tax form codes, form-specific stages | Existing, unchanged. I ran Form C, CP204, CP204A, Form E in the integration tests; the other 21 were not re-run in this stage. |
| **Optional early Form C drafting during Final review** | **Not built. Design below, needs your approval.** |
| **Monitor: All, Audit, Tax, Secretarial; period, form, Pre-Audit state, urgency filters** | **Not built.** The Monitor has status filters (All, Overdue, Tax due in 30 days, Audit stuck, Printing and billing), PIC and own portfolio. Design below. |
| **Separate Audit Partner and Tax Partner, Managers and staff** | **Not built.** Today one Partner and signing partners are shared. Design below. |
| "All applicable obligations complete" as one derived status | Not built. Design below (Monitor). |

## 2. Early Form C drafting during Audit Final review (needs approval)

**Today.** Form C opens by itself when Final review is finished (audit moves to Printing). Nobody can start earlier.

**Proposal: one extra, optional, manual way to open the same job.**

| Item | Proposal |
|---|---|
| Who | The client's Manager, the person in charge, or assigned Tax staff (the people who can already open a Form C). |
| When | Only while the company's audit for that exact period is at **Final review** (not before). A button "Start Form C draft now" on the audit job page and on the Open Jobs list. |
| What it creates | The same Form C job, through the same service as the automatic opening: same identity (company + exact period + form), same team record, same due date. |
| Duplicates | If a Form C for that company and period already exists, nothing is created and the button shows the existing job. When the audit later reaches Printing, the automatic trigger finds the job and reuses it: no second job, no stage reset, no lost time or draft. Two people pressing at once give one job. |
| Label | The Form C job shows "Drafting on provisional information (audit not finalised)" until the audit reaches Printing. After that the label changes to "Reconcile to final figures: confirm the draft against the finalised accounts" and a Manager-visible tick "Reconciled to final information" is asked before Manager review. This is an operational prompt, not a statutory gate. |
| What it does not do | It does not file anything, skip any Form C stage, make reconciliation a legal requirement, or change due dates. |
| Not applicable | Clients without the Tax service, closures, no Form C for the entity type: refused. |

**Decision for you:** (a) approve the button and its rules; (b) approve the "Reconciled" tick as an operational prompt (or prefer a note only).

## 3. Monitor: service and period filters (needs approval)

**Layout (same Monitor page, one extra filter row, nothing removed).**

```
Service: [All services*] [Audit] [Tax] [Secretarial]      Portfolio: [Firm*] [Own] [Manager: v]
Period:  [All v]  Year end [31/12/2026 v]                 Status: existing five filters
Tax form: [All v]   Pre-Audit: [Any v]   Staff: [PIC v]   Class: [Active/Dormant/IH v]
```

| Rule | Detail |
|---|---|
| Default | All Services, Firm. Every Partner keeps the existing firm-wide read scope. |
| Counting | One row per company. The header shows separate counts: companies, financial periods, audit jobs, tax and other obligations. Joint Managers and team members are never added into firm totals. |
| Filtered view | Audit: open audit jobs with stage, Pre-Audit state, due. Tax: each tax obligation with form, period, stage, due, owner. Secretarial: annual return, report acknowledged, MBRS, closure work. |
| Two periods in one year | Both periods listed under the company, each with its exact year end (already built in this stage for the Audit column). |
| Status on All Services | Separate facts per company: Audit completed, Form C filed, MBRS submitted, MITRS submitted, other open obligations. "All applicable complete" appears only when every applicable item is done; Not applicable and handled-by-others are shown as such, never as outstanding or done. |
| Fees and sales | Only to people who may see them today. Never in Junior or Senior views or exports. |
| Not changed | Existing filters, PIC, own-portfolio toggle, remarks, drawer links. |

**Decision for you:** approve this layout and the per-company counting rule.

## 4. Future separate Audit and Tax responsibilities (design only, build later)

Principle: **today's shared team stays the default and needs no extra entry.**

| Piece | Compatible design |
|---|---|
| Data | A small optional table, `ServiceResponsibility` (company, service Audit or Tax, role Partner, Manager, PIC, effective from and to, set by, reason). No row means "use the company's shared team". |
| Fallback | Reading code asks "who is the Audit Partner of this job" through one function that returns the service row if one is in force, else the shared team. All current permission checks go through such functions already (for example `isManagerOf`, the Pre-Audit people function), so only that function changes. |
| Limits | The three-Manager rule and joint terms stay as they are. A service row for a Manager counts towards the same limit. |
| Authority | A responsible Partner for a service is not automatically the signing Partner. Approval still needs the signing Partner or the named delegate. Firm-wide reading and the Monitor filter grant no edit or approval rights. |
| Records | Each Pre-Audit and tax job already stores its own period team record, so a later handover never rewrites history. |
| Notifications and Home | They already take the actor from the job's own team. They would read the service row through the same function. |
| Test now | A regression case with a stand-in second Partner proves the shared default still works; the separate-Partner tests are written when you approve the build. |

**Decision for you:** approve the data shape in principle (no build now), or ask for changes.

## 5. Other notes

- **Service-specific counting for the existing Monitor "Tax due in 30 days"** is unchanged.
- **Not retrospective:** jobs already Ready or later are unchanged and get no Pre-Audit.

---

# Update 21/12/2026: what was built after your conditions, and what still needs your approval

## A. Built (sandbox branch only)

| Item | Status |
|---|---|
| Early Form C draft | Built. Button on the audit job page, **only while the audit is in Final review**. Same Form C job as the automatic opening (no duplicate, tested with two people pressing at once). |
| Reconciliation | Built. The Form C cannot leave Manager review, Partner review, Finalisation or Client OK until reconciled to the final audit. Changes to the audit period dates, the annual sales revision, or the audit being sent back and finalised again make it **out of date**. Master Admin is not exempt. A Form C opened the usual way is not gated. |
| Monitor service filters | Built: Service (All, Audit, Tax, Secretarial), period, audit stage, Pre-Audit, tax form, secretarial status. |
| Overall engagement status | Built, calculated only (nothing typed): Completed, Outstanding, Not applicable, Not recorded. |
| Counts | Each company once. Separate counts of open audit periods and tax obligations. |
| Stage 2D leftovers | Built: Away warning, fees and sales on the review screen (existing fee permissions), Pre-Audit status on Workload and the dashboard, review-form concurrency stamp. |

**Reconciliation limit (please read).** The system keeps no audit figures, so "reconciled" is a recorded confirmation by the preparer or Manager, tied to the facts above. It cannot detect a change to a figure typed only in the working papers. The Form C page says so.

## B. Gap report: changed year end, Form C, CP204, CP204A and CP204B

| Question | Finding |
|---|---|
| Form C follows each financial period, not the calendar year | **Covered and tested.** Two periods in one year give two Form C jobs, each due 7 months after its own period end (30/06/2026 gives 31/01/2027; 31/12/2026 gives 31/07/2027). |
| Does one audit period always give one tax return? | No assumption is made for Form C: it is keyed by company and period end. But Form C is **opened from the audit's period only**. A tax period that differs from the audit period (for example a basis period that is not the audit period) is not modelled. |
| CP204 after a change of year end | **Gap.** The due date and the 6th, 9th and 11th month revision windows are worked out as a 12-month basis period ending on the job's period end. For a short or long period, the real basis period start differs, so these dates may be wrong. Not covered by any test. |
| CP204A | Same gap (it follows the CP204 windows). |
| CP204B | **Not in the build.** It is not one of the 25 form codes. I cannot confirm from the code what it requires, and I do not want to guess the LHDN rule. |
| What I need from you | (1) the correct CP204 due date and revision months when the basis period is short or long; (2) whether CP204B must be added as a form, and what triggers it. Nothing was changed. |

## C. Enterprise and sole proprietor: what exists

Verified by running it (test `all-forms.db.test.ts`):

| Step | Exists? |
|---|---|
| Documents in, preparing | Yes |
| Manager review | Yes |
| Partner review | Skipped by design for Enterprise and Individual |
| Client OK, submission (filed, with date) | Yes |
| Printing (Audit Admin) and billing (Admin), either order | Yes |
| Despatch (person in charge records it) | Yes |
| A separate "reconciliation" step | **No such stage exists.** Preparation includes it. I did not add one, to avoid duplicating the workflow. Tell me if you want a recorded step. |

## D. Optional separate Audit and Tax teams: screens and permission changes (design only, nothing built)

**Screen 1: Client Details, People (new block, only for a Partner or Master Admin).**

```
Responsibility                 Audit              Tax
Partner                        [Shared team v]    [Shared team v]
Manager (up to 3 with joint)   [Shared team v]    [Shared team v]
Person in charge               [Shared team v]    [Shared team v]
Assisting staff                [Shared team v]    [Shared team v]
From date: [DD/MM/YYYY]   Reason: [__________]   [Save]
History: 12/03/2027 Tax Partner changed A to B (reason, by whom)
```

"Shared team" is today's arrangement and the default. Choosing a person sets a **dated record** for that service only.

| Permission or behaviour | Proposal |
|---|---|
| Who may set it | Partner or Master Admin (same people who change a Manager today). Reason compulsory, audit log. |
| Signing authority | Unchanged. A service Partner does not become a signing Partner automatically. |
| Delegation | Unchanged: a Partner delegates one reviewed version to a named Manager. |
| Manager limit | The three-Manager cap counts people across both services together. |
| Old jobs | Each job keeps its own period team record. A change applies only to jobs opened afterwards, unless you choose "apply to open jobs", which asks for a reason per job. |
| Partner Monitor | Firm-wide, unchanged. The service filter shows the service Partner. |
| Advance Allocation and annual rollover | Read the service responsibility effective on the new period's start date. Previous-period jobs are never touched. |

**Decision for you:** approve the screen and the permission rules, or change them, before I build.

## E. Remaining and not done in this round

- The 206 control rows: **0 were clicked.** See `docs/control-register-runtime-2026-12-21.csv`. 180 rows have their route rendered (no error) and 26 are not run.
- Fees and sales on the Pre-Audit review screen use the existing fee permission (`loadCommercial`). I did **not** browser-check them as a Junior or Senior this round, and I have no unit test that a Junior never receives fees on that screen. Please treat that as untested.
- Not built: Advance Allocation, automatic annual rollover, the future separate service teams (section D), CP204 changes (section B).

---

# Update 21/12/2026 (round 3)

## F. CP204, CP204A, CP204B and Form C: what was and was not done

**I could not read the LHDN rulings.** `www.hasil.gov.my` was allowed for this session, but it returned a server error (HTTP 500) to my requests. I found no copy of **PR 8/2014** at all. For PR 6/2021 I only saw summaries by EY, PwC and CTIM. The summaries disagree on the CP204B deadline (one month before the new period, or 30 days). So I did **not** write any new statutory rule from them.

| Item | Done |
|---|---|
| YA | Shown on Form C, CP204, CP204A and CP204B jobs as the calendar year in which the basis period ends. |
| Normal 12-month period | **Unchanged**, proved by a test that the dates equal the old ones. |
| Short or long period | CP204 is due 30 days before the **real start** of the period. Revision months (6th, 9th, 11th) are counted from that start. A month the period does not reach is left out. The job is flagged for confirmation by the client's Manager, a Partner or the Master Admin, with a compulsory note of what they relied on. The confirmation changes no date. |
| Period with no recorded start | Treated as 12 months, with a note. It is not flagged. |
| CP204B | Added as a form code (the 26th), under "Tax in advance". It has **no due date** until an authorised person sets one, and no reminders. The job page says to check whether it is needed. |
| Not done | Revised instalment amounts after a change of period, and whether the 6th, 9th and 11th months are still the right revision months. Both depend on the ruling text. Calendar and dashboard projections still use the normal rule. |

**Pre-existing difference I noticed but did not change:** for a year end that is not a month end, the old CP204 date is slightly different from "30 days before the day the period starts".

## G. Enterprise and sole proprietor reconciliation

Form B for Enterprise and Individual clients: when the preparer hands the job over for Manager review, they tick that the figures were reconciled to the books. It is recorded (who, when) and audit-logged. There is no new stage. Jobs already past that point are not affected. A job currently at "Preparing" now needs the tick to move on.

## H. Separate Audit and Tax teams

Mock-up for approval: `docs/mockups/separate-audit-tax-teams.png` (HTML source beside it). Nothing is built.
