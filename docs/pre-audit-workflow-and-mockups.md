# Pre-Audit: workflow, mock-ups and rollover connections (PROPOSAL, nothing built)

Sandbox branch, fictional data. Layout, login page and existing functions unchanged.

## 0. Change of build order (your points 5 and 6)

| Order | Step | Why first |
|---|---|---|
| 1 | **Financial-period foundation** (Period Plan, planned team per period, run ledger) | Pre-Audit and Advance Allocation both hang off it |
| 2 | **Pre-Audit** (one record per audit job = per period) | A new period automatically gets a fresh Pre-Audit |
| 3 | **Advance Allocation** screens | Edits the Period Plan from step 1 |
| 4 | Rollover automation, catch-up, edge cases | See `annual-rollover-proposal.md` |

Pre-Audit will carry `auditJobId` only. The period comes from the job (client + year). So no duplicate period data.

## 1. Pre-Audit workflow

```
DRAFT --PIC submits--> SUBMITTED --Manager reviews--> SENT TO PARTNER
  ^                        |                              |
  |                        v                              +--> APPROVED --> job moves to READY (same save)
  +---- RETURNED TO PIC <--+                              |
  +---- RETURNED TO MANAGER (with reason) <---------------+
                                                          +--> DELEGATED to a named Manager --> that Manager approves
```

| Step | Who | Rule |
|---|---|---|
| Fill in | PIC; assistants may edit the draft | Fields saved as a draft at any time |
| Junior-only portfolio | A Manager may help with the technical planning section only | Shown as "Entered by Manager (no Senior on team)" |
| Submit | Only the assigned PIC | Minimum: readiness recommendation, a note for each Outstanding or Incomplete document, a reason for each N/A. Not all documents are required |
| Manager review | Primary or joint Manager. **Mandatory** | Cannot be skipped, even for a Manager-led job |
| Return to PIC | Manager, with a reason | Makes Version 2 (copy of V1). V1 kept |
| Send to Partner | Manager | Version is locked |
| Approve | Signing or client Partner, or the named delegate | Approval and move to READY happen together, or neither. Refused if the page is out of date |
| Return to Manager | Partner, with a reason | New version |
| Delegate | Partner names one Manager for this job | Delegation is **not** approval. Delegate then approves |
| Blockers | Acceptance or independence unresolved; readiness = Blocked; documents the Manager marks as blocking | Approval refused until cleared |

Versions are never overwritten. Each shows who, when, and what changed. Missing figures show "Not recorded", never zero.

## 2. Screen mock-ups

### A. Staff form (the PIC's page, five simple sections, one at a time)
```
Pre-Audit: ABC Sdn Bhd, year ended 31 Dec 2026        Status: DRAFT   Version 1
[1 Client] [2 Documents] [3 Findings] [4 Audit work] [5 Review]     Saved 10:42
----------------------------------------------------------------------------
2  DOCUMENTS                                      Not applicable needs a reason
 Document                    Status            Note / what is outstanding
 Management accounts         [Received  v]
 Trial balance               [Incomplete v]    Missing December
 Bank statements             [Outstanding v]   Client to send by 15 Jan
 Inventory listing           [Not applicable v] No stock
 ...(11 documents)
                                        [Save draft]   [Next section >]
```
Large type, one question per row, plain words, status in words as well as colour.

### B. Section 3: sales (the existing record, no second copy)
```
Annual sales (from the client's shared record)
 Period            Amount          Source             Status
 FY2025            RM 1,200,000    Audited FS         Finalised
 FY2026            [ enter ]       [Management accts v]  Preliminary
 Change vs last year: +8.3%   (periods are 12 and 12 months)
 [Save]  A confirmed or finalised figure cannot be overwritten; ask your Manager.
```
Juniors and Seniors see and enter sales. **No fee is shown to them.**

### C. Manager review
```
Staff submitted Version 1 on 3 Jan by B. Lim
 PIC workload now: 6 jobs   Away: 10-14 Mar          (no fees, no hourly rates)
 Acceptance & independence [Resolved v]  Evidence ref [______]
 Materiality [______]   Risk response [______]
 Technical review [Acceptable v]   Readiness [Ready v]
 Proposed milestones: Completion 15 Mar | Manager review 25 Mar | Partner review 5 Apr
 [Return to PIC with reason]            [Send to Partner]
```

### D. Partner decision
```
Version 2, reviewed by A. Tan. Blockers: none.
 [Approve and move job to Ready]  [Return to Manager (reason)]  [Delegate to: [Manager v]]
 History: V1 submitted 3 Jan > returned 5 Jan ("add bank recs") > V2 submitted 8 Jan > sent 9 Jan
```

## 3. Connections to existing modules

| Module | Connection |
|---|---|
| Job stages | PRE_AUDIT to READY only through the Pre-Audit approval (generic move form hidden at that stage; Master Admin rescue with reason stays) |
| Staff allocation | Team shown from the job; proposed milestones feed the Period Plan |
| Away | PIC's Away dates shown on the Manager page and warn when proposed dates fall in Away |
| Calendar | Proposed milestones dotted "proposed"; solid once approved |
| Home | Waiting lists: PIC (draft or returned), Manager (submitted), Partner (sent), delegate |
| Monitor, Workload | Status pill and version number |
| Sales and fees | Existing records; fees only for those already authorised |
| Notifications, timesheet, timecost, billing | Unchanged; Pre-Audit stores optional estimated hours as a note only, no billing effect |
| Audit log | Every submit, return, send, delegate, approve (no amounts) |

## 4. Your nine points: coverage

| # | Point | Where |
|---|---|---|
| 1 | Monitor: Audit, Tax, Secretarial, backlog, capacity, future allocation | Audit, tax, secretarial status and backlog exist today. **Capacity and future allocation need the Period Plan** (step 1), then added to Monitor |
| 2 | Managers see all staff workload, no fees | Built and browser-tested (below) |
| 3 | Full Pre-Audit workflow | Sections 1 to 3 above |
| 4 | No duplicate sales and fees | Existing records only |
| 5, 6 | Multi-year and rollover foundation first | Section 0 |
| 7 | Keep backlog, deadlines, approvals | Nothing deleted; rollover only adds |
| 8 | Keep Calendar, Away, notifications, Home, timesheet, timecost, billing | Section 3 |
| 9 | Simple for ages 21 to 65 | One section per screen, big text, words not codes, plain buttons, "Saved at hh:mm" banner, no jargon |

## 5. Decisions I need from you
1. Minimum to submit (the three items above). Confirm, or tell me your Partner's rule.
2. Auto-open real jobs, or Manager click (see rollover proposal, Question 1).
3. Should the Manager be able to approve when the Partner is on Away for more than N days, without a delegation? My advice: no, delegation only.
