# WORKFLOW.md — Ghee Space Specification

## 1. Firm Structure
- Malaysian accounting firm, Kuching, Sarawak
- Services: Audit, Tax, Bookkeeping, Secretarial tracking
- 15 login roles + 2 external (no login)
- No limit on clients or staff (must stay fast as the firm grows)
- SME clients only (no listed companies)

**Login roles:**
Junior 1, Junior 2, Senior 1, Senior 2, Assistant Manager, Manager, Senior Manager, Partner, Admin, Audit Administrative, Audit Admin Assistant, Secretarial, Secretarial Assistant, Master Admin, Account Assistant

**External (no login):**
Bookkeeper (homestaff/outsourced), Outsider referrer

## 2. Entity Types & Workflows

**Sdn Bhd** (full audit):
Documents received → Pre-audit → Ready → In Progress → Manager Review → Partner Review → Clear Review → Final Review and finalisation → Printing and billing → Completed (Secretarial then submits the MBRS, with the XBRL) → XBRL → MBRS → Form C → MITRS → Archive

**PLT** (no audit):
Documents received → Accounts prep → SSM annual declaration → Form C → MITRS → Archive

**Enterprise** (no audit, no MBRS):
Documents received → Report prep → Tax schedule → Form B → Print → Done

**Partnership** (no audit, no MBRS):
Documents received → Report prep → Tax schedule → Form P → Print → Done

**Individual (Personal Tax):**
Docs → Compute → Relief receipts → Form BE/B → e-Filing submit → Done

**All companies** also have:
Form E job (employer return): Receive payroll → Prepare Form E → Manager review → Submit LHDN → Bill → Done

## 3. Audit Track (Sdn Bhd only) — 10 stages
1. Documents received (Audit Admin updates)
2. Pre-audit (staff do the work; the Partner or a signing partner signs it off, and may hand a job to the client's Manager; the Partner confirms the deadline)
3. Ready
4. In Progress
5. Manager Review (review note required)
6. Partner Review (review note required; can raise queries)
7. Clear Review
8. Final review and finalisation (one stage; the client's Manager completes it, and the team is then notified to send the report for printing)
9. Printing and billing (two separate steps, in either order: Audit Admin marks printing done, with the date; Admin marks the bill raised, with the date; the invoice itself is made outside this system)
10. Completed (the last stage; the audit is complete once both printing and billing are done. Despatch is not a step: the person in charge may note the date the report went out)
→ XBRL generated (flag) → passed to secretarial

## 4. Roles & Permissions

Grades share permissions. Below, **Junior** means Junior 1, Junior 2 and Account Assistant (a grade added 2026-12-18 that works exactly like Junior 1), **Senior** means Senior 1 and 2, and
**Manager** means Assistant Manager, Manager and Senior Manager. **Audit Administrative** is operational
staff with the same permissions as Junior and Senior.

**Master Listing** is the firm’s full list of accounts (the Clients page). Everyone sees every client in full,
read-only: TIN, payment status, contact details, the audit jobs and job pages, work progress (audit stage and days) and
internal notes, so staff can help with collection. Only a client’s own team (and the roles that edit it) can add notes,
check in or move a job’s stage. Hourly rates and costs stay private. Staff start on their own clients and Managers on
theirs; Partners, Admin and Secretarial start on all.

**The clients list** is one table, A to Z by name, with an A to Z jump bar. Service tabs (All, Audit, Tax, Bookkeeping,
Secretarial) filter by service, so a client with two services shows under both. A second row sets the status: Active (the
default), Dormant, Inactive or All statuses. Strike Off and Winding Up (the clients that have a closure case) are on that row too. Other filters are
Entity, Manager, Partner and Payment, plus search by name, reg. no. or TIN. Each row shows the audit
stage with "Updated Xd ago by Name". There is no group assignment on this list.
**The jobs board** runs top to bottom: one section per audit stage (plus Not started), each with a navy header that opens and
closes it (empty stages start closed), and a strip of stage counts above. Each row shows the client and FY, the PIC / Manager, a days-in-stage badge and "Updated Xd ago by Name". Days in stage
count from the last stage move: up to 7 days is calm, 8 to 14 gold, over 14 alert. Each role starts on its own queue:
Juniors, Seniors and Audit Administrative staff see only their own jobs; Managers see My Portfolio (the clients they manage or sourced), with Managed by me and Sourced by me beside it; Partners and everyone else see the full firm. Tax jobs follow the same rule. Jobs with nobody assigned are listed on the Job Allocation Listing. "Jobs waiting on me" lives on Home and "stuck" jobs on
the Portfolio monitor, so the board has no queues for them. The firm-wide picture is on the Master Listing. Everyone can also filter by Manager and FY year. "Select" lets people who may edit a client tick cards and
set the PIC (and, for Admin and Partners, the Manager) in bulk. People are assigned to a client, so ticking two jobs of
one client assigns that client once.
**The progress drawer** ("Client Progress & Details") is a 560px panel that slides in from the right, without animation, when
a client is clicked on the Master Listing, the Jobs page (audit board), Job Allocation Listing or the Dashboard. The page stays
behind it, and closing it returns to the same list and filters. It has three tabs. Progress & Updates shows the ten audit
stages, the days in stage and who updated last, with a link to open the job. The drawer is a read-only quick look: a stage is moved,
and a quick update written, on the job page only (section 7). Client Details & Team shows the
client, its team and contact details. Hours & Handover Log shows the job's hours (per person only for people whose
timesheet the viewer may read) and every stage change with its notes. Everyone can open the drawer and read it.

**Who moves a stage.** Only the people who do the job: the client’s own Juniors and Seniors at stages 1 to 4 and 7, the
client’s own Manager at stages 5 and 8, the client’s Partner or a signing partner at stage 6, and Audit Admin or a Junior
or Senior to start a job (Documents received). There is no Admin or Master Admin override, and no other Manager or Partner
can move another team’s job. This replaces the Admin and Master Admin locks in the original Phase 2 spec (section 6).

**Who reads whose timesheet** (hours and what they did, never rates or costs; entries are editable only by their owner):
Juniors, Admin and Audit Admin Assistant see their own only. Seniors see Juniors and Seniors. Assistant Managers, Managers
and Senior Managers see Juniors, Seniors and Audit Administrative staff. Partners, Audit Administrative staff and the
Master Admin see everyone.
**The Job Allocation Listing page** (by staff) lists every Manager and Junior/Senior grade (Partners sign off firm-wide and have no row). Seniors and Juniors show their open audit
and tax jobs in a table with the client, job, stage, days in stage, the client's Manager and who allocated them (recorded from
2026-12-17; older assignments show a dash). Managers show only a line of counts (open jobs, and how many
are stuck over 14 days), because their jobs are the same ones the team already shows. It fits on one page with no sideways scrolling. Jobs with nobody assigned are listed first so
they are not missed. Everyone who handles jobs (not Secretarial) can open it; it shows progress only. A client name opens the progress drawer.

**Editing a client:** Admin, Master Admin, Audit Administrative and Audit Admin Assistant (intake) and Partners can edit
any client. A Manager can edit and assign staff only on clients they manage or sourced. Only Admin, Master Admin, Audit
Administrative and Partners can move a client to another Manager or Partner. A client can be added with no Manager.

Staff can be marked away with a from date, a to date and a reason. Admin, Master Admin, Partners and
Managers see the staff directory and can set or clear away dates; only Admin and Master Admin open a
staff record.

| Role | Sees | Can Do | Cannot Do |
|------|------|--------|-----------|
| Junior | Own files, master list | Stages 1-4,7; log time; check-in | Assign, bill, commission |
| Senior | Own jobs only | Allocate to Juniors; stages 1-4,7 | Other seniors' jobs |
| Manager | Own clients, team | Assign staff; stages 5,8,9; bill; tick Billed; review Manager-owned bookkeeping | Others' clients |
| Partner | All + "My Clients" toggle | Sign-off stage 6; raise queries; bill; own commission | Others' commission |
| Admin | Invoices, payments | Set owner; invoice; payment; reminders; document received; edit hourly rates, salaries, OT pay | Assign; move audit stages; edit timecost |
| Audit Admin Assistant | Master list, allocations | Document received; print; sign coordination; intake | Bill; payments; assign; timesheet |
| Audit Administrative | Same + timesheet; heads the Audit Admin Assistants | + review Partner-owned bookkeeping; edit hourly rates | Bill; payments; edit fees |
| Secretarial | All clients' details, read only; jobs from Final review onwards | Only two things on an audit job: record the report and XBRL acknowledged and the MBRS submitted, each with a date (plus Strike Off & Winding Up cases) | Audit stages; tax; billing; timesheet |
| Secretarial Assistant | Same as Secretarial | The same two dates as Secretarial, recorded directly with no approval step (decided 2026-12-16) | Audit stages; tax; billing |
| Master Admin | Everything | Assign roles; settings; backup | Business work |
| Bookkeeper (ext) | — | — | — |
| Outsider referrer (ext) | — | — | — |

**Stage permissions (audit only):**
- Junior, Senior: stages 1-4, 7
- Manager: stages 5, 8, 9
- Partner: stage 6
- Others: blocked (greyed out with reason)

**Salary visibility:**
- Junior/Senior: own only
- Manager: own + all Juniors/Seniors firm-wide
- Partner/Admin/Master Admin: all
- Audit Administrative, Audit Admin Assistant, Secretarial: none

**Hourly rate visibility:**
- Editable: Audit Administrative and Master Admin (changed 2026-12-17)
- Manager/Partner: view only, and not one another's (each sees their own)
- Everyone else: none
- Timecost on jobs: Managers and Partners only

**Settings edit:**
- Master Admin: all
- Admin: salaries, OT pay fields
- Audit Administrative: hourly rates
- Others: view only

## 5. Client Fields
- name, entityType, regNo, TIN, FYE, incorporationDate
- ownerId (sourced by — Manager/Partner, locked at intake)
- managerId, partnerId, seniorId, assignedStaff[]
- services[], dormant, status
- contactName/Phone/Email, address
- prepareFormEA: true/false
- paymentStatus (paid/partial/unpaid/not invoiced) — Phase 1; set by Admin/Master Admin
- auditBy: an audit firm from the Auditors list — "G.H. Ee & Rakan-Rakan" (internal) or an external firm such as "Wong Joo Hua"; Master Admin adds, renames and hides firms (never deletes) — Phase 1
- signingPartners[]: one or more Partners (staff with login) who sign the audit report — Phase 1
- externalAuditors[]: zero or more outside audit firms {firmName, contact, auditDeadline, status} — recorded only, no login — Phase 1

## 6. Document Received
- Updated by: Audit Admin Assistant, Lead Audit Admin, Admin
- Fields: document name, date received, received by
- Multiple entries per client
- Flag: accountReceived (soft gate for Pre-audit)

**Built.** Each audit job page has a "Documents received" card, with a button to it at the top of the job, the client page and the drawer. The Admin roles (Admin, Audit Admin Assistant, Audit Administrative, Master Admin), the client's Manager, the person in charge and assigned Juniors and Seniors add one line per document (name, date received, and whether it is the accounts); the person adding it is recorded as the receiver. A wrong line is removed from the list but kept in the database and the audit log. Everyone who can open the job can read the list. Until the accounts are recorded, a job at Documents received or Pre-audit says "The accounts have not been received yet." It is a warning only and blocks nothing.

## 7. Stage Change Gate
Moving a stage is quick. The progress note, hours and next action are all optional: when they are left empty the history
records "Moved to [stage]" and "Continue at [stage]" with no hours, and time is logged through the Quick update or the
timesheet instead. Anything typed is kept. Only the review stages (5, 6) block: they still need a review note (mandatory).

## 8. Activity on jobs
- There is no daily check-in button. Logging time on a job or moving its stage records it as worked on.
- Badge on job lists: green today / yellow 3-6 / red 7+
- Auto-alert when nothing is recorded: 7 days → Manager, 21 days → Partner. Configurable in Settings

## 9. Audit Trail
Every action logged: who, when, what, from, to
Visible on every job: "Last updated by [user] at [time]"
Retention: 7 years (MIA minimum is 6)

## 10. Timesheet & Timecost

**Timesheet:**
- Staff log daily (Junior, Senior, Audit Administrative, Manager); entries are typed in by hand, there is no stopwatch or timer
- Partners and Audit Administrative also log time, in every category; Admin (who issues the bills), Master Admin and the Secretarial roles do not (decided 2026-12-18) (no Timesheet link in the menu, and Master Admin only reads)
- **Work and Overtime are limited to the person's own portfolio**: only jobs of clients where they are named as Partner, Signing Partner, Manager, Senior or assisting staff. This is enforced on the server when an entry is added or changed, not only in the list. Assistant Manager, Manager, Senior Manager, Partner, Admin and Audit Administrative can tick "Include all firm jobs" to cover another file; nobody else can
- Admin & Internal Ops needs no job and is not billable; it requires a Work Description. Starter buttons (Calling / Follow-up, Typing Letter / Correspondence, Scanning & Binding, Filing & Dispatch, AI & Internal Ops, Other Admin) start the description with their name, and the person types the rest
- "Frequent:" buttons show the person's own six most repeated notes for the chosen category (same note ignoring case and spacing, most used first, ties to the most recent); they come only from that person's own entries
- Categories: Work, Overtime, Admin & Internal Ops (no job), Training/CPD (no job, information only); an "AI-assisted" tick can be set on any entry
- The Timesheet page has a List view (one day, with Previous/Next day) and a Weekly Grid (Monday to Saturday, Sunday only if something was logged, one row per job or category, with totals); a day heading opens that day in the List
- Logging: the person's last four different jobs sit under the job box as one-click buttons, hours can be picked from quick buttons 0.5h to 7.5h (any value in quarter hours can still be typed), and note presets add a phrase to the note
- The "Viewing" box lists only the people the viewer may read (see "Who reads whose timesheet", section 6); the Master Admin and others who only read see no log form
- Entries editable until timesheet locked
- Lock status: Open → Reviewed → Billed (billing lock)

**Timecost:**
- hours × hourly rate (manual estimate set by Audit Administrative or the Master Admin)
- Budget hours + budget cost per job
- Variance visible
- Frozen when timesheet locked

## 11. Billing & Payments

**Triggers:** Printed, Tax submitted, Ready to Archive
- Manager/Senior/Partner ticks "Ready to Invoice"
- Conditions: timesheet locked + final fee keyed + discount approved
- Admin issues invoice (accounting software is source of truth)
- Credit term: 30 days default, per-client override
- Admin records payment, issues receipt, updates system

**Aging buckets:** 0-30 / 31-90 / 91-180 / 181-365 / 365+ days
**365+ rule:** alert Partner + Manager, repeat monthly until resolved or written off

