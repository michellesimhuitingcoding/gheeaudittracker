-- Final review and Finalisation are now one stage. Audit jobs already at Finalisation were finished
-- before the printing, bill and despatch steps existed, so they are marked as completed: moved to the
-- last stage with the date of their last stage change as the despatch date. Their history is kept.
UPDATE "AuditJob" AS job
SET "stage" = 'DESPATCH',
    "despatchedAt" = COALESCE(
      (SELECT MAX(change."at")::date FROM "AuditStageChange" AS change WHERE change."jobId" = job."id"),
      job."createdAt"::date
    )
WHERE job."stage" = 'FINALISATION';
