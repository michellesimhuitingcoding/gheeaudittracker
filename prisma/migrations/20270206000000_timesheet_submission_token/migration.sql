-- A token per new timesheet entry form, so the same form sent twice saves one entry.
ALTER TABLE "TimesheetEntry" ADD COLUMN "submissionToken" TEXT;

CREATE UNIQUE INDEX "TimesheetEntry_staffId_submissionToken_key" ON "TimesheetEntry"("staffId", "submissionToken");
