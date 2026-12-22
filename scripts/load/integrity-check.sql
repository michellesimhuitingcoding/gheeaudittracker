-- Run after mixed-10-users.cjs, in psql or pgAdmin, against the TRIAL database only.
-- 1. Duplicate saves: every row here is a problem (the same label saved twice by the same person).
select s.email, t.note, count(*) as times_saved
from "TimesheetEntry" t join "Staff" s on s.id = t."staffId"
where t.note like 'load %' group by 1, 2 having count(*) > 1;
select body, count(*) as times_saved from "InternalNote" where body like 'load note %' group by 1 having count(*) > 1;
-- 2. How many saves the run left behind (compare with the "saved and seen" figures the script printed).
select count(*) as timesheet_saves from "TimesheetEntry" where note like 'load %';
select count(*) as note_saves from "InternalNote" where body like 'load note %';
-- 3. Rollover must still be off: both numbers must be 0.
select count(*) as rollover_runs from "RolloverRun";
select count(*) as rollover_items from "RolloverItem";
