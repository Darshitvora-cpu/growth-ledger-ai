-- CreateTable
CREATE TABLE "Party" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "partyType" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "businessName" TEXT,
    "mobile" TEXT,
    "email" TEXT,
    "address" TEXT,
    "state" TEXT,
    "gstin" TEXT,
    "creditLimitPaise" BIGINT NOT NULL DEFAULT 0,
    "paymentTermsDays" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "openingBalancePaise" BIGINT NOT NULL DEFAULT 0,
    "openingBalanceDate" DATETIME,
    "currentBalancePaise" BIGINT NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Party_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PartyLedgerEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "partyId" TEXT NOT NULL,
    "entryType" TEXT NOT NULL,
    "voucherNo" TEXT NOT NULL,
    "entryDate" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "description" TEXT NOT NULL,
    "partyAccountCode" TEXT NOT NULL,
    "offsetAccountCode" TEXT NOT NULL,
    "partyDebitPaise" BIGINT NOT NULL DEFAULT 0,
    "partyCreditPaise" BIGINT NOT NULL DEFAULT 0,
    "offsetDebitPaise" BIGINT NOT NULL DEFAULT 0,
    "offsetCreditPaise" BIGINT NOT NULL DEFAULT 0,
    "isOpening" BOOLEAN NOT NULL DEFAULT false,
    "isReversed" BOOLEAN NOT NULL DEFAULT false,
    "reversedEntryId" TEXT,
    "createdByUserId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PartyLedgerEntry_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PartyLedgerEntry_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Party_shopId_partyType_idx" ON "Party"("shopId", "partyType");

-- CreateIndex
CREATE INDEX "Party_shopId_name_idx" ON "Party"("shopId", "name");

-- CreateIndex
CREATE INDEX "Party_shopId_mobile_idx" ON "Party"("shopId", "mobile");

-- CreateIndex
CREATE UNIQUE INDEX "Party_shopId_gstin_key" ON "Party"("shopId", "gstin");

-- CreateIndex
CREATE INDEX "PartyLedgerEntry_shopId_partyId_entryDate_idx" ON "PartyLedgerEntry"("shopId", "partyId", "entryDate");

-- CreateIndex
CREATE INDEX "PartyLedgerEntry_partyId_isOpening_isReversed_idx" ON "PartyLedgerEntry"("partyId", "isOpening", "isReversed");

-- CreateIndex
CREATE UNIQUE INDEX "PartyLedgerEntry_shopId_voucherNo_key" ON "PartyLedgerEntry"("shopId", "voucherNo");