## 12. Notifications (in-app bell + email)
- Manager comment
- Partner query raised
- Deadline 7 days / 1 day / overdue
- Stage change on your job
- New job assigned to you
- 7 days no update → Manager
- 21 days no update → Partner
- Weekly Monday report → Partner (configurable)
**Partner queries (built).** During Partner review the client's Partner or a signing partner can raise queries on the audit job. The person in charge (or the assigned Juniors and Seniors) and the Manager are told. The client's team answers; the Partner who raised it is told. The Partner or a signing partner closes it, at any stage. Queries show on the job page with who and when. An open query is shown as a warning and does not block any stage move.

**XBRL, MITRS and Archive (built).** XBRL generated is compulsory: the person in charge, assigned Juniors and Seniors or the client's Manager record the date on the audit job from Printing and billing onwards. Secretarial is told once the report is printed and the XBRL is generated, and cannot record the acknowledgement or the MBRS before the XBRL. If printing is done first, the team is told the XBRL is waiting. MITRS is the last step of a Form C job: once it is filed, the person in charge or assigned staff record the MITRS date of submission (required), and that moves the job to Done. A Form C cannot be moved to Done any other way. Admin and Audit Admin archive a completed audit after the XBRL and MBRS, and for a Sdn Bhd with the Tax service also the Form C filing and MITRS. An archived audit leaves the Jobs board and stays on the client page.

**Notification links and Back (built).** Every notification, on Home, the Notifications page and the pop-ups, is a link to the page and the card where the work is done (for example XBRL, Partner queries, the pre-audit deadline, the tax due date, assigning staff or the remark). Every page except Home has a Back button. In the side menu Log out is at the very bottom and the menu is minimised with the arrow on its edge. The Master Listing status filter reads All statuses, Active, Dormant, Inactive, and opens on Active.

**Audit job page (built).** The top of the page holds Move stage (or Printing and billing) and Internal notes. A note on an audit job, and every stage move, shows on Home under "Notes and stage moves" for the client's Manager and the staff on the job. Below come Who handles it (the client's Manager changes the staff here), Documents received, the Pre-audit deadline (set by the client's Manager, Partner or a signing partner; extensions and sign-off stay with the Partner), Timesheet on this job and Open Tax Job (Form C). Timesheet on this job lists the entries the viewer may read. The client's Manager or Partner can lock time dated up to today while settling the bill, and unlock it again if staff need to change an entry; later days stay open. Under Bill they compare budget with actual, type the final amount and send it to Admin (the amount is theirs to decide, not taken from the hours). Sending again before it is billed replaces it. Only they and Admin see the amount. Admin marks it billed. Closing the timesheet for the whole job (Reviewed, then Billed) stays for when no more time will be logged.

**Form C flow and the tax job page (built).** A Form C job opens by itself when the audit's Final review and finalisation is done (it cannot be opened before that while the year has an audit job). Its steps are Drafting, Manager review, Partner review, Finalisation (the client's Manager), Client signature, Submission and MITRS; recording the MITRS submission date, entered at the top of the page, finishes it. Documents received is a card, not a step. Other tax forms keep their own steps. Every tax job page follows the audit job page: the move, notes, Who handles it, Documents received, due date, Timesheet on this job (with lock, unlock and the bill figure), then the form's own cards, budget and history. Notes and stage moves show on Home for the Manager and staff. The daily check-in card is gone from tax jobs.

**Submission dates and time (built).** Submitting any tax form asks for the date (today by default) and records it on the job; hours typed there, on the MITRS box, or on any audit or tax stage move go straight onto the person's timesheet (locked days are refused; roles without a timesheet record the date only). MITRS is its own submission after a Form C or a PLT's Form PT, recorded only once that form has been submitted; it finishes the job. MITRS is due 30 days after the e-filing grace cut-off (one calendar month after the statutory due date, to the month end). If staff changed the due date with "Change reminder date" (an approved extension), MITRS is 30 days after that date. It shows on the MITRS box and the Calendar, and is reminded like other deadlines. The dates show on the job and in the Submitted and MITRS columns of Tax Jobs. The client's Manager and Audit Admin can correct a date or type in one recorded by hand before; that records the date only.

**Tax screens without due dates, and CP204 submissions (built).** The tax job page and the Tax Jobs list no longer show due dates; they are still worked out for the Calendar and reminders, and "Change reminder date" on the job covers LHDN extensions. A CP204 job lists the original estimate and the 6th, 9th and 11th month: "No change" in one click, or "Revised" with the date submitted and any hours (which go to the timesheet). A revision is kept as a submitted CP204A job. No amounts are recorded.

**Tax paid date (built).** A tax job that can leave tax to pay has "Tax paid on" at the top and a Tax paid column on Tax Jobs. Admin roles, the client's Manager, the person in charge and assigned staff record it; no amount is kept, and nothing waits for it. Employer and notification forms and CP204 have no such field.

**Company tax record (built).** The company page lists its tax jobs as a table: year, form, stage, date submitted and date the tax was paid, newest first. A submitted Form C or Form PT has a separate MITRS line under it, with its date or "Not yet submitted".

**Access and timesheet fixes (built).** Only the Master Admin changes a tax due date: on one job, or in Settings under "Tax due date extensions" for a government announcement, which moves every open job of that form normally due on that day (including ones opened later) and the MITRS date with it. Audit Admin Manager is merged into Audit Administrative (existing staff are moved over), Audit Admin Assistant is now called Audit Administrative Assistant, and Audit Administrative moves an audit past Documents received only when assigned to the client. Work and Overtime entries need a note. Stock count, cash count and PPE sighting are offered and accepted only for audit jobs ticked as needing them.

**PIC filter (built).** The Master Listing has a "PIC / assisting" filter listing Seniors, Juniors and Audit Administrative. It shows the clients that person is in charge of or assists on.

**Timesheet reminder (built).** Home shows a reminder with a Log time button while any of the last five working days, today included, has nothing on the person's timesheet. Weekends, public holidays, days away and days before the account existed are not counted. Partners (overtime only), Master Admin and Secretarial are not reminded.

**Listing, lock and person in charge (built).** The Master Listing opens on all clients and all statuses. The company page has no Documents received button; it is inside each audit and tax job. A job has one timesheet lock: the Manager or Partner locks the time up to today and can unlock it; there is no separate close for the whole job, so timecost uses current hourly rates. The person in charge may be a Junior or Senior (grades 1 and 2) and is not also listed as assisting.

**Change of auditor (built).** The status once called Inactive is Change of auditor. The Master Listing status row also filters by Strike off and Winding up, and by Backlog (companies with an older year still being audited), which combines with the Payment filter. When a change of auditor is done, Audit Administrative or the Audit Admin Assistant removes the company from the Master Listing: it also leaves the job lists and alerts, but nothing is deleted, and both can see it under Removed and put it back.

**Sourced by and filters (built).** Any active staff member can be recorded as having sourced a client; being the source gives a Junior or Senior no extra rights. The Master Listing shows Search and a Status list; Service, Entity, Manager (including No Manager yet), Partner, PIC / assisting, Payment and Sourced by sit under More filters. There is no My Clients button: a person's own portfolio is the PIC / assisting or Manager filter. Only Audit Administrative, its assistant and Master Admin add clients.

**Company page (built).** The company's name and basics head the page. The Jobs tab starts with Open jobs, where the client's Manager ticks the year's jobs (audit and any number of tax forms) and the counts the company needs, chooses who handles the company and opens them in one go (the counts are ticked per audit job, see "Counts move to the job"); it is the only place jobs are opened by hand. The audit and tax job lists are folded under Job history in Client details. An E number, entered under Client details, means we file Form E unless the client is marked as filing it. Any member of staff may set who files Form E, and submitting a Form E we file asks the Manager to include it in the bill. A Form E job is due 30 April and runs: Payroll from client, Preparing, review, Client signs draft, Submitted. Form C still opens by itself after the audit. The Remark is at the foot of the tab. The page has two tabs: Jobs and Client details (with SSM deadlines and external auditors). Deadlines and Notes tabs are gone; notes are written on the job pages. Name, entity type, registration no., TIN, year end, incorporation date and contacts are changed only by Audit Administrative, its assistant and Master Admin. On the Master Listing each letter (and \#) filters the list to names starting with it.

**Budget and one bill (built).** Budget & billing is in the sidebar under Monitor, for Managers, Partners and Admin, and shows one chosen company at a time (Admin sees only the bill). For each year it shows the audit job and the tax services with budget, actual from timesheets, over or under, billed and profit or loss, and the entries behind the actual figure. The budget is set there, job by job. The Manager sends Admin one bill made of an audit amount and a tax services amount; only Admin marks it billed, once. Job pages keep the timesheet and its lock only.

**Open jobs page (built).** In the sidebar under Work, for Managers. It lists their companies' jobs not yet opened, grouped by year end: the audit and yearly returns from six months before the year end (the Master Admin changes this in Settings), CP204 from 60 days before it is due. Plan ahead, then Open now once the year has ended, then Overdue (audit: SSM lodgement date; returns: their due date). The menu shows how many are Open now or Overdue. Opening is no longer on the company page.

