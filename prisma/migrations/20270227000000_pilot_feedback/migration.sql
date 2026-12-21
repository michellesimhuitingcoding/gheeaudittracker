-- Pilot Feedback Centre: one additive table, no links to business records.
CREATE TABLE "PilotFeedback" (
    "id" TEXT NOT NULL,
    "clientKey" TEXT NOT NULL,
    "staffRowId" TEXT NOT NULL,
    "testerId" TEXT NOT NULL,
    "testerName" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "page" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "buildVersion" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "impact" TEXT NOT NULL,
    "whatHappened" TEXT NOT NULL,
    "expected" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolutionNote" TEXT,
    "fixReference" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PilotFeedback_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PilotFeedback_clientKey_key" ON "PilotFeedback"("clientKey");
CREATE INDEX "PilotFeedback_staffRowId_createdAt_idx" ON "PilotFeedback"("staffRowId", "createdAt");
CREATE INDEX "PilotFeedback_status_idx" ON "PilotFeedback"("status");
CREATE INDEX "PilotFeedback_module_idx" ON "PilotFeedback"("module");
