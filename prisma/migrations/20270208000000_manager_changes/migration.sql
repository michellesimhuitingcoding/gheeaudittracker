-- Changes of primary Manager: who, when, why, and the team at the time. Additive; nothing existing changes.
-- CreateTable
CREATE TABLE "ClientManagerChange" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "fromId" TEXT,
    "toId" TEXT,
    "effectiveOn" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "changedById" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "team" JSONB NOT NULL,

    CONSTRAINT "ClientManagerChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClientManagerChange_clientId_changedAt_idx" ON "ClientManagerChange"("clientId", "changedAt");

-- AddForeignKey
ALTER TABLE "ClientManagerChange" ADD CONSTRAINT "ClientManagerChange_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientManagerChange" ADD CONSTRAINT "ClientManagerChange_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientManagerChange" ADD CONSTRAINT "ClientManagerChange_toId_fkey" FOREIGN KEY ("toId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientManagerChange" ADD CONSTRAINT "ClientManagerChange_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

