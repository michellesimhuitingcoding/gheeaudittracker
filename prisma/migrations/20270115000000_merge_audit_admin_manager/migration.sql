-- Audit Admin Manager and Audit Administrative are one role.
UPDATE "Staff" SET "role" = 'AUDIT_ADMINISTRATIVE' WHERE "role" = 'AUDIT_ADMIN_MANAGER';
