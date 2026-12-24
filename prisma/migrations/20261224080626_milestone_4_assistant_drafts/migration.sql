-- CreateTable
CREATE TABLE "AssistantDraft" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "intent" TEXT NOT NULL,
    "actionKind" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'hi',
    "sourceMessage" TEXT NOT NULL,
    "summaryText" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "idempotencyKey" TEXT NOT NULL,
    "resultEntityType" TEXT,
    "resultEntityId" TEXT,
    "resultMessage" TEXT,
    "confirmedAt" DATETIME,
    "cancelledAt" DATETIME,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AssistantDraft_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "AssistantDraft_shopId_status_createdAt_idx" ON "AssistantDraft"("shopId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "AssistantDraft_shopId_createdByUserId_idx" ON "AssistantDraft"("shopId", "createdByUserId");

-- CreateIndex
CREATE UNIQUE INDEX "AssistantDraft_shopId_idempotencyKey_key" ON "AssistantDraft"("shopId", "idempotencyKey");
