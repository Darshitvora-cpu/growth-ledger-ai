-- CreateTable
CREATE TABLE "PurchaseBill" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "billNumber" TEXT NOT NULL,
    "supplierInvoiceNo" TEXT NOT NULL,
    "billDate" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supplierId" TEXT,
    "supplierName" TEXT NOT NULL,
    "supplierGstin" TEXT,
    "placeOfSupply" TEXT NOT NULL,
    "isInterState" BOOLEAN NOT NULL DEFAULT false,
    "taxablePaise" BIGINT NOT NULL,
    "additionalCostPaise" BIGINT NOT NULL DEFAULT 0,
    "cgstPaise" BIGINT NOT NULL DEFAULT 0,
    "sgstPaise" BIGINT NOT NULL DEFAULT 0,
    "igstPaise" BIGINT NOT NULL DEFAULT 0,
    "totalGstPaise" BIGINT NOT NULL DEFAULT 0,
    "itcRecoverable" BOOLEAN NOT NULL DEFAULT true,
    "grandTotalPaise" BIGINT NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "cashPaidPaise" BIGINT NOT NULL DEFAULT 0,
    "bankPaidPaise" BIGINT NOT NULL DEFAULT 0,
    "payableDuePaise" BIGINT NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'POSTED',
    "journalEntryId" TEXT,
    "reversalJournalEntryId" TEXT,
    "reversalReason" TEXT,
    "replacesBillId" TEXT,
    "replacedByBillId" TEXT,
    "idempotencyKey" TEXT,
    "notes" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PurchaseBill_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PurchaseBill_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Party" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PurchaseBillItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "purchaseBillId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "hsnCode" TEXT,
    "unit" TEXT NOT NULL,
    "qtyMilli" BIGINT NOT NULL,
    "returnedQtyMilli" BIGINT NOT NULL DEFAULT 0,
    "unitCostExGstPaise" BIGINT NOT NULL,
    "gstRatePercent" INTEGER NOT NULL,
    "taxablePaise" BIGINT NOT NULL,
    "cgstPaise" BIGINT NOT NULL DEFAULT 0,
    "sgstPaise" BIGINT NOT NULL DEFAULT 0,
    "igstPaise" BIGINT NOT NULL DEFAULT 0,
    "allocatedAdditionalCostPaise" BIGINT NOT NULL DEFAULT 0,
    "capitalizedCostPaise" BIGINT NOT NULL,
    "landedUnitCostPaise" BIGINT NOT NULL,
    "lineTotalPaise" BIGINT NOT NULL,
    "batchNumber" TEXT,
    "expiryDate" DATETIME,
    "inventoryLotId" TEXT,
    CONSTRAINT "PurchaseBillItem_purchaseBillId_fkey" FOREIGN KEY ("purchaseBillId") REFERENCES "PurchaseBill" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PurchaseBillItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PurchaseReturn" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "returnNumber" TEXT NOT NULL,
    "returnDate" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "purchaseBillId" TEXT NOT NULL,
    "supplierId" TEXT,
    "supplierName" TEXT NOT NULL,
    "taxablePaise" BIGINT NOT NULL,
    "cgstPaise" BIGINT NOT NULL DEFAULT 0,
    "sgstPaise" BIGINT NOT NULL DEFAULT 0,
    "igstPaise" BIGINT NOT NULL DEFAULT 0,
    "totalGstPaise" BIGINT NOT NULL DEFAULT 0,
    "itcReversedPaise" BIGINT NOT NULL DEFAULT 0,
    "inventoryReversedPaise" BIGINT NOT NULL DEFAULT 0,
    "grandTotalPaise" BIGINT NOT NULL,
    "settlementMethod" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "idempotencyKey" TEXT,
    "journalEntryId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PurchaseReturn_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PurchaseReturn_purchaseBillId_fkey" FOREIGN KEY ("purchaseBillId") REFERENCES "PurchaseBill" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PurchaseReturnItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "purchaseReturnId" TEXT NOT NULL,
    "purchaseBillItemId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "qtyMilli" BIGINT NOT NULL,
    "taxablePaise" BIGINT NOT NULL,
    "cgstPaise" BIGINT NOT NULL DEFAULT 0,
    "sgstPaise" BIGINT NOT NULL DEFAULT 0,
    "igstPaise" BIGINT NOT NULL DEFAULT 0,
    "inventoryReversedPaise" BIGINT NOT NULL DEFAULT 0,
    "lineTotalPaise" BIGINT NOT NULL,
    CONSTRAINT "PurchaseReturnItem_purchaseReturnId_fkey" FOREIGN KEY ("purchaseReturnId") REFERENCES "PurchaseReturn" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PurchaseReturnItem_purchaseBillItemId_fkey" FOREIGN KEY ("purchaseBillItemId") REFERENCES "PurchaseBillItem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PurchaseReturnItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "PurchaseBill_shopId_billDate_idx" ON "PurchaseBill"("shopId", "billDate");

-- CreateIndex
CREATE INDEX "PurchaseBill_shopId_supplierId_idx" ON "PurchaseBill"("shopId", "supplierId");

-- CreateIndex
CREATE INDEX "PurchaseBill_shopId_supplierInvoiceNo_idx" ON "PurchaseBill"("shopId", "supplierInvoiceNo");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseBill_shopId_billNumber_key" ON "PurchaseBill"("shopId", "billNumber");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseBill_shopId_idempotencyKey_key" ON "PurchaseBill"("shopId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "PurchaseBillItem_purchaseBillId_idx" ON "PurchaseBillItem"("purchaseBillId");

-- CreateIndex
CREATE INDEX "PurchaseBillItem_productId_idx" ON "PurchaseBillItem"("productId");

-- CreateIndex
CREATE INDEX "PurchaseReturn_shopId_returnDate_idx" ON "PurchaseReturn"("shopId", "returnDate");

-- CreateIndex
CREATE INDEX "PurchaseReturn_purchaseBillId_idx" ON "PurchaseReturn"("purchaseBillId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturn_shopId_returnNumber_key" ON "PurchaseReturn"("shopId", "returnNumber");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturn_shopId_idempotencyKey_key" ON "PurchaseReturn"("shopId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "PurchaseReturnItem_purchaseReturnId_idx" ON "PurchaseReturnItem"("purchaseReturnId");

-- CreateIndex
CREATE INDEX "PurchaseReturnItem_purchaseBillItemId_idx" ON "PurchaseReturnItem"("purchaseBillItemId");
