-- Printing and billing are now done together at one stage (PRINTING), in either order. A job that was
-- waiting at the old BILL stage has already been printed, so it goes back to PRINTING with its print date
-- kept and only the billing left to do. The BILL value stays in the enum for old history rows.
UPDATE "AuditJob" SET "stage" = 'PRINTING' WHERE "stage" = 'BILL';
UPDATE "TaxJob" SET "stage" = 'PRINTING' WHERE "stage" = 'BILL';
