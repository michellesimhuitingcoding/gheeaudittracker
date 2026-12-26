-- "Sourced by" may be left as Not recorded at intake (approved 26/12/2026). Existing values are not touched.
-- To undo: give every company without one a value, then SET NOT NULL again.
ALTER TABLE "Client" ALTER COLUMN "ownerId" DROP NOT NULL;