**Client side panel (built).** Its top has Open jobs (for the client's Manager) or Edit client (for other editors). It has no Documents received button and no link at the foot of the Client tab.

**Invoice number, no charge and the 30-day flag (built, Batch 3).** When Admin marks a bill raised, an invoice number is required (up to 40 letters, numbers, spaces, - / . or #) and is saved on every part of that bill. The Manager may tick No charge on the audit or tax part; a reason of 3 to 200 characters is then required, the amount is stored as RM 0 and the reason is shown on the bill. A bill that is all no charge needs no invoice number; Admin just records it. A bill still waiting for Admin shows how many days it has waited, and turns red at 30 days, both on the company's Budget & billing page and in the waiting list. The audit log records the invoice number and the no-charge reason.

**Data check page (built, Batch 3).** Data check, under Admin in the menu, is for Master Admin, Admin and Audit Administrative. It only lists gaps; each fix is made on the usual page. It shows: active staff who keep a timesheet but have no hourly rate; open audit jobs where the company has no person in charge; bills marked billed with no invoice number (older bills, latest 200); active companies with no TIN; and company names that match once case, punctuation and the suffix (Sdn Bhd, Berhad, PLT and so on) are ignored. Companies are never merged automatically.

**Month-end view and payment history (built, Batch 3).** On Budget & billing, before a company is chosen, a Manager or Partner sees each open audit job on their companies as hours used out of budget hours, worst first: Over budget, Near budget (90% or more), or Set a budget when none is set, plus any hours logged by staff who have no hourly rate. Admin does not see this list. On the company page, Payment status history lists each change with the date, the old and new status and who made it. It is read from the audit log, so it cannot be edited and no new table is kept.

**Bookkeeping (built, decided 2026-12-18).** Bookkeeping is normally outsourced to home staff and keeps no timesheet and no time cost. The company page has a Bookkeeping box that names who handles it (a home staff member or a team member) with a phone number; everyone who can open the company sees it. The Manager of that company (any Manager grade), Audit Administrative, Audit Admin Assistant and Admin can change it, and every change is in the audit log. Bookkeeping bills are agreed by quotation and issued outside Ghee Space, under B.C. Sim & Rakan Rakan Sdn Bhd. The same people record each bill's category (Bookkeeping or Others; Others needs a note saying what it is for), invoice date, amount, invoice number and an optional note, and may change or remove it. The amounts are seen only by those people, the company's Partner and the Master Admin (read only); the audit log hides the amount from everyone else. A bookkeeping bill never joins an audit or tax bill. A Junior or Senior who does some bookkeeping logs the time under Admin & Internal Ops with a description. The Accounting timesheet category built earlier the same day was removed (its value stays unused in the database).

**Notifications, Batch 4 (built, 2026-12-18).** (1) Pop-up with sound: the Windows pop-up and chime for new notifications already existed (Settings can switch them off). The Notifications page now has a Test pop-up and sound button that plays the chime, asks Chrome for permission and sends a test pop-up, and says in plain words what is stopping it: an http address (Chrome shows pop-ups only on localhost or https), pop-ups blocked for the site, or the volume. The pop-up carries the Ghee Space logo and asks Windows to play its own sound. (2) The despatch reminder was first made 15 days, then replaced the same day by a quiet "Despatch not done" remark with no notices (see Despatch for every job). (3) The faded grey text is darker everywhere: text that was 50 to 75 percent navy is now 80 percent, which passes the readable-contrast standard on white and on the pale blue-grey. (4) The 4.30pm timesheet pop-up (added later the same day): from 4.30pm Malaysia time, on a working day, anyone who keeps a daily timesheet and has logged nothing for today gets one pop-up (the card on the page, the Windows pop-up when the app is behind another window, and the chime), once a day for each person in each browser. It uses the same rules as the Home reminder, so weekends, public holidays and days away are skipped, and Partners, Admin, Master Admin, Audit Admin Assistant and Secretarial are not asked. It follows the same Settings switch as the other pop-ups and needs a Ghee Space tab open. Still waiting: the HTTPS decision for the office server.

**Despatch for every job (built, decided 2026-12-18).** Despatch means sending everything back to the client once a job is finished (the documents, the signed copies and the report); it is not the form going to LHDN, so it applies to every audit and tax job whatever the form, with no list of exceptions. The team records how it went: "Despatched by the company" or "Collected by the client", each with its date, or "Nothing to despatch" with a note when nothing is handed over (earlier records count as despatched by the company). For a tax job at the Despatch stage the record also completes the job; a tax job that ends at Done takes the despatch afterwards, on its own Despatch box. Nobody is chased: there is no reminder, no pop-up and no repeat (decided the same day, as notices would be too annoying). Instead a finished job whose despatch is not done carries a gold "Despatch not done" remark until it is recorded: on the audit job page (with the days since it finished), the tax job page and the tax jobs list, the Jobs board card, and the company's progress drawer. Home also has one quiet line, "N jobs waiting to be despatched", that opens a short list for the company's Manager and person in charge only (not assisting staff or other Managers); it sends no notice. Only jobs finished on or after 18 December 2026 carry it, so old jobs are not all flagged at once. This replaces the 2026-12-16 rule that audits carry no despatch warning, and the tax-only one-month notice.

**Closing a company with a bill outstanding (built).** Setting a company to Change of auditor, or opening a strike off or winding up case, checks for an outstanding bill: payment status not Paid, or a bill sent to Admin and not yet marked billed. If there is one, the person must tick a confirmation box before it goes ahead, and the company's Manager gets an Outstanding bill notice (FYI) linking to Budget & billing.

**Settings (built).** The Master Admin's Settings page sets the days for the first and urgent deadline reminders, whether and how often overdue ones repeat, whether the Partner is copied, the no-update, quiet tax job and despatch warnings (0 switches one off), popups and chime, no reminders on weekends and public holidays, and the daily backup. The starting values are the ones described in this file; the check-in badge colours do not change. Notices that someone must act on (your turn, reviews, Partner queries, XBRL waiting) cannot be switched off. Changes are written to the audit log and apply from the next daily check.

**Backup (built).** On the office computer the app writes a copy of the whole database once a day, keeps the newest 30, and shows them on the Master Admin's Backup page with a "Back up now" button. The page warns when the newest is more than 2 days old. The folder is `backups` in the app unless `BACKUP_DIR` is set. Restoring is done by hand into a new database (OFFICE-SETUP.md); the app never overwrites data.

**Deadline reminders (built).** Once a day the app checks every tax job not yet filed that has a due date, and every audit with a pre-audit deadline where fieldwork has not started. It reminds at 7 days, at 1 day (or on the day) and when overdue, as an Action Required item with a popup. The person in charge is told (or the assigned Juniors and Seniors when there is none); the client's Manager is also told at 1 day and overdue, or when nobody is on the client. Each reminder is sent once for a date, a more urgent one replaces the earlier one, and changing the date starts again. It closes when the return is filed, fieldwork starts, or the date changes.

**Popups, bell and morning briefing (built).** The bell badge and the popups follow the server live: the browser asks every
8 seconds. A new notification shows once as a popup at the bottom right (white card, gold bar, navy heading, cobalt Open
button, close ×), with a two-tone chime, and the tab title flashes while it waits. The chime plays only after the page has
been clicked or typed in, because browsers block sound before that. The bell count and the Notifications page keep the
item until it is read (FYI) or the work is done (Action Required). These are the kinds:
- Documents received: tells the client's Manager that documents are in and nobody is assigned yet. It closes when staff are assigned or the job moves on.
- New assignment (FYI): tells staff they were assigned to a client.
- Manager review and Partner review (Action Required): the client's Manager at stage 5, and the Partner or a signing partner at stage 6. They close when the job moves on.
- Away conflict (FYI): tells the client's Manager that someone away (now or soon) is assigned to their client, either when assigning them or when they are marked away.
- Your turn, stage changes and the 7 and 21 day no-update alerts work as before.
The popup's Open button opens the client in the progress drawer. A Morning Briefing banner on Home, shown once a day until
dismissed, gives the counts of items needing action, updates to read, and open and stuck jobs on the person's own clients.

## 13. MIA Compliance
- ISA 230: track who did what, when
- Exception tracking (stage skip with reason + approver)
- Review notes mandatory at stages 5, 6
- Retention 7 years (exceeds MIA 6-year minimum)

## 14. CPD
- AAM records training sessions
- Auto-credit attendees
- MIA members: 40h target (auto)
- Non-MIA: Master Admin sets per staff
- Timesheet "Training/CPD" category = information only

## 15. Collections
- Outstanding = invoice − payments received
- Due date = invoice date + credit term (30 days default)
- Aging buckets
- Chase log (date, method, notes)
- 365+ rule: monthly alert + Partner explanation
- Manager Dashboard (with the former My Progress jobs table) + Partner Firm Overview sections
- Partners open the same Dashboard and Job Allocation Listing pages across the whole firm, including other Partners’ and Managers’ clients (their jobs waiting on them show on Home). Juniors, Seniors and Audit Administrative staff do not see them.

## 16. Commission Model (Phase 2)
- Audit 16%, Tax 20%, Secretarial 3%, Bookkeeping 10/20%
- Bookkeeping: staff 70% / outsourced 60% of invoice
- Pool split negotiated per client
- Per-client default, per-job override
- 5-year decay for resigned staff
- Walk-in rotation (immediate stop on resignation)
- Partner: only on personally-sourced clients
- Visibility: own line only

## 17. Tax Forms
- Form C (Sdn Bhd, PLT) — FYE + 7 months
- Form P (Partnership) — 30 Jun / 15 Jul
- Form B (Enterprise, Individual) — 30 Jun / 15 Jul
- Form BE (Individual) — 30 Apr / 15 May
- Form E (Employer) — end of April (firm's rule, 2026-12-15; the public date is 31 March, 30 April for e-filing)
- Form EA (Employee) — end February
- CP204/CP204A — 31 days before the first day of the basis period (corrected 21/12/2026 to LHDN's published examples; CP204B 31 days before the closing date it relates to)

**Tax jobs (built).** A tax job is one return for one client and one period end (a company's accounting year end;
31 December for individuals and Form E). Forms offered (as LHDN names them), because as tax agents we may be asked for any of them:
annual returns Form C (company), PT (limited liability partnership, i.e. PLT), B (individual with business income),
BE (individual without), M (non-resident individual), P (partnership), TA (trust body), TC (unit or property trust),
TF (association) and TP (deceased person's estate); employer forms E, EA, CP58, CP22, CP22A, CP21; CP204, CP204A and CP500;
withholding tax CP37, CP37A, CP37D; tax appeals Form Q (appeal) and Form N (late appeal); and "Other tax service", named by
hand (suggestions: CP39 monthly tax deduction, RPGT forms such as CKHT 1A, tax audit or investigation, tax clearance,
stamp duty, tax advisory). The code is the firm's reading of LHDN's list and can be corrected. The client needs the Tax service. Anyone on the client's team, and the intake roles,
can open one from the client's page; each client type suggests its usual form (Sdn Bhd Form C, PLT Form PT, Enterprise Form B,
Partnership Form P, Association Form TF, Individual Form BE). "Association" is a new client type. LHDN lists Form TF for
associations and Form TP for a deceased person's estate.

Stages: Docs In, Preparing, Manager Review, Partner Review, Client OK, Filed, Done. Enterprise and Individual clients, and
routine filings (Form EA, CP58, CP22, CP22A, CP21, CP204, CP204A, CP500, CP37, CP37A, CP37D and other services), have no Partner Review (Manager Review goes straight to Client OK); Sdn Bhd, PLT,
Partnership and Association keep it. As with audit jobs, only the people who do the job move it: the client's own
Junior/Senior staff at Docs In, Preparing, Client OK and Filed; the client's Manager at Manager Review; the client's
Partner or a signing partner at Partner Review. Moves are quick: the note, hours and next action are optional, and a review note is
required when finishing a review stage. Everyone who handles jobs can read every tax job.

Due dates are worked out from the public ruling and shown with days left or overdue: Form C and Form PT 7 months after the
year end (end of that month); Form B and P 30 June after the year end; Form BE, M, TA, TC, TF and TP 30 April after the
year end (30 June if there is business income, so edit it); Form E 30 April after the calendar year (firm's rule); Form EA
end of February; CP58 31 March; Form Q 30 days after the date on the assessment notice, which is entered when the job is
opened. CP204 is due 30 days before its basis period (the 12 months ending on the job's year end) starts. CP204A, CP500, CP37, CP37A, CP37D, CP22, CP22A, CP21, Form N and other services start blank for staff to fill in. CP204, CP204A and CP500 are grouped as "Tax in advance". Any staff member can set or change a due date (a wrong calculation or a
government notice) and must give a reason; the calculated date stays on the job, the change is in the audit log, and
"Reset to calculated date" puts it back. Form BE jobs also track the EA statement (not yet received, received from client,
prepared by us) and, for clients with rental income, whether the rental income statement is prepared.

CP204 revise reminders. A CP204 estimate is revised (with a CP204A) in the 6th, 9th and 11th month of the basis period (the 12
months ending on the job's year end). Each CP204 job gets three reminders, "Revise the estimate?" on the job page. Each shows the
date the firm wants the client's answer by (default: the 15th of that month, the instalment date, because a revision received after the 15th only applies from the next instalment), and opens a month before it. Staff (Junior,
Senior, Audit Administrative), Audit Admin Assistant, Audit Administrative and the managers can move that date and record the
answer: "Client will revise" opens a CP204A job named "6th month revision" (or 9th, 11th); "No change" just closes it. A
reminder stays open until answered, and drops away once its month has ended. The client's manager, senior, assigned staff
and the client's own Partner see open reminders in the Morning Briefing ("N CP204 revise reminders need the client's answer")
with a link to the job. The daily job adds the reminders to any CP204 job that lacks them. Instalments are not tracked.
Reminders are not in the notification inbox, only the Morning Briefing and the job page.

Form E opens by itself. Each client has "Has employees" (Yes, No, Not checked), an "E number" and "Form E service"
(Ours, Client does it), which the client's team, any Manager, Admin and Master Admin can set; they replace the old "Prepare
Form EA" tick (clients that had it ticked became Has employees = Yes, Ours). A company that has staff must file Form E; a
company with an E number but no staff must still file an empty (nil) return; a company with neither files none. Some
companies file their own ("Client does it": no job); for the rest the job opens by itself, due 30 April, from 1 February to
30 June for the calendar year just ended, by the daily job and as soon as the fields are saved in those months. A Manager,
Partner or Admin can still press "Open Form E jobs" for a year to open or catch up by hand. The jobs we file are the ones to
bill the client for; billing is still done outside the system. Tax jobs also appear under Tax Jobs in the timesheet job list, with the same own-portfolio rule as audit jobs.

Tax job notifications, documents received, timecost and locks (built). Admin, Audit Admin Assistant and Audit Administrative
(the same people who record documents received on audit jobs) can tick "Documents received" on a tax job, which tells the
client's Manager (an Action Required item); taking the tick off tells no one. A new tax job tells the client's PIC and
assigned staff (FYI, "New tax job ... - you are on this client's team"; tax jobs follow the client's team, there is no
separate assignment). Moving a job to Manager Review tells the client's Manager and moving it to Partner Review tells the
Partner and signing partners (Action Required); the turn closes when the job moves on. These use the same popup, bell and
Notifications page as audit jobs and link to the tax job. Tax jobs have a budget (hours and cost, set by the client's Manager
or Partner), a Budget vs actual table (Work and Overtime hours logged to the tax job, hours × the staff member's hourly rate,
costs shown only to roles that may see rates) and the same timesheet lock as an audit job: Open, then Reviewed (the client's
Manager or Partner; freezes the timecost at current rates), then Billed (they or Admin). Once Reviewed or Billed nobody can
add, change or remove time on that tax job, and it leaves the timesheet job list.

**Strike Off & Winding Up (built).** Strike Off & Winding Up is a menu page (/closures) for Secretarial, Secretarial Assistant,
Partners, Managers (Assistant, Manager, Senior), Audit Administrative, Admin and Master Admin to view.
Managers, Audit Administrative and Admin update a case at any stage. Secretarial and Secretarial Assistant open a case, change
its details (not the LHDN clearance) and move it to their own stages (SSM lodgement, gazette, struck off), not to final accounts
and tax clearance. Partners, Audit Administrative and Master Admin view only. A case that is not yet struck off or dissolved can be
withdrawn with a reason by Managers, Audit Administrative or Admin: the client is active again and the history stays. A client has at most one case, of type Strike off (Section 550, Companies Act 2016) or Winding
up (members' voluntary, creditors' or court; say which in the notes). The case moves one stage at a time through five
stages with a different name on each track: 1 Directors' and members' resolution, cessation of business; 2 Final accounts
and LHDN tax clearance; 3 SSM Section 550 application lodged (Strike off) / Liquidator appointed and lodged (Winding up);
4 Gazette notice period (Strike off) / Asset realisation and final meeting (Winding up); 5 Struck off (Strike off) /
Dissolved (Winding up). Fields: application date, cessation date, SSM reference (MyCoID, Section 550 submission or
lodgement), LHDN clearance reference (tax clearance letter, CP21, CP22B or e-SPC), gazette date, liquidator (winding up only)
and notes. Every stage move and detail change is kept in the case history and the audit log. A STRIKE OFF or WINDING UP badge
(STRUCK OFF or DISSOLVED once finished) shows beside the client's name on the Master Listing, Jobs board, Tax jobs, Dashboard
and the Client Progress & Details drawer. While a client has a case (running or finished) the system no longer opens its Form E
jobs or CP204 revise reminders on its own; staff can still open a tax job by hand for the final returns.

**Audit and tax on one client (built).** Staff handle both audit and tax for the same client, so both show together. Audit
applies only to Sdn Bhd clients with the Audit service; every other client (Enterprise, PLT, Partnership, Individual, or a Sdn
Bhd without Audit) is tax only: the Master Listing shows "Tax only" in the Audit stage column and the Client Progress & Details
drawer says the client has no audit and lists only its tax jobs. The Master Listing has a "Next tax due" column (the open tax
job due soonest, "+N more", and days left, overdue or no due date), and the drawer's Progress tab ends with a Tax jobs list
(form, year end, stage, due date and days left, each linking to the tax job) for every client.
**Portfolio monitor (built).** Managers, Partners, Admin and Master Admin have a Portfolio monitor page (/monitor) with one row
per active client: a status flag, the client (opens the drawer), PIC and Manager, the audit stage and days in stage, the next
tax due and days left, and who the work is waiting on (Staff, Manager, Partner or Client; the status only). Rows are sorted worst first, then by
the soonest tax due. The flag is Needs attention (red) when a tax form is overdue or due within 14 days, an audit has had no
stage move for over 14 days, or the pre-audit deadline has passed before fieldwork starts; Watch (amber) when tax is due
within 30 days or an audit has had no stage move for 8 to 14 days; otherwise On track. Tax jobs already Filed are not chased.
Filter tiles (All, Overdue, Tax due in 30 days, Audit stuck, Printing and billing) show counts, and a "Person in charge" filter
narrows the list. Managers and Partners see their own portfolio only; Admin and Master
Admin, who have none, see all. Dormant and inactive clients are left out.
Turning audit off. Whether a client has audit is a choice: only a Sdn Bhd with the Audit service has audit. A Sdn Bhd that no
longer needs an audit has Audit unticked in its Services (it needs at least one other service, such as Tax) and then shows as tax
only everywhere. This is blocked while the client still has an audit job that is not at Finalisation ("Finalise the open audit
job first, then turn audit off"), and the same applies to changing a Sdn Bhd to another entity type. Past audit jobs stay on the
client page for reference, and Audit can be ticked again later.
Quick update (built). Every audit job page and tax job page has a Quick update card for people who can work on the client: one
box for what was done (with one-click phrases such as Fieldwork or Review), and the hours spent today (with 0.5, 1, 2 and 4
hour buttons). Either can be left empty. Saving does up to three things at once: the hours go on the person's own timesheet for
today as Work on that job (the usual rules apply: assigned staff only, the 24 hour daily limit, and a locked job refuses), the
note is added to the job's internal notes (on a tax job the note is added to the client's notes, starting with the form name
and year), and on an audit job the person is also checked in for today. The hours are saved first; if they are refused, nothing
else is saved and the error shows under the hours box.
Check-ins for tax jobs, without a button (built). Tax jobs record who worked on them each day, like audit jobs, but nobody
presses a check-in button: saving a Quick update, logging hours to the job, or moving its stage counts as working on it today
(audit jobs get this too, and keep their manual button). Only roles that check in are recorded (Junior, Senior, Audit
Administrative, the Manager roles and Partners). The tax job page shows who worked on it and when ("Worked on by Chong today,
Ben 3 days ago").
Quiet tax jobs get one warning. A tax job at Preparing, Manager Review or Partner Review, with a due date within 60 days (or
already overdue) and no activity for 14 days, sends one "No activity" warning to the client's PIC (or the assigned staff when
there is no PIC). If it is still quiet 7 days later the Manager is told once. Nothing is repeated for the same quiet spell, any
activity closes the warnings, and jobs at Docs In or Client OK (waiting on the client) are never chased. The Portfolio monitor
shows such a job as Watch with the reason "no activity for N days".
Printing, billing, MBRS and completion (built, audit jobs). After Final review and finalisation (one stage) an audit report has one closing stage. The
client's Manager completes it, which moves the job to Printing and billing; the team on the client is told to send the report for printing, and Audit Admin and Admin are both told it is their turn at the same time. Printing and billing are separate: Audit Admin (Assistant or Manager) presses "Printing done" and Admin presses "Bill raised", in either order, and each only closes their own notice. When both are done the audit is complete (stage 10, Completed). Each asks for the date it was done (today by default, never in the future), with no hours and no long note. The dates are kept on the job ("Printed on", "Billed on") and the history records them.
Despatch is no longer a step (changed 2026-12-16). Nothing waits for it and there is no despatch warning on audits; the person in charge of the client may note the date the signed report went out, once, on a complete audit. A complete audit is never chased by the monitor or the no-update alerts.
Audit to Form C (built). When an audit completes, the Form C tax job for the same year end opens by itself, with its usual due date, and the client's team is told. It is opened only for a Sdn Bhd with the Tax service and no strike off or winding up case, and never twice. The completed audit job links to it. Audits completed before this was added get no job by themselves; open it from the client page.
Secretarial and Secretarial Assistant record two dates on the audit job, once each, from Printing and billing onwards: "Report and XBRL acknowledged" (the auditor provides the report and the XBRL copy to the company secretary, who acknowledges both as one step) and "MBRS submitted". Normally this follows printing, so Secretarial is told when printing is done ("the auditor's report and XBRL are ready. Please acknowledge both and submit the MBRS"). There is no approval step. Neither date holds up the audit, which is complete without them. The job stays on the Secretarial person's Home list, even after the audit is complete, until both dates are recorded. Nobody else records these dates. Audit jobs that were at the old Finalisation stage before these steps existed were marked completed when this was added; their history is kept. Jobs that were waiting at the old Despatch stage with no despatch date are now simply complete, and their open despatch notices were closed.
Enterprise tax jobs end like an audit (built). An Enterprise client's Form B has the stages Docs In, Report and tax
computation, Manager Review (no Partner Review), Client sign, Submitted to LHDN, Printing and billing, and Client sign and
despatch. After it is submitted to LHDN the client's own staff send it for printing and billing; Audit Admin presses "Printing done" and
Admin presses "Bill raised", each with a date and in either order; when both are done the person in charge records the despatch date, which completes the job. The
there is no despatch notice any more: a finished job carries a quiet "Despatch not done" remark until the despatch is recorded (see Despatch for every job). Other
tax jobs, including every other form for an Enterprise client, still go from Filed to Done.

Pre-audit sign-off, with room to hand over (built). By default the Partner (or a signing partner) signs off the pre-audit,
which moves the job to Ready; staff and Managers cannot. The Partner and signing partners get the "your turn" notice, and
the client's Manager is only informed. When the Partner would rather not look at one particular job, the Pre-audit sign-off
card on the job has a button, "Let the Manager approve this one". That hands only that job to the client's own Manager, who
is told it is their turn and can then approve it. The history shows who approved, and the Partner is told as information
only that the Manager approved. Another Manager, or staff, still cannot approve. After Partner review the staff clear the
review points (Clear review), then send the job to Final review; the Manager completes that and the team is told to send
the report for printing.

## 18. Collections (10 total)
portfolios, jobs (includes progress), timesheet, staff, settings, billing, payments, auditlog, queries

## 19. Excluded
- No file upload (cloud later)
- No AMLA / KYC (manual)
- No client portal
- No mobile (desktop now, responsive later)
- ISQM module — handled separately in ABOT system, out of scope here

## 20. Build Phases

**Phase 1 (I build — 6 weeks):**
- Login + all 10 roles
- Server-enforced permissions (RULES.md 13)
- Client Master Listing (grouped, search, filter)
- Client payment status, audit by, signing partners, external auditors
- Audit 9-stage tracker
- Internal notes
- Manager Dashboard: overdue and soon-due pre-audit and Form C dates, and jobs over budget. It no longer repeats job progress (Jobs board, Portfolio monitor, Home) or team hours (Job Allocation Listing); /progress redirects to /dashboard.
- Job Allocation Listing (with each person's hours, utilisation and last check-in for Managers and Partners; there is no separate Team Overview page, /team redirects)
- Manager Dashboard
- Notification bell
- Jobs Board
- Daily timesheet
- Timesheet lock
- Timecost
- Budget vs actual
- Utilisation %
- Audit trail
- Role-based visibility

**Phase 2 (friend builds — 6 weeks):**
- Collections + aging
- CPD via AAM
- Calendar (unified)
- Tax, Bookkeeping, Secretarial workflows
- Site Work view
- Absence tracking
- Commission model

**Out of scope (ABOT system):**
- ISQM Independence
- SoQM Evaluation
- File Inspection
- Consultation Log
- Raise Concern
- Partner ISQM Dashboard
- ISQM Deficiency gate


**One Jobs menu item.** Audit and tax jobs share one "Jobs" item in the sidebar. Inside it, two tabs switch between the audit Jobs board
(/jobs) and the Tax jobs list (/tax-jobs); people who can see only one of them get no tabs. Tax job pages keep the Jobs item highlighted.

**Changes of 2026-12-17 (batch 1).**
- Home is one page: the morning briefing, the alerts (with View all), what is waiting on you and, for Managers and Partners, the
  deadlines and over-budget jobs. There is no separate Dashboard or Notifications menu item; /dashboard goes to Home.
- Only the client's own Manager opens audit and tax jobs, with or without documents, from buttons on the client page, the drawer
  and (for Form C) the audit job at any stage. Jobs that open by themselves (Form C after an audit, Form E) are unchanged.
- Contact details sit inside Identity with the one Save button; only the four Admin roles change them.
- Master Listing: the PIC column lists the Senior and everyone assigned; a client with a strike off or winding up case has a grey
  row; a tax job shows its stage under Next tax due.
- Holidays are set on the Calendar ("Set holidays") by the Admin roles and Managers.

**Calendar (2026-12-17).** An overview of what is due and by when, with no client names, the same for everyone. Each date is
listed once with the year end it is for: statutory audit (6 months after the year end, Sdn Bhd with Audit), tax returns (the job's
own due date where a job exists), CP204 submission (30 days before the basis period) and revision (15th of the 6th, 9th and 11th
month), SSM financial statements (30 days after the 6 months) and annual return (30 days after the incorporation anniversary),
firm deadlines (added on the Calendar by Admin roles and Managers), the overtime submission date (the 6th by default, set by the Master Admin; claims themselves are handled outside the app), holidays and who is away.
Pre-audit deadlines are not on the Calendar. Per-client SSM extensions are not built yet.

**SSM rules and extensions (2026-12-17).** The Master Admin's Settings page holds the SSM rules (annual return 30 days after the
incorporation anniversary; financial statements circulated within 6 months of the year end and lodged 30 days after). When SSM
gives one client a later date, the Admin roles, Managers or Secretarial record it on the client page with a reason; the Calendar
shows the extended date.

**Pre-audit extension (2026-12-17).** The person in charge, the assigned staff or the client's Manager ask for a later pre-audit
deadline with a reason; the client's Partner or a signing partner approves it (the deadline moves) or refuses it with a reason.
Both sides are told.

**Counts (2026-12-17).** Each audit job is ticked for Stock count, Cash count and PPE sighting as needed (see "Counts move to the job" below). The audit job lists
them; the team records the date each was done. The timesheet has a category for each, and those hours count in the job's timecost.

**Log time (2026-12-17).** Time is logged on the Timesheet only. Audit and tax job pages have a Log time button that opens it
with the job chosen (the daily check-in button has since been removed). The Quick update box was removed; notes go in Internal notes.

**Tax documents and Form E (2026-12-17).** Tax jobs list each document received with its date and who received it, the same
people recording as for audit jobs; the first one marks the job's documents received and tells the Manager. Form E is under Tax
jobs on the client page, and the staff questions (has employees, E number, who files) are also on the Form E job.

**Windows pop-ups (2026-12-17).** A person who turns them on beside the bell also gets each new notification as a Windows pop-up
when the app is not the window in front. It stays until clicked or closed (SERVER-SETUP.md has the office setup).

**Client page tabs (2026-12-17).** The client page is split into Jobs (opens first), Details, Deadlines and Notes (with
external auditors). Switching tabs keeps what has been typed, and Save changes stays in view on Details.

**Logo (2026-12-17).** The login page shows the firm's full logo; the side menu shows the GHE letters.

**Dormant, job opening and remarks (2026-12-17).** Dormant companies still file: they stay in the usual Master Listing view
(shaded) and in Portfolio monitor, and Form E still opens for them. Open Audit Job / Open Tax Job go to the job when there is
one. The form that opens a job also sets the person in charge and assisting staff (the client's team). Portfolio monitor shows
Remark instead of Waiting on: the client's Manager or Partner asks for an update, the person in charge or assisting staff write
it (also on the client page), and the asker is told.

**Audit Administrative (2026-12-17).** The Audit Admin Manager and Audit Administrative were one person, so the two roles had the
same access. The Audit Admin Manager role was removed entirely on 2026-12-18 and its staff are Audit Administrative. "Audit admin" means the Audit Admin Assistant. Admin is
billing.

**Access (2026-12-17).** Only Admin, Audit Admin Assistant, Audit Administrative and Master Admin mark staff away. Staff have an
office extension, set by the Master Admin. Everyone opens the Audit log; only the Master Admin, Partners and Managers see other
people's timesheet, log-in and password entries, and money is left out for those who may not see it. Only the Master Admin sets or
changes passwords: there is no Change password for others and nobody is made to change one. The Master Listing marks a client
`BACKLOG · FY …` when accounts of years older than the latest year end passed are still being audited.

**Grouped sidebar.** The menu has Home on top, then four headings: Clients (Master Listing, Strike off & winding up), Work (Jobs, Calendar,
Job Allocation Listing, Timesheet), Monitor (Portfolio monitor) and Admin (Staff, Rates & holidays,
Auditors, Audit log, Change password). A person sees only the links their role allows, and a heading appears only above a link they can see.

**Nothing repeated or empty.** The Jobs page no longer carries its own Calendar and Master Listing buttons (they are in the sidebar), Home no
longer has a welcome card (only the morning briefing), and Change password (Master Admin only) opens inside the normal page layout with no Back link. The Calendar shows every open tax job on its due date (the date the team
set, if it was changed), the pre-audit deadlines, and the statutory Form C date only where there is no Form C job for it yet.

**Home: waiting on you.** Below the morning briefing, Home lists every open audit and tax job whose turn it is on the signed-in person,
longest wait first (client, job, stage, days waiting; the first 15, then a link to Jobs). Work at a staff stage shows for the person in charge and for every Junior or Senior assigned to the client; printing shows for Audit Admin and billing for Admin. It
is hidden when nothing is waiting.

**Where each thing lives (no repeats).** Jobs waiting on you: Home. Stuck or late work and tax due dates: Portfolio monitor. Job stages: the Jobs board. Who has which jobs: Job Allocation Listing.
Team hours and utilisation: Job Allocation Listing (Managers and Partners only). Budget and deadlines: Home.

**Strike off and winding up.** Cases are worked on the Strike off & winding up page; those clients also stay on the Master Listing in grey. Its status row has Active, Dormant,
Inactive and All.

**Team figures on the Job Allocation Listing.** For Managers and Partners, each Senior, Junior and Audit Administrative row also shows hours this week,
utilisation for the month (billable hours over available hours) and the last check-in. A Manager sees these only for people assigned to their own
clients, a Partner for everyone. Seniors and Juniors never see them. The job counts come from the open jobs listed beside the name, so the two always agree.

**Old Bill stage.** Jobs that were waiting at the old Bill stage when printing and billing were joined went back to Printing and billing with their print date kept, so only the billing is left. The old Bill stage stays in old history only.

The Master Listing can also be filtered by accounting year end month (under More filters).

A company with Change of auditor, being struck off or wound up, or removed from the listing is left off the Jobs board, tax jobs, Job Allocation Listing, Open jobs, timesheet job lists, Home, the dashboards and job reminders. Its records stay in the Master Listing (and Strike off & winding up for those cases).

**Audit log access (2026-12-18).** Senior 1 and 2, Assistant Manager, Manager, Senior Manager, Partner, Audit Administrative, Audit Admin Assistant and Master Admin read every entry. Everyone else opens the log but sees only their own timesheet, log-in and password entries. Money (hourly rates, budgets) is still hidden from anyone who may not see it. Entries cannot be edited or deleted: the database refuses it.

**No timesheet for the Audit Admin Assistant (2026-12-18).** Their work is minor updates, so they keep no timesheet and get no reminders. Audit Administrative, who heads them, still keeps one.

**Master Admin reads Budget & billing (2026-12-18).** Budget & billing is in the Master Admin's menu to read. It lists every company with a bill, like Admin. The Master Admin cannot review, bill or set a budget: the server refuses it. Open jobs is not in the Master Admin's menu (see Open jobs for Managers only).

**Secretarial and Secretarial Assistant see only their own work (2026-12-18).** Their Master Listing shows every portfolio they serve: only Sdn Bhd companies that have the Secretarial service with us. For those companies they read the details (name, registration no., TIN, year end, contacts, address) and can change none. They see the payment status (the label only, no amounts) and who sourced the client, on the Master Listing and the side panel. They see no audit stage, tax, manager or staff, notes, hours, billing or queries. They open and update only audit jobs from Final review and finalisation onwards (acknowledgement and MBRS), plus strike off and winding up cases, and the SSM extensions they already handle. Their Jobs board, calendar, Home and alerts cover those companies only, they cannot open tax jobs, and they keep no timesheet. The server refuses anything outside this.

**Passwords and the log-in lock (2026-12-18).** Everyone has their own password, at least 8 characters, with no other rule (all numbers are allowed). After 5 wrong passwords in a row the account locks, with no automatic unlock. The person is told it is locked and to ask the Master Admin; the Master Admin sees a request in the bell and on the staff page, and unlocks it (Unlock account, or by setting a new password). A right password starts the count again. Locks and unlocks are in the audit log. If the Master Admin is the one locked out, `npm run reset-master-admin-password` on the server gives a temporary password and lifts the lock.

**Restore (2026-12-18).** The Master Admin, on the Backup page, can Test restore any backup: it loads into a spare database, shows the counts of staff, clients, jobs and audit entries, and is thrown away, so live data is untouched. Restore this backup puts it back over the live data after the Master Admin types RESTORE and its date. The current data is saved first, the restore is one step (all or nothing), and only a backup from the same version of the app is accepted. Entries made after the backup are removed from the app but kept in the safety copy; the audit log rolls back with the rest, and the restore itself is recorded. Staff stay signed in. The audit log stays append-only.

**Clean-up (2026-12-18).** Removed code nobody used: the old log-out button, the stat cards, the closure badge lookup, the next Form C due helper, the leaver check, two unused tax form helpers and constants, and the separate action for tax documents received (documents received on a tax job are recorded on its document list). Nothing staff see changed.

**Counts move to the job (2026-12-18).** Stock count, cash count and PPE sighting are now ticked on each audit job, not on the company. The Manager ticks them when opening the job (all three start off); later, the client's Manager or person in charge can change them on the job page, under Counts. Every change is in the audit log. Time for a count can be logged only on a job with that tick, and only by people on the job, as before. The company page no longer has a Stock count box. Jobs not yet despatched took their company's ticks when this was introduced, so staff can keep logging; finished jobs start off, unless a count was already recorded on them. Time already logged is unchanged.

**Person in charge adds assisting staff (2026-12-18).** On an audit or tax job page, the client's person in charge can add assisting staff (Add assisting staff). They cannot change who is in charge or take anyone off; that stays with the client's Manager. The Manager gets an FYI in the bell ("Ben added Chong, Aisha to ABC Sdn Bhd") and each person added is told they were assigned. The change is saved on the company, as before, and is in the audit log. The server refuses anyone else. People who may log time on a job are unchanged: its team, the client's Manager and Partner.

**Assisting staff shown with the person in charge (2026-12-18).** Wherever a list or header names the person in charge, the assisting staff now follow, e.g. "Ben (with Aisha, Chong)": the tax job page, the Tax jobs list, the Jobs board and the Portfolio monitor. The company page and the side panel already listed them.

**Easier to find (2026-12-18).** The Master Listing has a View link on every row (the row still opens on a click). "Enter the date submitted" on a tax job is open when no date is set. The side panel has a Go to Move stage link that jumps to the Move stage card on the job page. The unused pages /dashboard, /progress and /team were removed (they only redirected).

**Open jobs made easier to see (2026-12-18).** For a Manager, Open jobs now comes first under Work in the menu, with the count of jobs waiting, and the top of Home plan shows "3 companies waiting for you to open a job" (the Manager's banner became a line of the plan, see "Shorter Home"). The Open jobs list runs overdue first, then open now, then plan ahead, nearest year end first. Each row says how many days it has waited (a dark label from 7 days), and shows the year end and the date to submit by. The Manager can filter by year-end month and show only overdue. Clicking Open puts the form beside the list, with no drop-down; a company not on the list is opened from the link under it. Because the count ticks now belong to a job, a row shows "Last year: Stock · PPE" from last year's job, and from 30 days before the year end it adds "Open the job and assign staff for the count".

**Shorter Home and notices (2026-12-18).** Home starts with, in order: a notice from the Master Admin (if any), the Morning briefing, the timesheet reminder, and Your plan for today. The plan is built by the system for every role, five lines at most, with "Show more" for the rest, each line saying why it is there. Order: deadlines passed on your clients (Managers and Partners); for a Manager, companies waiting for a job to be opened; jobs at your turn, longest wait first; deadlines in the next 7 days (Managers and Partners); alerts needing your action; and, for the client's person in charge, a company whose year end is within 30 days, that needed a count last year and has no job opened ("Ask the Manager"). A Junior or Senior with no company assigned sees "No jobs are assigned to you yet. Ask your Manager." Alerts, Everything waiting on you, and (Managers and Partners) Deadlines and budget sit below in folds that show their counts. A notice is written by the Master Admin only: up to 300 characters, shown until a chosen last day (at most 90 days ahead). It appears at the top of everyone's Home and as the first line of the briefing. Staff press Got it to put it away; the Master Admin sees every notice that is up and can remove it. Posting and removing are in the audit log.

**Friendlier Home (2026-12-18).** Home opens with a greeting by time of day and the person's first name ("Good afternoon, Ben"), the date, and one line on the day ("3 things to do first" or "All clear today"). There are no shortcut buttons; the side menu already has them. Each line of the plan has its own button (Open job, Open jobs, See alerts, See company) and larger text. An empty plan says "All clear. Nothing is waiting on you today. Go and get a coffee."

**Festive Home (2026-12-18).** From three days before a festival until the day itself, Home starts with a gold banner and a greeting: Gong Xi Fa Cai (Chinese New Year), Selamat Hari Raya (Aidilfitri), Selamat Hari Raya Aidiladha, Happy Deepavali, Merry Christmas, Selamat Hari Gawai, Selamat Hari Malaysia, Selamat Hari Merdeka, Happy Wesak Day and Happy New Year. It reads the firm's own public holiday list (Calendar, Set holidays), so the moving lunar dates are never typed twice: a festival shows only if the holiday is in that list with its usual name. The line under it says "Plan your jobs around it" before the day and "Enjoy it" on the day.

**Home rearranged (2026-12-18).** Home now reads top to bottom: the greeting, date and one line on the day, with any festive greeting as a small line under it; a notice from the Master Admin (one slim box); Your plan for today; then one slim row each for the timesheet reminder and the Morning briefing (one sentence, closed with the cross for the day; the notice is not repeated in it), and the folds for Alerts, Everything waiting on you, and Deadlines and budget.

**Recent work and "Job not opened" (2026-12-18).** Audit and tax job pages show who worked on the job lately, from the timesheets ("Worked on by Chong today, Ben 3 days ago."), and the audit job page shows the Manager and the person in charge with the assisting staff. Secretarial sees neither. On the Portfolio monitor, a Sdn Bhd with the Audit service and no open audit job shows "Job not opened" in the Audit column instead of "Tax only", so a Partner reviewing a Manager's plan sees the gap. It adds no alert and does not change the row's colour.

**CP204 follow-up (2026-12-18).** A CP204 follow-up list, reached from the Tax jobs page (and as a tab for those who see the Jobs tabs), shows every CP204 estimate still running with its three revision reminders (6th, 9th and 11th month): Overdue, Ask the client (the window is open), Not yet, or the answer (Revised, No change), each with the date to ask by. The most urgent company is first. Staff follow up their own companies; Audit Administrative, the Admin roles and Master Admin see every company; Secretarial sees none. The answer is recorded on the tax job, as before.

**Opening several jobs together (2026-12-18).** On Open jobs, the Manager ticks jobs in the list (Tick all listed helps), chooses the person in charge for all (or keeps each company's own) and the assisting staff to add to every company (those a company already has stay), and, for audit jobs, the counts. Preview lists the ticked jobs with a person in charge on each row that can be changed; Open then makes one job per company, so each keeps its own job, timesheet and bill. A job that already exists is skipped and changes nothing; a company that is not the Manager's is refused; at most 100 jobs at a time. The result lists what was opened, skipped, and companies still with no person in charge. Under "Opened by you today", a job can be undone on the day it was opened, by whoever opened it or the company's Manager, only while nothing is recorded on it (time, notes, documents, stage moves); the person put in charge stays, and the undo is in the audit log. The year-end month filter narrows the list; a company "group" filter is not built because the app has no company groups.

**Open jobs made simpler (2026-12-18).** Open jobs has one way to open a job, in three steps on one screen. Step 1: tick the jobs in the list (Tick all and Untick all help); each row shows the company, the job, one status (for example "Overdue · 321 days", "Open now · 5 days" or "Plan ahead") and the person in charge. Step 2 appears once something is ticked: choose the person in charge for all of them (or keep each company's own; a ticked row can be changed on its own in the list), add assisting staff to every company, and tick the counts the audit jobs need. Step 3: Open. There is no separate Preview and no "Open" link on each row. The undo list is folded under "Opened by you today". The form for extra tax forms and other services stays folded at the bottom, and the company page's "Open jobs" link still opens it for that company. The Master Admin sees the list to read only.

**Logo wordmark (2026-12-18).** The wordmark is in capitals again, with GHEE larger and SPACE a little smaller: on the login page (two lines, SPACE in gold), in the sidebar and in the small tag at the top right of every page. Everywhere else the name is written "Ghee Space".

**Sidebar shows the logo only (2026-12-18).** The sidebar panel shows the firm's logo mark alone, a little larger. The name is written under it only if the logo file cannot be found. The small GHEE SPACE tag at the top right and the login page wordmark are unchanged.

**Top-right tag removed (2026-12-18).** The small GHEE SPACE tag at the top right of every page is gone; the logo in the sidebar is the only mark. The login page wordmark is unchanged.

**Away tag only when away (2026-12-18).** The status tag at the top right now shows only while the person is marked away (gold "Away", with the period on hover). "Available" is no longer shown.

**Admin work on a closed company, billing only (built, decided 2026-12-18).** For a company that has changed auditor or is being struck off or wound up, no job is open, so the work (a clearance letter, say) is billed on its own. On Budget & billing, under Admin work, the company's Manager or Partner enters the amount for Admin to bill, or ticks No charge and gives a reason (3 to 200 characters). Admin records it like any other bill: an invoice number is needed when something is charged, and a No charge bill is only recorded. Sending again before Admin has billed replaces it, and a bill waiting 30 days or more is flagged like the others. No hours are kept and no timesheet entry is made: nobody logs time against such a company (the Timesheet still takes time on jobs only).

**Master Listing fits one page (built).** The list has no sideways scroll. The registration number sits under the company name and the year end under the entity, so "View" and the separate Reg. no. and FYE columns are gone (the company name and the row open the company). The STRIKE OFF / WINDING UP badge under the name is removed here because the Status column already says it; the badge stays on the other pages.

**Sourced by on the list (built).** The Master Listing shows who sourced each company: a third small line "Sourced: name" under the Manager and Partner, and a Sourced by column for Secretarial staff, who do not see the Manager column. The filter under More filters is unchanged.

**Master Listing searches by itself (built).** Choosing from any list on the Master Listing searches at once, and Enter in the Search box searches too. There is no Apply button. Clear is still there.

**Secretarial Master Listing and heads-up (built, 2026-12-18).** For Secretarial and Secretarial Assistant the Master Listing, and the company page and side panel behind it, cover only Sdn Bhd companies with the Secretarial service, plus any company with an audit job at Final review or later, or a strike off or winding up case. The server checks this. Their Jobs page is not the board. It is one simple list of the companies at finalisation (Final review onwards) with two dates to record: when the report and XBRL were acknowledged, then when the MBRS was submitted. Dates can be saved as soon as the audit reaches Final review and finalisation (no longer only at printing). The XBRL date must be recorded first, and Secretarial can record it themselves. Under it, a read-only Coming up list shows audits at Partner review and Clear review, so Secretarial can plan ahead.

**Secretarial dates, the secretarial firm and who is told (built).** The client record names the Secretarial in charge (optional, used by the filter on their Jobs list). There is no appointed Assistant: every Secretarial Assistant may update any company, and her name shows as "Assisted by". Where the secretarial work is with us (the company has the Secretarial service), the client's team records the XBRL on the day they generate it, and Secretarial then record the date the report and XBRL were acknowledged and the date the MBRS was submitted, from Final review and finalisation onwards. Where the secretarial work is with another firm (no Secretarial service), Audit Administrative record the name of that firm on the client form (Secretarial firm; flagged on the Data check page while it is empty), those companies are not on the Secretarial list, and the client's own team (Manager, person in charge and assigned staff) records the same two dates on the audit job page. Each time a date is recorded, the person in charge, the Manager and the assigned staff (except the person who recorded it) get a Report acknowledged or MBRS submitted notice with the date and who recorded it. Both sides see the same record on the audit job page.

**Who changes client data (built, decided 2026-12-18).** Audit Administrative and the Audit Admin Assistant keep the client data and share the same rights over it: they add clients, change every detail, fill in Sourced by, the Manager, the Partner and the secretarial firm, remove a company, open and update strike off and winding up cases, and see the Data check page. Master Admin can change everything on a client, including the payment status and Sourced by. Admin sees every client but changes only the payment status, from a small Payment status box on the company page (it is logged and shows in the payment history); Admin cannot edit or add anything else on a client. Partners and a client's own Manager still edit as before, and cannot change Sourced by or the payment status. The two Audit Admin roles still differ in a few places: only Audit Administrative keeps a timesheet and edits the hourly rates.

**Master Admin and what is read only (built, decided 2026-12-18).** Master Admin can update everything, including client data, payment status, Sourced by, and strike off and winding up cases. Only Budget & billing stays read only for Master Admin. Audit Administrative keeps the timesheet and edits the hourly rates, and no other role does. Anything a person can read but not change is grey, so it cannot be mistaken for a box to key in: read-only values sit in a grey box, locked inputs are grey and flat, and a grey View only bar (with a lock) says why at the top of the section. A box you can key in is white with a clear border.

**Open jobs for Managers only (built, decided 2026-12-18).** Open jobs appears only for the three Manager grades: Assistant Manager, Manager and Senior Manager. Nobody else sees it, Master Admin included, and the server refuses anyone else.

**Master Admin can fix a stuck job (built, decided 2026-12-18).** When the person who normally does a job step cannot (a bug, someone away or gone), the Master Admin can do it for them. This covers: moving an audit or tax job along its working stages (documents received, ready, in progress, clear review), the printing and billing steps, the XBRL date, the MITRS date, the report acknowledged and MBRS dates (for any company, including those where the secretarial work is with another firm), the despatch date, the tax submitted date, and archiving. It does not cover the review and sign-off stages (Manager review, Partner review, Final review, pre-audit sign-off), which stay with the Manager or Partner, nor anyone's timesheet hours. Budget & billing stays read only. Every such action is logged under the Master Admin's own name, so the audit log shows who fixed it.

**A job stuck at a review stage (decided 2026-12-18).** The Master Admin does not sign off a review. If the Manager or Partner cannot act (away, left, or a mistake on the client), the Master Admin changes the Manager or Partner on the company page, and the new person signs off. The change is logged.

**Master Admin reads Open jobs again (built, decided 2026-12-18).** Open jobs is for the three Manager grades, who open jobs. The Master Admin also has it in the menu, read only: a grey View only bar, a Manager column, and an auto-searching Manager filter (All Managers, one Manager, or No Manager yet). The Master Admin cannot open a job: the server refuses it. Nobody else sees the page.

## Phase 0 corrections and the billing link (built on branch, decided 2026-12-21)

**One billing record (built).** When Admin records an invoice on the Billing page, the audit and tax jobs it covers are marked billed on the same day, in the same step. At Printing and billing it counts as the Bill step (the job completes once printing is also done); at any other stage only the billed date is kept. Admin's "Bill raised" button on the job is refused while a bill instruction is waiting for that job ("record it on the Billing page"); with no instruction waiting it works as before. Recording the same bill twice does nothing twice.

**Pending bills are not replaced by accident (built).** Sending a tax-only bill keeps a pending audit bill (and the other way round). Only the part sent again is replaced, and only until Admin records it. What is kept and what is sent go to Admin as one bill for the year.

**Master Admin rescue needs a reason (built).** A Master Admin doing Printing or Bill raised for the person who normally does it must give a reason (3 to 200 characters). It is kept in the job history and the audit log (`masterAdminRescue`). If a bill instruction is waiting, the rescue also needs the invoice number (blank only when the bill is no charge) and settles the instruction and the job together, so the two never disagree. Routine billing stays with Admin. Not yet covered by a reason: the Master Admin stage-move rescue (Documents received, Ready, In progress, Clear review) and the XBRL and secretarial rescues. They are logged against the Master Admin but have no reason field yet.

**Secretarial order (built).** The MBRS can be recorded only after the report and XBRL are acknowledged, on the list and on the job.

**New jobs (built).** No new audit or tax job is opened for a company that has been removed from the listing or has gone to another auditor. A company being struck off or wound up can still be worked on, and jobs already open keep their history. New time cannot be logged to a removed company's job; existing entries can still be corrected.

**Undo (built).** An opened job can be undone only on the day it was opened and only while nothing has been done on it: no stage move, budget, lock, date, time, note, document, query, count, extension or bill. The refusal is shown with the reason; the Undo button is replaced by a note when the job is in use.

**Duplicate submissions (built).** Each new timesheet entry form carries a token (`TimesheetEntry.submissionToken`, unique per person). The same form sent twice, or two copies at the same moment, saves one entry. A new entry has a new token, so two real entries of the same hours are still allowed. Migration `20270206000000_timesheet_submission_token` (additive).

**Smaller fixes (built).** "Keep current person in charge" replaces "Not assigned" on the open-jobs dropdown. A role with no timesheet (Secretarial) opening /timesheet sees a clear message and a link home. The withdraw error names every role that can withdraw. The restore tests have a 60 second limit: each runs pg_dump and pg_restore several times (about 1 to 1.5 seconds each), so one test takes about 5 seconds, exactly the old default limit. The app's own 10 minute limit on those tools is unchanged.

## Joint Managers: data model and permission foundation (built on branch, decided 2026-12-21)

**Model.** A company keeps one primary Manager (`Client.managerId`, unchanged) and any number of joint Managers, normally one. At most three Managers in total: one primary and two joint (`MAX_MANAGERS = 3`, `MAX_JOINT_MANAGERS = 2`). Each joint Manager has a term in `ClientJointManager` (start date, end date, reason, who added and ended it). An ended term is kept, never deleted. The primary Manager's own history stays in the audit log. A company is still one row, so it is counted once per Manager and once in the firm. Migration `20270207000000_joint_managers` is additive.

**Who may appoint or end a joint Manager:** the people who may change a client's Manager and Partner (Partner, Audit Administrative, Audit Admin Assistant, Master Admin), with a reason of 3 to 200 characters. The person must be an active Manager grade and not the primary. When someone becomes the primary Manager (company edit or bulk change) their joint term ends automatically.

**What a joint Manager can do (built where the checks have been given the joint Managers):** open audit and tax jobs, do the Manager review and final review stage moves, send the bill to Admin, lock and unlock time, correct a tax submission date, edit the client, see it in "my clients" and Open jobs, and log time to its jobs like the primary. Changing the Manager team or handing over the primary role stays with the people above.

**Effective dates (built).** An appointment has a start date (today up to one year ahead) and an end date (the first day access stops). A future appointment gives no access until its start date but holds a place and the person is told the date. Ending takes effect on the chosen date (default today). Withdrawing an appointment that has not started ends it at once, so it never gives access. Access is worked out from the Malaysian date each time it is checked. Appointments that have not started or have ended give no rights; the history is kept.

**Changing the primary Manager (built).** A reason (3 to 200 characters) is compulsory, in the client form and in the bulk assign bar. Each change is kept in `ClientManagerChange` (migration `20270208000000_manager_changes`, additive): previous Manager, new Manager, the date it took effect (the day it is saved; future-dated handover is not built), who made it, the reason, and the team just before (person in charge, assisting staff, Partner, joint Managers) as names. The reason, who and team are shown only to Partner, Audit Administrative, Audit Admin Assistant and Master Admin; others see dates and names only. Changes made before this was built come from the audit log and show "Not recorded"; no reason is made up. Success messages are now a solid banner with a tick and the time saved, scrolled into view.

**Managers card (built, client page, Client details tab).** Everyone who can open the client sees the primary Manager, the joint Managers (current and starting later) and a collapsible Manager history (joint terms and changes of primary Manager from the audit log). Only Partner, Audit Administrative, Audit Admin Assistant and Master Admin get the Appoint and End/Withdraw buttons and see the reasons and who recorded them; the reasons are not sent to anyone else. The client form still changes the primary Manager. Changing the primary closes the new primary's joint term and does not touch the person in charge or assigned staff. A joint Manager gets no extra right over identity, owner, payment status or hourly rates (those checks stay role-based). Two people filling the last place at once: the database lets one win and tells the other to refresh.

**Master Admin stage-move rescue (built).** When Master Admin moves an audit or tax job on for the staff who normally would, a reason (3 to 200 characters) is required. It is added to the stage history note and the audit log (`masterAdminRescue`). The team's own moves ask for nothing.

**Connected modules:** Master Listing, client page and drawer, Open jobs (list, Manager column and filter), Jobs and boards, job and tax-job pages, Monitor, Workload, Calendar (through the client filter), Home waiting lists, notifications and reminders (both Managers told, once each), Timesheet, billing, Pre-Audit delegation, documents, counts, budget, bookkeeping, remarks, despatch and the Data check. A company is one row, so it is counted once in firm-wide figures.


## Annual sales and agreed fees (built on branch, approved 2026-12-21)

**Records (migration `20270209000000_sales_and_fees`, additive).** `ClientSalesRevision` and `ClientFeeRevision` are append-only: a change is a new revision, never an edit, and the highest revision number is current. Sales are per company and financial period (start and end dates, not more than 18 months). Agreed fees are per company, service (Audit, Tax) and financial period. Each of the three figures has its own status, source and effective date; there is no single status for all three. Missing is no row and displays "Not recorded"; Not applicable is a flag; zero is a real figure.

**Statuses and sources.** Sales: Preliminary, Manager Confirmed, Finalised. Finalised needs audited or unaudited financial statements as the source, and is a confirmation of the figure, not audit signing authority. Fees: Preliminary, Confirmed. Separate source lists for sales (audited and unaudited statements, management accounts, trial balance, client-provided, imported, other) and fees (signed engagement letter, confirmed fee agreement, approved Partner instruction, imported, other). "Other" needs a note.

**Who.** Sales: assigned Seniors and Juniors, Managers (primary and joint), Partners, Audit Administrative and its assistant, Master Admin enter Preliminary figures; Admin reads. Only Managers (own and joint), Partners and Master Admin confirm, finalise or correct. A confirmed or finalised figure is never overwritten by staff; an authorised person corrects it with a reason (also Master Admin), never back to a lower status. Fees: Managers (own and joint), Partners and Master Admin revise, with a compulsory reason; Admin, Audit Administrative and its assistant read; Seniors, Juniors and Secretarial never receive a fee. Managing Partner verbal approval (name, date, note) is optional, only where firm policy needs it; there is no approval task. The audit log keeps no amounts.

**Safeguards.** Every form carries the revision it was looking at. If someone saved since, the save is refused with who and when ("Refresh, check, apply again"), including for append-only fee revisions, and the database unique key stops two revisions with the same number. A discount on a bill is only in the billing records and never changes the agreed fee; the card shows "Last billed" as a separate line.

**Year-on-year.** Missing year: Not available. Previous year nil: Not comparable, no percentage. Same-length periods: percentage on the actual figures. Different lengths: actual figures kept, plus an annualised planning estimate, clearly labelled; fees are never annualised.

**Planning baseline.** For a chosen year each company shows sales, Audit fee and Tax fee separately as Confirmed, Preliminary, Carried forward (the last confirmed figure of an earlier year, a guide only) or Not recorded. Totals keep the states apart, never add a missing figure as zero, count each company once (firm-wide), and give separate counts as PIC, as assistant and as Manager. A person's totals do not add up to the firm's. Backlog or earlier years are never added into the selected year's confirmed totals.

**Screens.** Client details card "Annual sales and fees" (history collapsed). Pre-Audit card on the audit job writes to the same record. Job Allocation Listing (per company, per person, firm summary, year switch), Open jobs (Manager's own companies) and Portfolio monitor show the figures. The advance-allocation draft and activation screens are still to be built. Hourly rates, salaries, commission and payment status are not shown on any of these.

## Visibility completion: C1, C4 and workload counts (built on branch, 2026-12-21)
- C1: Secretarial staff may read the ordinary details of any client. They still cannot open jobs, notes or payment information. Their working list is unchanged.
- C4: Partner Monitoring shows the whole firm by default. A Partner may switch to their own portfolio. Secretarial roles have no Monitoring page.
- Workload: a Manager sees each person's whole workload (company counts) across all portfolios. Sales and fee totals add up only for companies the viewer is allowed to see, and the screen says how many.

## Financial periods (built on branch, approved 2026-12-21)
- Each company has one permanent record and many financial periods (`FinancialPeriod`, unique by company and period end). Audit jobs and tax jobs that follow the company's year end point at a period. Form E, EA, BE, M and CP58 follow the calendar year and have no period.
- Every period records how its date is known: Recorded (from a tax job), Created (set when the job was opened), Worked out (from the job's year and today's year end, shown as "please confirm") or Confirmed. A worked-out date is never treated as certain. The company's Manager, a Partner or Master Admin confirms it; confirming changes no date.
- Before a company's year end is changed, every job not yet linked is pinned to the date the old year end gives. New jobs use the new year end. Old jobs keep their dates.
- The Form C that follows an audit takes that audit's period date. Form C, Form E and CP204 triggers, their eligibility rules and duplicate checks are unchanged.
- The audit job's unique key (company, year) is unchanged in this stage. Two periods ending in one calendar year are still refused until that is separately approved.
- Periods are never deleted. They are counted in the backup check.
- Not yet moved to periods (still use the company's current year end): Open Jobs suggestions, Calendar deadlines, and year-based budget, billing and timesheet reports. They are listed for the next stage.

## Financial periods, stage 1B (built on branch, approved 2026-12-21)
- **Dates.** A period has a year end and, when known, a start. A start is shown only when someone recorded it, when it is the day after the period before (gap of 1 to 18 months), or, for the first period, the incorporation date (when the length is possible). Otherwise it reads "not known". A period is shown as 12 months, short or long. Nothing is guessed.
- **One audit per period.** The old rule (company and calendar year) is replaced by one audit per financial period, enforced by the database. An audit inserted without a period gets one worked out from its year (marked "worked out"). The year is now only a label, so a short period and the next period can share a calendar year. Opening a second audit in a year by year alone is refused with a message asking for the year end; Open Jobs and bulk opening carry the exact year end.
- **Correction.** The company's Manager (primary or joint), a Partner or Master Admin can correct a period's start or year end. A source (signed financial statements, SSM record, tax return, engagement letter, client confirmation, other with a note) and a reason (3 to 200 characters) are compulsory. The old and new dates, source, reason, person and time are kept. The date becomes Confirmed. A year end is not moved when a tax job is opened for the period or annual sales or fees are recorded against it (recorded figures are never moved); the start date can still be corrected. A screen that is out of date is refused.
- **Connections.** Open Jobs matches an opened audit by period end. The backlog counts an unfinished older period by its end date, including a short period before a change of year end. Calendar uses recorded period ends and does not make up older year ends for a company that changed its year end. Budget and billing group by period (so two periods in one year stay apart). The Pre-Audit sales form takes the job's own period. Calendar-year returns (Form E, EA, BE, M, CP58) keep their calendar-year period and sit with the latest period ending in that year.
- **Team record.** The standing company team stays on the company (Manager, joint Managers, person in charge, assisting staff) and carries forward by itself. When a job is opened, its period's team is written down. Before the standing team changes while an older period still has unfinished work (job opening with another team, bulk assignment, client edit), that period's team is written down first and the opening message says so. This is a record. It does not give or remove access.
- **Not yet done.** Reading permissions and workload from a period-based team; the full handover screen (Advance Allocation); automatic recurring job creation (disabled, nothing created automatically); labels "FY 2026" in timesheet text for two periods in one year; dashboard "upcoming Form C" still follows today's year end (it only looks forward).

## Financial periods: foundation completion (built on branch, 21/12/2026)
- **Older unfinished jobs keep their people.** If the standing team changes while a period still has unfinished work, the people on that period's newest team record stay on the company as assisting staff marked with the period. They keep Timesheet, Jobs, workload and notifications. Access ends when the period's work is finished, when the person is deactivated, or on a deliberate handover (tick "Older unfinished jobs move to the new people too" on bulk reassignment or the client form). Managers are not covered: a change of Manager is a deliberate handover.
- **Calendar-year returns (Form E, EA, BE, M, CP58)** bill under their own `CY-year` instruction unless the company has exactly one period ending that year. No charge is duplicated; issued bills are untouched.
- **Labels** show "(year end dd/mm/yyyy)" only where a company has two audits in one calendar year.
- **Dashboard Form C** is worked out from each financial period's year end, or the Form C job's own due date; filed jobs drop out.
- **Corrections** never move sales, fees, tax jobs or issued billing. An exceptional correction process is proposed in `docs/foundation-completion-report.md` and is not built.
- Migration `20270212000000_period_access` (additive).

## Pre-Audit (built on branch, approved 21/12/2026)
- **One record per audit job (so per financial period), with versions.** Created when the job reaches the Pre-audit stage. Jobs already Ready or later never get one. A version is never overwritten once it leaves Draft.
- **Staff form.** The person in charge (or the assigned Junior when there is no Senior) and assistants fill it in. Eleven document categories (Not checked, Received, Incomplete, Outstanding, Not applicable), findings, sales (the company's shared record), proposed work and dates, readiness. Drafts can be incomplete. Submission needs the minimum the Partner set on 21/12/2026: sales or an explanation, previous-year information and movements, a status for every document with follow-up or reason, preliminary findings, count arrangements the job needs, proposed work and three dates, readiness, matters for the reviewer. Not every document has to be received. Only the person in charge submits.
- **Manager review is mandatory.** The client's primary or joint Manager records acceptance, independence, evidence reference, materiality, risk response, technical review and readiness, and may mark documents needed before work starts. Return needs a reason and makes a new version for the person in charge. Send locks the reviewed version.
- **Partner decision.** Only a signing Partner approves, returns to the Manager, or hands approval of that one reviewed version to one named Manager. Delegation is not approval and lapses if the version is returned. Approval needs the Partner to tick that the mandatory checklist and commencement blockers are confirmed, and is refused while acceptance or independence is unresolved, readiness is Blocked, Partner consultation is asked for, or a document the Manager marked is not in.
- **One transition to Ready.** Approval and the move to Ready are saved together or not at all. The generic stage form and server action cannot leave Pre-audit, including for the Master Admin. Two people approving at once give exactly one result.
- **Right people for the job.** The person in charge and assistants come from the team written down for that job's period, not the company's latest team. Retained access to a company confers no role here. Changing the team from a job page moves that job's period to the new team; other unfinished periods keep theirs. A bulk reassignment with "older jobs move too" hands them over. Role, active status, lock and last day are read from the database at every action.
- Not built yet: Home, Calendar, Monitor, workload and notification connections for Pre-Audit status, Away warnings, fees on the Manager and Partner pages, non-retrospective review of jobs already at Pre-audit.

## Pre-Audit connections, early Form C, Monitor service filters (built on branch, 21/12/2026)

- **Next actor.** Home, Monitor, Workload and the dashboard read the Pre-Audit state: preparers while a draft, the client's Managers once submitted, the signing Partners or the one named Manager once sent. One notice per person; notices carry the exact period label.
- **Concurrency.** Each Pre-Audit section and the Manager review carry a server-written stamp. A save from an out-of-date copy of the same section is refused; other sections still save.
- **Source change.** Sending to the Partner records a fingerprint (period dates, latest sales revision, period team, document count, counts). Approval is refused if it changed; the Partner returns it to the Manager.
- **Calendar.** Proposed Pre-Audit dates and the approved plan are separate event kinds, shown only to people on the job.
- **Away.** A note on the Pre-Audit page when the person in charge or the named delegate is away (current or coming). Nothing is reassigned.
- **Early Form C.** Optional, manual, only while the audit is in Final review, by the client's Managers, the person in charge or assigned staff. It opens the same Form C job as the automatic opening, once. `TaxJob.earlyDraftAt` marks it. Moves out of Manager review, Partner review, Finalisation and Client OK need a current reconciliation. The reconciliation is a recorded confirmation with a fingerprint of: audit finality, audit sent-back count, period dates, latest sales revision. A change makes it out of date. A Form C opened the usual way has no gate.
- **Monitor.** Service (All, Audit, Tax, Secretarial), period, audit stage, Pre-Audit state, tax form, secretarial status; Partner names; calculated engagement status per company (Completed, Outstanding, Not applicable, Not recorded); each company counted once.
- **Not changed.** Statutory due-date calculations, professional gates, the Pre-Audit approval route, CP204 and Form E creation.
- **Open questions for the owner.** CP204/CP204A dates for a short or long basis period; whether CP204B is needed; whether a recorded reconciliation step is wanted for Enterprise and sole proprietors.

## CP204, CP204B and basis period (corrected 21/12/2026)

- **CP204 deadline.** 31 days before the first day of the basis period. LHDN's published examples: start 01/01/2023 gives 01/12/2022; 01/03/2023 gives 29/01/2023; 01/07/2023 gives 31/05/2023; 01/10/2023 gives 31/08/2023. These are regression tests. The old calculation was one day later. Dates already stored on existing jobs are not rewritten.
- **CP204B.** Tracked as its own job. Due 30 days before the relevant closing date, counted as for CP204, which is 31 days before the closing date (PR 6/2021 paragraphs 5.1.1 and 5.1.2 as given by the owner; examples 6 and 7: 30/09/2021 gives 30/08/2021; 31/03/2021 gives 28/02/2021). For a shortened period use the new closing date; for an extended period use the original closing date. No amounts are stored.
- **Revision months.** 6th, 9th and 11th month, counted from the basis period start.
- **Exceptional periods.** A short, long or combined period is flagged. The client's Manager, a Partner or the Master Admin confirms it with a note, and may record the actual basis period start and end and the YA (PR 8/2014 example 6: 01/03/2014 to 31/12/2015 is one 22-month basis period for YA 2015). The system decides no tax treatment and creates no other return. CP204 follows the confirmed start unless a date was changed by hand.
- **Form B closing workflow.** Printing, billing and despatch now apply to Individual as well as Enterprise Form B jobs. Enterprise and Individual Form B needs the preparer's reconciliation tick when handing over for Manager review.
- **Monitor.** An obligation reads Completed only if a job exists for the latest financial period that has ended; otherwise Not recorded. Several filters must be met by the same job.

## Job Planning & Allocation, stage A (built on branch, 21/12/2026)

- One menu item, three tabs: **Job Planning** (the former Open jobs page: bulk assignment, manual opening, Undo), **Current Allocation** (the former Job Allocation Listing) and **Staff Capacity** (new, read-only).
- Staff Capacity shows, per person: companies as person in charge, assistant and Manager (active, dormant, investment holding), open audit jobs, backlog and confirmed Away dates. Sales and agreed Audit and Tax fees show only to roles that may list fees. It never shows salary, rates, commission or payment status.
- **Investment holding** is an optional Yes / No / Not recorded field on the company. It is separate from Active or Dormant; a company can be both dormant and investment holding.
- Automatic rollover (approved in principle): uses an authorised saved plan, or the eligible team effective for that period. It never overwrites a historical team and never moves unfinished jobs silently. It stays off until separately approved. Not built yet.

### Stage A corrections (21/12/2026)

- Sidebar item: **Job Planning**. Page heading: **Job Planning & Allocation**.
- Partners may open Job Planning for the whole firm, read-only. Only the company's Manager opens jobs or assigns staff.
- Staff Capacity and Current Allocation show each job under the team recorded for its financial period. Audit and tax are counted separately.
- **Backlog**: unfinished work for a period older than the company's latest ended period. **Overdue**: past its due date (tax due date; audited accounts lodgement after any SSM extension). **Not yet opened**: jobs that should be open now. Each is its own count.
- **Handover**: staff serving notice keep their existing work until their last day. Work due after that day, and the standing team for future periods, are flagged to the company's Manager and Partner. The system never picks a replacement.
- **Away**: a warning only; never a reason to move work. The reason is shown only to the person, the Manager grades, Partners and the Master Admin.
- Rollover rules (approved; to be built as preview only): use the authorised saved plan for the period; if there is none, carry forward the eligible standing team without asking the Manager to approve an unchanged portfolio. Never overwrite a historical team, move unfinished jobs silently, or assign work to inactive or resigned staff. Missing or unsuitable assignments stay visible to the Manager and Partner.

## Stage 1 final integration (21/12/2026)

- **Who may act on a job** is now decided per job. People kept on for an older unfinished period may work only on that period's jobs (audit, tax, timesheet, notes). Jobs without a period (Form E, CP204B, calendar-year forms) belong to the standing team. Managers and Partners keep their company-level rights. Viewing the company is unchanged.
- **Monitor**:
  - MBRS counts every audit job, finished or open.
  - Form B, BE, P and TF have their own line, judged against the latest ended period.
  - A filed Form C is complete; MITRS is then the outstanding step.
  - A period filter follows the chosen service.
- **Open jobs**: a return counts as opened only for its exact period end, so a second period ending in the same calendar year is listed.

### Multi-period access (21/12/2026)

- A person still named on several older unfinished periods keeps all of them, and gains nothing on a newer period.
- Rights on an older job end when that job's period is finished. For tax, that means despatch recorded or marked not needed, not only Done. Company viewing ends when the last one finishes.
- Older jobs move to a new team only when the company's Manager or Partner chooses to, and the move is recorded. Opening a job or a Form C never re-records an older period's team.
- Monitor urgency counts every older open period (red once past its due date). MBRS and MITRS still owed after filing are shown under "After filing".

## Job Planning foundation (built on branch, 21/12/2026)

- **Saved plan** per company and period (`JobPlan`): the person in charge and assisting staff the company's Manager plans for its next period, with an optional note. Append-only: each save is a new version, the newest not withdrawn is the plan. It changes no live team, job or access.
- **Rollover preview** (Job Planning tab, "Next-period plans"): shows, per company, the team now and what the next period would take. No plan means the standing team is carried forward, with no approval step. Leavers and inactive staff are left out and flagged, never replaced by the system. Away is a warning. Older unfinished periods and recorded teams are not touched.
- **Automatic rollover is not built and is off.** It needs separate approval to activate.
- Shared Audit and Tax team only. Separate Audit and Tax teams are not built yet.

### Job Planning corrections (built on branch, 21/12/2026)

- **Three separate groups** in the plans view: Future planning (year ends from today up to the planning horizon), Current: not yet opened (ended in the last 12 months) and Older unopened, review only (12 to 36 months back). Nothing is invented before the incorporation date, or before the earliest recorded period when that date is unknown. A saved plan never disappears when the calendar year changes; it moves with its period. A company with no Audit or Tax service has nothing expected. A changed year end keeps recorded periods.
- **Planning horizon**: 18 months by default (Settings, Job Planning, 1 to 36). Year-end and status filters, 25 per page. Plans can be saved for Future and Current periods only. Older unopened periods stay review only, with no speculative opening.
- **Actual versus planned capacity**: Staff Capacity shows planned work for the horizon beside current work, counting each company once per person and showing how much comes from saved plans. Roles that may see plans only. No salary, rate, commission or payment figures.
- **Stale and concurrent saves**: each save carries the plan version the screen showed. The company is locked while saving. A second simultaneous save, or a save over a plan changed or withdrawn meanwhile, is refused with a clear message. Only the newest plan can be withdrawn, once.
- **Withdrawal wording**: says whether an earlier plan (author and date) or the standing team becomes effective.
- **Server checks on every save and withdrawal**: the actor is re-read from the database (active, Manager role, the company's Manager), the company must still be eligible, and the chosen people must be active, not leaving, and of a suitable role. A client made inactive after planning moves to an "unusable plans" list.
- **Before any future activation** `revalidateForActivation` repeats these checks, plus: the period is still expected and has no recorded team, and the author is still the company's active Manager. Nothing calls it yet. Automatic rollover remains off.
- **Backup and restore** now count and verify saved job plans, period team records and team assignments.

### Job Planning: integration improvements and automatic rollover, sandbox (built on branch, 21/12/2026)

- **Opened** now means the service-specific job exists for the financial period: the audit for an audited company, the main tax return otherwise, matched on the period's year end. A team record alone no longer hides a period; a recorded team with no job is flagged and never overwritten.
- **Historical exceptions**: a known unopened period (a recorded financial period, or one a plan names) stays listed after the 36-month display window, review only. Nothing is invented for years no record shows.
- **Withdrawal** shows the replacement team (an earlier plan or the standing team), names the people, repeats the eligibility checks, and is refused if what would take over has changed since the page was opened. Capacity shows confirmed planned work separately from work that still needs a decision.
- **Plan lifecycle**: Draft (never used; holds the period), Ready (rollover may use it), Activated (used to open the period). Versions are kept. Only the company's Manager changes status.
- **Automatic rollover (sandbox)**: OFF unless the Master Admin sets a start date in Settings. Per company, year end and service, one transaction: lock the company, re-check eligibility, service, period identity, staff, Manager and plan, open the job through the normal manual-opening code, record the team, mark the plan activated, write the ledger. Held periods are listed with the reason and never given to a replacement the system picks. Only year ends on or after the start date, and not older than 12 months, are considered. A Manager can switch automatic opening off for one year end.
- **Durable ledger and recovery**: one row per company, year end and service. One run at a time (lease). A run interrupted by a restart is marked abandoned and the next run carries on without doing anything twice. A period the ledger shows as opened is not reopened if a Manager later removes the job.
- Nothing schedules a run. The Master Admin "Run now" button appears only when a start date is set. Production activation needs separate approval.

## Final integration round (21/12/2026)
- Rollover switch-off verified: a switch-off during an active run stops further openings; resumes only when switched on again. Rollover remains OFF; sandbox only.
- Added: resignation handover, monthly overtime check, Partner Monitor company year-end filter, clean fictional sandbox seed.
- Not built (awaiting decision): Audit Job interface design, optional separate Audit/Tax teams, administrative overtime category.

## Approved refinements completed (21/12/2026)
- **Optional separate Audit and Tax teams (PL-06).** Shared team stays the default. A Partner or the Master Admin can set a separate Audit or Tax team for one company from Client Details (Audit and Tax teams card), with an effective date and a reason; earlier jobs keep the team recorded on them; returning to the shared team is also recorded. A job reads the team in force on its period's first day. No new signing right comes from it. Job actions, who sees the company, Staff Capacity and the Monitor follow the service team. History is kept and audit-logged.
- **Administrative overtime.** New timesheet category "Admin overtime (no client)" for staff who already have the administrative timesheet category. No client, never billed, outside client time cost. Existing timesheet access restrictions unchanged.
- **Overtime claim revision controls.** An identical re-check is refused; a revised check needs a reason and keeps the earlier checks; a claim reference cannot be reused for another month; concurrent checks are serialised.
- **Selective resignation handover.** The Manager ticks exactly what moves: the standing team, individual unfinished jobs, individual future plans. All or nothing; the replacement is always chosen by the Manager.
- **Manual opening meets Ready plans.** Opening a period with a Ready plan uses the plan's team (after the usual eligibility check) unless the Manager chooses one, and marks the plan used in the same transaction. A draft plan is never used.
- **Partner Monitor year-end filter** now uses the actual financial periods of open jobs.
- **Sandbox scheduler.** The daily task calls automatic rollover. It does nothing unless the Master Admin sets a start date (off by default).
- **Information-exposure fix found in the consolidated test.** The Resignation handover page (who is on notice, their last days) was open to Junior, Senior, Account Assistant and Audit Admin Assistant. It is now limited to Managers, Partners and the Master Admin, and the link is hidden for other roles.
- **Final regression (21/12/2026):** ESLint and type check clean; 453 unit tests and 383 database tests pass; build clean; a fresh database built from the migrations shows no drift. Unit tests for client visibility and timesheet categories were updated for the approved service-team and admin-overtime changes.

## Pilot Feedback Centre (sandbox trial only)
- Off by default. The Master Admin switches pilot mode on at `/pilot-feedback` and may name read-only reviewers. While on, every page shows "Give Feedback".
- Captures tester ID, role, page (identifiers removed), date/time and build; category, impact, what happened, expected result and ease of use (1 to 5). The same form sent twice is stored once.
- Management (Partners, Master Admin) see all feedback, the summary, filters and a private CSV, and may set status (Open, Under review, Resolved, Retested) with a note and fix reference. Named reviewers read and export only. Everyone else sees only their own.
- One additive table (`PilotFeedback`) and one settings row. No business record, permission or historical data is changed. Nothing is sent outside the system. Feedback text is not written to the audit log.
- Switch it off before live use. Tests: 8 database tests and 17 browser checks pass in the sandbox.

## Final acceptance round (21/12/2026)
- Job pages (audit and tax) now show and check the separate Audit or Tax team in force, matching the actions behind them. The bulk Assign bar no longer sits under the sidebar on 1280px screens.
- Sandbox now holds about 610 fictional companies. Single-user pages load in under 0.5 s. A realistic 50-user read pattern (think time 4 to 12 s, 1,200 requests) gave median 0.4 s, p95 1.8 s, no errors. A harsher pattern (no think time) gave p95 11.8 s on a 4-core shared test machine. Writes and the real server are not yet tested.
- Final regression: ESLint and type check clean; 453 unit and 392 database tests pass; build clean; fresh-database migration check shows no difference.

## Pilot preparation (22/12/2026)
- **Audit Job** page now has seven sections (Overview, Pre-Audit, Documents & counts, Progress & queries, Timesheet, Tax & closing, History). The next action (Move stage or Printing and billing) is always at the top. Same forms and permissions; links such as "Documents received" open the right section.
- **Partner Monitor** has Financial year and Year-end quarter filters beside the existing month and exact-period filters. They use the actual period ends of open jobs. Completed and not-yet-opened periods are not yet part of the match (open item).
- **Timesheet** form shows Activity first, then Job, then Hours.
- **Give Feedback** now sits in the header. Notification pop-ups show top-right below the header.
- `scripts/pilot-accounts.seed.ts` prepares the 10 pilot accounts on a sandbox database; passwords are written to a private file, not the repository. `docs/runbook-50-user-test.md` lists the 50-user test steps.

## Partner Monitor period connections (22/12/2026)
- Monitor filters now read every audit and tax job of a company (open, finished or archived) and the periods that have ended with no job opened, each by its own financial period. Year, quarter, month, exact date, stage, form and secretarial filters all use that period, not the standing year end.
- New stage choices: Completed (archived) and Not opened. Selecting an exact period shows that period's own status lines (Audit, MBRS, Form C, MITRS) in the Obligations box.
- Header counts of audit periods and tax obligations still count open work only, so nothing is counted twice.
- Secretarial Jobs listing names each job by its period ("FY 2025 (year end 30/06/2025)") when a company has two periods ending in the same year.
- MBRS rule unchanged: the report and XBRL acknowledgement is recorded first; Form C filing is not a hard prerequisite (matches PA-08 and the approved workflow note).
- 10-user read and write test (sandbox): timesheet entries and notes on one shared job, counts in the database matched what the screens saved, no duplicates.

## Staff trial preparation (22/12/2026)
- Trial logins follow the staff checklist pack (T01 to T10, `pilot.<role>@walk.test`). The trial Master Admin is `trial.master@walk.test`. Every password is random and written to a private file outside the repository.
- Controlled extra accounts (`ctl.*`): Senior B, Account Assistant, Senior Manager, Assistant Manager, Partner Two (separate Tax team), Secretarial Assistant, spare Junior, away Junior, resigned Senior (works to 31/01/2027), locked Junior (stays locked), switched-off Junior, former Secretarial (switched off). Resigned, locked and switched-off states are kept so those scenarios still work.
- `scripts/pilot-fixtures.seed.ts` adds named fictional records for the checklist groups A, T, P, F, S and X. `scripts/pilot-accounts.seed.ts` sets the logins and passwords.
- Partner "own portfolio" in the Portfolio monitor now includes companies where the Partner is the Partner of a separate Audit or Tax team (it used to miss them). Same rule as Managers and staff already had.
- Secretarial Jobs lists each period by exact year end; MBRS still needs the report and XBRL acknowledgement first and has no Form C gate (approved wording is a normal sequence, not a hard dependency).
- Ten-people test: `scripts/load/mixed-10-users.cjs`, `scripts/load/integrity-check.sql`, `docs/windows-10-user-test-guide.md`.
- Findings: Admin and Audit Admin Assistant roles keep no timesheet (existing rule). The slow first page after a burst of sign-ins is the password check (about 0.35 s of the single server core per sign-in), not the Home page.

## 22/12/2026 Trial readiness round 3
- Added fixture P08M (Partner Two is the audit Partner; Partner One can watch only) for T01.08.
- Load script now reports the sign-in burst separately from daily work. Container, 10 users, 3 rounds: sign-in median 4.1 s; daily reads p95 0.86 s; 21/21 timesheet and 27/27 note saves seen; 0 errors.
- Backup and restore of the trial database checked (pg_dump then pg_restore; 13 table counts identical).
- Real Chrome 158: pop-up button offered at default permission; with permission granted the in-page toast and the app's native test pop-up work. The Chrome Allow prompt (B111) still needs one human click.
- No application code, schema or permission change.

## 22/12/2026 Trial round 4: Joint Manager Accept/Decline and display refinements
Approved scope only. No change to who may open jobs, Partner approval, rollover (stays off) or any live data.
- Open job (single company page): a joint Manager (not the primary Manager) sees the existing team read-only and chooses **Accept and open jobs** or **Decline**. Decline needs a reason of at least 10 characters, opens no job, removes nobody, moves no staff, cancels no work and leaves plans alone. It writes an audit entry (JOINT_MANAGER_DECLINED) and tells the company's Partner(s) and primary Manager (every active Partner if none is named). Accept opens the year with the existing job code (company lock and unique period key prevent duplicates) and writes JOINT_MANAGER_ACCEPTED. The server decides who is a joint Manager; the form cannot claim it.
- Group opening skips a company where the person is only a joint Manager (open it from the company page to Accept or Decline).
- The company page for opening jobs now loads the joint Managers, so a current joint Manager is shown the form (before, only the primary Manager was).
- Migration `20270228000000_joint_manager_declined`: one new value `JOINT_MANAGER_DECLINED` in the NotificationKind list. Additive. Checked on a fresh database and on a copy of the populated sandbox (610 companies, 2,418 notifications): all rows kept, no drift.
- Home greeting shows the full name. Master Listing table uses the full page height.
- Secretarial roles may filter the Master Listing by Manager and PIC. Partner, payment and Sourced-by filters stay hidden. The list already shows the Sourced-by name (the Manager in most cases), so the filter adds no new information.
- Not built (needs approval and a scheduled job): the 2-working-day reminder.

### Latest approved access rule (22/12/2026, supersedes earlier contradictory notes)
Secretarial and Secretarial Assistant may view the Payment status and Sourced-by columns on the Master Listing, read-only, and may filter by Manager and PIC. No other editing permission is widened and no financial amount is shown to them.

## 23/12/2026
- Fixed: Timesheet and Give Feedback crashed when the app was opened over http on the office network. No database or permission change.

## 26/12/2026 Trial feedback: quick fixes (approved)
- Entity label "Enterprise" is now "Sole proprietorship" (wording only; stored value unchanged).
- Annual sales form closes after a successful save; the button then reads "Add another period".
- Firm rule approved: Partnership tax jobs skip Partner Review, as sole proprietorship and Individual already do. Sdn Bhd and PLT are unchanged. A Partnership job already at Partner Review still needs the Partner to move it.

## 26/12/2026 Trial feedback: Partner comments (during trial)
- Pre-Audit Manager review: evidence reference, materiality, risk response and reviewer note are folded under "Audit file details". Still recorded and required; the fold opens while one of the first three is empty and editable.
- Home: an overdue or nearly due Pre-Audit line now says who acts next, naming the person in charge for a draft.

## 26/12/2026 "No review points" and extension request heading (approved)
- Audit jobs: at Manager review and Partner review, ticking "No review points" replaces the typed note. It is recorded as the review note with the reviewer and time. Tax job reviews are unchanged.
- Home: a Partner sees pending Pre-Audit extension requests under their own heading (deadline, date asked for, request number, reason, link to decide). Such a job is not repeated under "waiting on you" unless its Pre-Audit also waits for approval.

## 26/12/2026 "No review points" on tax reviews (approved)
- Tax jobs at Manager review and Partner review now offer the same tick as audit jobs. This replaces the earlier note that tax reviews were unchanged.

## 26/12/2026 Consolidated refinements, first batch (on a22cd38)
- Pre-Audit: summary at the top (annual sales by existing permission, six marked account items, deadline, SSM accounts and Form C due dates, display only). Manager marked checklist added as optional fields on the Documents screen; it blocks nothing and stores no tax amounts.
- A job at Pre-audit with no Pre-Audit form now waits on the team, not the Partner.
- Status check: no application path moves an audit past Pre-audit without approval; the reported cases are seeded test data.

## 26/12/2026 "Sourced by" may be Not recorded (approved, sandbox)
- Migration 20270301000000_sourced_by_optional drops NOT NULL on Client.ownerId. Existing values unchanged. Editing authority unchanged. An empty value gives nobody extra access.
- Not applied to the Windows trial database: needs separate approval.

## 26/12/2026 Several documents in one save (audit jobs)
- Tick the usual documents, optionally one acknowledgement/ABOT reference (kept in the entry name, no new column). Same permission as before; all saved together or none. Tax jobs unchanged.

## 26/12/2026 Request update on a Pre-Audit
- On the job (Pre-Audit section) the client Partner, a signing partner or its Manager can ask the person in charge why it has not moved. Once a day per job; in the audit log; no stage or approval change; nothing automatic. Answers go in internal notes.

## 26/12/2026 Portfolio monitor filters and counts
- Financial year, period and person in charge stay in view; other filters are under "More filters" with a count of those on, plus "Clear filters". Counts are larger; overdue is marked by colour, shape and word.

## 26/12/2026 Partner Home checklist
- Partners only: four large counts, then queues in order: Pre-Audit approvals, extension requests, Partner review, overdue, other work, over budget. A line disappears once the action is saved. Replaces "Your plan for today" and "Everything waiting on you" for Partners; alerts, despatch and budget folds stay. Other roles unchanged.

## 26/12/2026 Jobs: summary for the Partner
- Partners only, above the board: group by Manager or by company year end. Open, not started, stuck (same rule as the monitor), Pre-Audit overdue and backlog; each figure opens those jobs. Board and permissions unchanged.

## 28/12/2026 Home page after Partner feedback
- Owner instructions: over budget is not a Home reminder (details stay folded and in Budget and billing); backlog-year Pre-Audit is not an alert on Home, and the Partner is not copied on its overdue reminder; Audit Administrative and the assistant get a CP204 follow-up list (submissions due within 30 days or late, and open revision questions); the Partner sees CP204 totals only; every role gets the same checklist layout.
- No change to CP204 dates, approvals, permissions or database.

## 28/12/2026 One Home structure and one meaning for overdue
- Home order for every role: Today's priorities, Rest of this week, Urgent outstanding, Backlog accounts, Upcoming and undated work, Waiting for others, Budget summary (leadership only). The last four are folded.
- Overdue = past a statutory date (tax due date including extensions, MITRS, audited accounts lodgement after any SSM extension, unopened job past its due date). Never folded away, whatever the year.
- Pre-Audit late = the firm's own deadline. Backlog = an older year still unfinished, overdue only if past its date. Job not opened = no job yet. Same words on Home, Portfolio monitor, Jobs, Staff Capacity and Job Planning.
- An audit with the MBRS submission date recorded is no longer counted as lodgement overdue.
- CP204, CP204A and CP204B follow-up: Audit Administrative and Assistant line by line; Managers and Partners an overview. No dates, reminders, permissions or approvals changed.

## 28/12/2026 Historical lodgement and verification
- A company page records accounts lodged with SSM before Ghee Space: financial period, date lodged, SSM acknowledgement reference, where the evidence is kept, recorded by and when. The same people who record the MBRS date; no approval step. One record per period; corrections and withdrawals need a reason and are kept in the history and audit log.
- It changes no audit stage, approval, XBRL, acknowledgement, billing, Form C or MITRS.
- Audit completion no longer hides lodgement. Past the date with nothing recorded: "Overdue" when the latest year's audit is not yet signed; "Lodgement not recorded: verify" when the audit is at Finalisation or later, or the year is older. Both stay visible on Home and Portfolio monitor.

## 28/12/2026 Job Planning & Allocation: page fit and company type
- Job Planning uses the same full width as the other tabs. Current Allocation job tables sit under the person's name and wrap, so they fit a 1366-wide screen.
- Current Allocation can show All companies, Sdn Bhd, or Sole proprietor, partnership & association (one button). Individuals and PLT appear under All companies. Sales and fee totals are not filtered.
- Staff Capacity has the same company type buttons. Under a type, counts cover that type only; planned work and fees are hidden (they are per person across all companies); the attention list still covers every company.
- Staff Capacity counts tax audit / investigation jobs in their own column (an "Other tax service" whose name says tax audit, investigation, audit cukai or siasatan). Name the job that way for it to count. Backlog and Overdue still include them.
- Tax jobs: "Tax paid" is asked for only once the return is submitted (or a date is already there), and the column appears only when finished jobs are shown. Nothing recorded is changed.
- Home "Urgent outstanding" is grouped on every role: Audit; Tax; Sole proprietor, partnership & association (their audit and tax together); Tax audit & others ("Other tax service"). One group is open at a time with every count on show; your turn first, then oldest date. No deadline or rule changed.
