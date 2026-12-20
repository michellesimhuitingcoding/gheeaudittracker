-- Joint Managers: a company can have joint Managers beside its primary Manager. Additive; nothing existing changes.
-- CreateTable
CREATE TABLE "ClientJointManager" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE,
    "reason" TEXT NOT NULL,
    "addedById" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedById" TEXT,
    "endReason" TEXT,

    CONSTRAINT "ClientJointManager_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClientJointManager_staffId_endsOn_idx" ON "ClientJointManager"("staffId", "endsOn");

-- CreateIndex
CREATE INDEX "ClientJointManager_clientId_endsOn_idx" ON "ClientJointManager"("clientId", "endsOn");

-- CreateIndex
CREATE INDEX "ClientJointManager_clientId_staffId_idx" ON "ClientJointManager"("clientId", "staffId");

-- AddForeignKey
ALTER TABLE "ClientJointManager" ADD CONSTRAINT "ClientJointManager_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientJointManager" ADD CONSTRAINT "ClientJointManager_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientJointManager" ADD CONSTRAINT "ClientJointManager_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientJointManager" ADD CONSTRAINT "ClientJointManager_endedById_fkey" FOREIGN KEY ("endedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

