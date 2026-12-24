-- CreateTable
CREATE TABLE "ExpenseCategory" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "classification" TEXT NOT NULL DEFAULT 'OPERATING_EXPENSE',
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExpenseCategory_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "voucherNumber" TEXT NOT NULL,
    "expenseDate" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "classification" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "vendorName" TEXT,
    "referenceNo" TEXT,
    "description" TEXT,
    "amountPaise" BIGINT NOT NULL,
    "gstPaise" BIGINT NOT NULL DEFAULT 0,
    "itcRecoverable" BOOLEAN NOT NULL DEFAULT false,
    "totalPaise" BIGINT NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'POSTED',
    "journalEntryId" TEXT,
    "reversalJournalEntryId" TEXT,
    "reversalReason" TEXT,
    "replacesExpenseId" TEXT,
    "replacedByExpenseId" TEXT,
    "idempotencyKey" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Expense_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PartyPayment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "voucherNumber" TEXT NOT NULL,
    "paymentDate" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "partyId" TEXT NOT NULL,
    "partyName" TEXT NOT NULL,
    "partyType" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "referenceNo" TEXT,
    "amountPaise" BIGINT NOT NULL,
    "allocatedPaise" BIGINT NOT NULL DEFAULT 0,
    "unallocatedPaise" BIGINT NOT NULL DEFAULT 0,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'POSTED',
    "journalEntryId" TEXT,
    "reversalJournalEntryId" TEXT,
    "reversalReason" TEXT,
    "idempotencyKey" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PartyPayment_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PartyPayment_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PaymentAllocation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "salesInvoiceId" TEXT,
    "purchaseBillId" TEXT,
    "amountPaise" BIGINT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "PartyPayment" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PaymentAllocation_salesInvoiceId_fkey" FOREIGN KEY ("salesInvoiceId") REFERENCES "SalesInvoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PaymentAllocation_purchaseBillId_fkey" FOREIGN KEY ("purchaseBillId") REFERENCES "PurchaseBill" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ExpenseCategory_shopId_idx" ON "ExpenseCategory"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_shopId_name_key" ON "ExpenseCategory"("shopId", "name");

-- CreateIndex
CREATE INDEX "Expense_shopId_expenseDate_idx" ON "Expense"("shopId", "expenseDate");

-- CreateIndex
CREATE INDEX "Expense_shopId_classification_idx" ON "Expense"("shopId", "classification");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_shopId_voucherNumber_key" ON "Expense"("shopId", "voucherNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_shopId_idempotencyKey_key" ON "Expense"("shopId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "PartyPayment_shopId_paymentDate_idx" ON "PartyPayment"("shopId", "paymentDate");

-- CreateIndex
CREATE INDEX "PartyPayment_shopId_partyId_idx" ON "PartyPayment"("shopId", "partyId");

-- CreateIndex
CREATE UNIQUE INDEX "PartyPayment_shopId_voucherNumber_key" ON "PartyPayment"("shopId", "voucherNumber");

-- CreateIndex
CREATE UNIQUE INDEX "PartyPayment_shopId_idempotencyKey_key" ON "PartyPayment"("shopId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "PaymentAllocation_shopId_salesInvoiceId_idx" ON "PaymentAllocation"("shopId", "salesInvoiceId");

-- CreateIndex
CREATE INDEX "PaymentAllocation_shopId_purchaseBillId_idx" ON "PaymentAllocation"("shopId", "purchaseBillId");

-- CreateIndex
CREATE INDEX "PaymentAllocation_paymentId_idx" ON "PaymentAllocation"("paymentId");
