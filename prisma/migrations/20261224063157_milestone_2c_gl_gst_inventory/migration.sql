-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "subType" TEXT NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Account_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "JournalEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "entryNumber" TEXT NOT NULL,
    "entryDate" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'POSTED',
    "reversedEntryId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "JournalEntry_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "JournalEntry_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "JournalLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "journalEntryId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "debitPaise" BIGINT NOT NULL DEFAULT 0,
    "creditPaise" BIGINT NOT NULL DEFAULT 0,
    "narration" TEXT,
    CONSTRAINT "JournalLine_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "JournalLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "InventoryLot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT,
    "batchNumber" TEXT,
    "expiryDate" DATETIME,
    "unitCostPaise" BIGINT NOT NULL,
    "initialQtyMilli" BIGINT NOT NULL,
    "remainingQtyMilli" BIGINT NOT NULL,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InventoryLot_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "InventoryLot_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT,
    "journalEntryId" TEXT,
    "qtyMilli" BIGINT NOT NULL,
    "unitCostPaise" BIGINT NOT NULL,
    "totalCostPaise" BIGINT NOT NULL,
    "balanceQtyMilli" BIGINT NOT NULL,
    "balanceValPaise" BIGINT NOT NULL,
    "note" TEXT,
    "lotBreakdownJson" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StockMovement_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StockMovement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "StockMovement_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_PartyLedgerEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "partyId" TEXT NOT NULL,
    "journalEntryId" TEXT,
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
    CONSTRAINT "PartyLedgerEntry_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PartyLedgerEntry_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PartyLedgerEntry_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_PartyLedgerEntry" ("createdAt", "createdByUserId", "description", "entryDate", "entryType", "id", "isOpening", "isReversed", "offsetAccountCode", "offsetCreditPaise", "offsetDebitPaise", "partyAccountCode", "partyCreditPaise", "partyDebitPaise", "partyId", "reversedEntryId", "shopId", "voucherNo") SELECT "createdAt", "createdByUserId", "description", "entryDate", "entryType", "id", "isOpening", "isReversed", "offsetAccountCode", "offsetCreditPaise", "offsetDebitPaise", "partyAccountCode", "partyCreditPaise", "partyDebitPaise", "partyId", "reversedEntryId", "shopId", "voucherNo" FROM "PartyLedgerEntry";
DROP TABLE "PartyLedgerEntry";
ALTER TABLE "new_PartyLedgerEntry" RENAME TO "PartyLedgerEntry";
CREATE UNIQUE INDEX "PartyLedgerEntry_reversedEntryId_key" ON "PartyLedgerEntry"("reversedEntryId");
CREATE INDEX "PartyLedgerEntry_shopId_partyId_entryDate_idx" ON "PartyLedgerEntry"("shopId", "partyId", "entryDate");
CREATE INDEX "PartyLedgerEntry_partyId_isOpening_isReversed_idx" ON "PartyLedgerEntry"("partyId", "isOpening", "isReversed");
CREATE INDEX "PartyLedgerEntry_journalEntryId_idx" ON "PartyLedgerEntry"("journalEntryId");
CREATE UNIQUE INDEX "PartyLedgerEntry_shopId_voucherNo_key" ON "PartyLedgerEntry"("shopId", "voucherNo");
CREATE TABLE "new_Product" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "categoryId" TEXT,
    "categoryName" TEXT NOT NULL DEFAULT 'General',
    "name" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "barcode" TEXT,
    "unit" TEXT NOT NULL DEFAULT 'pcs',
    "purchasePricePaise" BIGINT NOT NULL DEFAULT 0,
    "sellingPricePaise" BIGINT NOT NULL,
    "gstRatePercent" INTEGER NOT NULL DEFAULT 0,
    "hsnCode" TEXT,
    "taxInclusive" BOOLEAN NOT NULL DEFAULT true,
    "openingStockMilli" BIGINT NOT NULL DEFAULT 0,
    "currentStockMilli" BIGINT NOT NULL DEFAULT 0,
    "stockValuePaise" BIGINT NOT NULL DEFAULT 0,
    "minStockMilli" BIGINT NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Product_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Product_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ProductCategory" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Product" ("barcode", "categoryId", "categoryName", "createdAt", "currentStockMilli", "gstRatePercent", "hsnCode", "id", "isActive", "minStockMilli", "name", "openingStockMilli", "purchasePricePaise", "sellingPricePaise", "shopId", "sku", "taxInclusive", "unit", "updatedAt") SELECT "barcode", "categoryId", "categoryName", "createdAt", "currentStockMilli", "gstRatePercent", "hsnCode", "id", "isActive", "minStockMilli", "name", "openingStockMilli", "purchasePricePaise", "sellingPricePaise", "shopId", "sku", "taxInclusive", "unit", "updatedAt" FROM "Product";
DROP TABLE "Product";
ALTER TABLE "new_Product" RENAME TO "Product";
CREATE INDEX "Product_shopId_name_idx" ON "Product"("shopId", "name");
CREATE INDEX "Product_shopId_categoryName_idx" ON "Product"("shopId", "categoryName");
CREATE UNIQUE INDEX "Product_shopId_sku_key" ON "Product"("shopId", "sku");
CREATE UNIQUE INDEX "Product_shopId_barcode_key" ON "Product"("shopId", "barcode");
CREATE TABLE "new_Shop" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'Grocery & Kirana',
    "state" TEXT NOT NULL,
    "gstRegistrationType" TEXT NOT NULL DEFAULT 'REGULAR',
    "gstin" TEXT,
    "costingMethod" TEXT NOT NULL DEFAULT 'FIFO',
    "language" TEXT NOT NULL DEFAULT 'hi',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Shop" ("category", "costingMethod", "createdAt", "gstin", "id", "language", "name", "state", "updatedAt") SELECT "category", "costingMethod", "createdAt", "gstin", "id", "language", "name", "state", "updatedAt" FROM "Shop";
DROP TABLE "Shop";
ALTER TABLE "new_Shop" RENAME TO "Shop";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "Account_shopId_idx" ON "Account"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "Account_shopId_code_key" ON "Account"("shopId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_reversedEntryId_key" ON "JournalEntry"("reversedEntryId");

-- CreateIndex
CREATE INDEX "JournalEntry_shopId_entryDate_idx" ON "JournalEntry"("shopId", "entryDate");

-- CreateIndex
CREATE INDEX "JournalEntry_shopId_sourceType_idx" ON "JournalEntry"("shopId", "sourceType");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_shopId_entryNumber_key" ON "JournalEntry"("shopId", "entryNumber");

-- CreateIndex
CREATE INDEX "JournalLine_journalEntryId_idx" ON "JournalLine"("journalEntryId");

-- CreateIndex
CREATE INDEX "JournalLine_accountId_idx" ON "JournalLine"("accountId");

-- CreateIndex
CREATE INDEX "InventoryLot_shopId_productId_receivedAt_idx" ON "InventoryLot"("shopId", "productId", "receivedAt");

-- CreateIndex
CREATE INDEX "StockMovement_shopId_productId_createdAt_idx" ON "StockMovement"("shopId", "productId", "createdAt");

-- CreateIndex
CREATE INDEX "StockMovement_shopId_sourceType_idx" ON "StockMovement"("shopId", "sourceType");

-- CreateIndex
CREATE INDEX "StockMovement_journalEntryId_idx" ON "StockMovement"("journalEntryId");
