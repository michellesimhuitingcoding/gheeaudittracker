-- Despatch is no longer chased by notice; the job carries a remark instead. Close the notices still open.
UPDATE "Notification" SET "closedAt" = now() WHERE "kind" = 'DESPATCH_CHECK' AND "closedAt" IS NULL;
