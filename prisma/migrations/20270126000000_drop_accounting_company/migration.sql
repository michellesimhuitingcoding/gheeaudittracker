-- Bookkeeping is outsourced and keeps no timesheet, so the company on a timesheet entry is not needed.
ALTER TABLE "TimesheetEntry" DROP CONSTRAINT "TimesheetEntry_clientId_fkey";
DROP INDEX "TimesheetEntry_clientId_idx";
ALTER TABLE "TimesheetEntry" DROP COLUMN "clientId";
