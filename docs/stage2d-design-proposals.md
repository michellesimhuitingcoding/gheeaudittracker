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
