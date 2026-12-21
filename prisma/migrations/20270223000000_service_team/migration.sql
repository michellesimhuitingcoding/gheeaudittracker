-- CreateTable
CREATE TABLE "ServiceTeam" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "service" "Service" NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "separate" BOOLEAN NOT NULL DEFAULT true,
    "partnerId" TEXT,
    "managerId" TEXT,
    "jointManagerIds" TEXT[],
    "seniorId" TEXT,
    "assignedStaffIds" TEXT[],
    "reason" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedById" TEXT NOT NULL,

    CONSTRAINT "ServiceTeam_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ServiceTeam_clientId_service_effectiveFrom_idx" ON "ServiceTeam"("clientId", "service", "effectiveFrom");

-- AddForeignKey
ALTER TABLE "ServiceTeam" ADD CONSTRAINT "ServiceTeam_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
