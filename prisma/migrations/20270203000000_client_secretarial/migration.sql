-- The Secretarial in charge of a company, and the Secretarial Assistant appointed to help on it.
ALTER TABLE "Client" ADD COLUMN "secretarialId" TEXT;
ALTER TABLE "Client" ADD COLUMN "secretarialAssistantId" TEXT;

CREATE INDEX "Client_secretarialId_idx" ON "Client"("secretarialId");
CREATE INDEX "Client_secretarialAssistantId_idx" ON "Client"("secretarialAssistantId");

ALTER TABLE "Client" ADD CONSTRAINT "Client_secretarialId_fkey" FOREIGN KEY ("secretarialId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Client" ADD CONSTRAINT "Client_secretarialAssistantId_fkey" FOREIGN KEY ("secretarialAssistantId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
