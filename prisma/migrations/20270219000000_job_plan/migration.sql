-- CreateTable
CREATE TABLE "JobPlan" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "periodEnd" DATE NOT NULL,
    "seniorId" TEXT,
    "assignedStaffIds" TEXT[],
    "note" TEXT,
    "authorisedById" TEXT NOT NULL,
    "authorisedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),
    "withdrawnById" TEXT,

    CONSTRAINT "JobPlan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JobPlan_clientId_periodEnd_authorisedAt_idx" ON "JobPlan"("clientId", "periodEnd", "authorisedAt");

-- AddForeignKey
ALTER TABLE "JobPlan" ADD CONSTRAINT "JobPlan_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobPlan" ADD CONSTRAINT "JobPlan_authorisedById_fkey" FOREIGN KEY ("authorisedById") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobPlan" ADD CONSTRAINT "JobPlan_withdrawnById_fkey" FOREIGN KEY ("withdrawnById") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

