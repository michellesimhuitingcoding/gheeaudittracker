-- No Secretarial Assistant is appointed per company any more; the firm doing the secretarial work is recorded instead.
ALTER TABLE "Client" DROP CONSTRAINT IF EXISTS "Client_secretarialAssistantId_fkey";
DROP INDEX IF EXISTS "Client_secretarialAssistantId_idx";
ALTER TABLE "Client" DROP COLUMN IF EXISTS "secretarialAssistantId";
ALTER TABLE "Client" ADD COLUMN "secretarialFirm" TEXT;

ALTER TYPE "NotificationKind" ADD VALUE IF NOT EXISTS 'REPORT_ACKNOWLEDGED';
