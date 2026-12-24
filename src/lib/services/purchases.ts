import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { recordAuditLog } from '@/lib/audit';
import {
  CANONICAL_COA_CODES,
  ensureAccountByCode,
  postBalancedJournal,
  reverseJournalEntry,
  type JournalLineInput,
} from '@/lib/accounting';
import { computeGstBreakup, isInterStateSupply } from '@/lib/gst';
import { formatQty, paiseToRupeesInput, qtyToMilli, rupeesToPaise } from '@/lib/format';
import { computeLineCostPaise, computeWeightedUnitCostPaise, recordStockIn, recordStockOut } from '@/lib/inventory';
import { getPurchaseBillOpenBalances } from './payments';

export class PurchaseError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface PurchaseItemInput {
  productId: string;
  quantity: string | number;
  unitCostExGst: string | number;
  batchNumber?: string;
  expiryDate?: string;
}

export interface CreatePurchaseInput {
  shopId: string;
  actorUserId: string;
  supplierId?: string | null;
  supplierName?: string;
  supplierInvoiceNo: string;
  billDate?: string;
  placeOfSupply?: string;
  additionalCost?: string | number;
  paymentMethod: 'CASH' | 'BANK' | 'CREDIT' | 'PARTIAL';
  cashPaid?: string | number;
  bankPaid?: string | number;
  idempotencyKey?: string;
  notes?: string;
  items: PurchaseItemInput[];
}

export interface UpdatePurchaseInput {
  shopId: string;
  billId: string;
  actorUserId: string;
  notes?: string;
  reason?: string;
  supplierId?: string | null;
  supplierName?: string;
  supplierInvoiceNo?: string;
  billDate?: string;
  placeOfSupply?: string;
  additionalCost?: string | number;
  paymentMethod?: 'CASH' | 'BANK' | 'CREDIT' | 'PARTIAL';
  cashPaid?: string | number;
  bankPaid?: string | number;
  items?: PurchaseItemInput[];
}

export interface CreatePurchaseReturnInput {
  shopId: string;
  billId: string;
  actorUserId: string;
  returnDate?: string;
  settlementMethod: 'PAYABLE_ADJUSTMENT' | 'CASH' | 'BANK';
  reason: string;
  idempotencyKey?: string;
  items: Array<{
    purchaseBillItemId: string;
    quantity: string | number;
  }>;
}

/**
 * Allocate an integer paise amount (e.g., freight / additional landed cost)
 * proportionally across weights (line taxable values).
 * Any rounding residual goes deterministically to the last positive-weight line so
 * sum(result) === totalPaise strictly.
 */
export function allocateProportionally(totalPaise: bigint, weights: bigint[]): bigint[] {
  if (weights.length === 0) return [];
  if (totalPaise <= 0n) return weights.map(() => 0n);

  const weightSum = weights.reduce((acc, w) => acc + (w > 0n ? w : 0n), 0n);
  if (weightSum <= 0n) {
    const res = weights.map(() => 0n);
    res[weights.length - 1] = totalPaise;
    return res;
  }

  const out: bigint[] = [];
  let allocated = 0n;
  let lastPositiveIdx = weights.length - 1;
  for (let i = 0; i < weights.length; i++) {
    if (weights[i] > 0n) lastPositiveIdx = i;
  }

  for (let i = 0; i < weights.length; i++) {
    const w = weights[i] > 0n ? weights[i] : 0n;
    if (i === lastPositiveIdx) {
      out.push(totalPaise - allocated);
    } else {
      const share = (totalPaise * w) / weightSum;
      out.push(share);
      allocated += share;
    }
  }
  return out;
}

export function resolvePurchasePaymentSplit(params: {
  paymentMethod: 'CASH' | 'BANK' | 'CREDIT' | 'PARTIAL';
  grandTotalPaise: bigint;
  cashPaidInput?: string | number;
  bankPaidInput?: string | number;
}): { cashPaidPaise: bigint; bankPaidPaise: bigint; payableDuePaise: bigint } {
  const { paymentMethod, grandTotalPaise } = params;
  if (paymentMethod === 'CASH') {
    return { cashPaidPaise: grandTotalPaise, bankPaidPaise: 0n, payableDuePaise: 0n };
  }
  if (paymentMethod === 'BANK') {
    return { cashPaidPaise: 0n, bankPaidPaise: grandTotalPaise, payableDuePaise: 0n };
  }
  if (paymentMethod === 'CREDIT') {
    return { cashPaidPaise: 0n, bankPaidPaise: 0n, payableDuePaise: grandTotalPaise };
  }

  const cashPaidPaise = rupeesToPaise(params.cashPaidInput ?? '0');
  const bankPaidPaise = rupeesToPaise(params.bankPaidInput ?? '0');
  if (cashPaidPaise + bankPaidPaise > grandTotalPaise) {
    throw new PurchaseError(
      'Paid amount (Cash + Bank) cannot exceed the purchase bill total.'
    );
  }
  const payableDuePaise = grandTotalPaise - cashPaidPaise - bankPaidPaise;
  return { cashPaidPaise, bankPaidPaise, payableDuePaise };
}

function parseDateOrDefault(input: string | undefined, label: string, fallback?: Date): Date {
  const trimmed = input?.trim();
  if (!trimmed) return fallback ?? new Date();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T00:00:00.000Z`)
    : new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new PurchaseError(`Invalid ${label}.`);
  }
  return parsed;
}

function proportionalPart(total: bigint, qty: bigint, baseQty: bigint): bigint {
  if (total <= 0n || qty <= 0n || baseQty <= 0n) return 0n;
  return (total * qty + baseQty / 2n) / baseQty;
}

async function recomputePartyBalance(tx: Prisma.TransactionClient, shopId: string, partyId: string) {
  const entries = await tx.partyLedgerEntry.findMany({
    where: { shopId, partyId },
    select: { partyDebitPaise: true, partyCreditPaise: true },
  });
  let net = 0n;
  for (const e of entries) {
    net += e.partyDebitPaise - e.partyCreditPaise;
  }
  await tx.party.update({
    where: { id: partyId },
    data: { currentBalancePaise: net },
  });
  return net;
}

async function postPurchaseInsideTx(
  tx: Prisma.TransactionClient,
  input: CreatePurchaseInput & { replacesBillId?: string | null }
) {
  const supplierInvoiceNo = input.supplierInvoiceNo.trim();
  if (!supplierInvoiceNo) {
    throw new PurchaseError('Supplier invoice number is required.');
  }

  const cleanIdempotencyKey = input.idempotencyKey?.trim() || null;
  if (cleanIdempotencyKey) {
    const existingByKey = await tx.purchaseBill.findUnique({
      where: { shopId_idempotencyKey: { shopId: input.shopId, idempotencyKey: cleanIdempotencyKey } },
    });
    if (existingByKey) {
      throw new PurchaseError(
        `Duplicate purchase submission detected (already posted as ${existingByKey.billNumber}).`,
        409
      );
    }
  }

  const shop = await tx.shop.findUniqueOrThrow({
    where: { id: input.shopId },
    select: { id: true, state: true, gstin: true, gstRegistrationType: true, costingMethod: true },
  });

  let supplierId: string | null = input.supplierId?.trim() || null;
  let supplierName = input.supplierName?.trim() || 'General Supplier';
  let supplierGstin: string | null = null;
  let placeOfSupply = input.placeOfSupply?.trim() || shop.state;

  if (supplierId) {
    const supplier = await tx.party.findFirst({
      where: {
        id: supplierId,
        shopId: input.shopId,
        isActive: true,
        partyType: { in: ['SUPPLIER', 'BOTH'] },
      },
    });
    if (!supplier) {
      throw new PurchaseError('Selected supplier was not found in this shop.', 404);
    }
    supplierId = supplier.id;
    supplierName = supplier.name;
    supplierGstin = supplier.gstin;
    if (!input.placeOfSupply?.trim() && supplier.state) {
      placeOfSupply = supplier.state;
    }
  }

  // Prevent duplicate active supplier invoice numbers for the same supplier
  const duplicateInvoice = await tx.purchaseBill.findFirst({
    where: {
      shopId: input.shopId,
      status: 'POSTED',
      supplierInvoiceNo,
      ...(supplierId ? { supplierId } : { supplierName }),
    },
    select: { id: true, billNumber: true },
  });
  if (duplicateInvoice) {
    throw new PurchaseError(
      `Supplier invoice "${supplierInvoiceNo}" is already posted as ${duplicateInvoice.billNumber}.`,
      409
    );
  }

  const interState = isInterStateSupply(shop.state, placeOfSupply, {
    shopGstin: shop.gstin,
    partyGstin: supplierGstin,
  });
  const itcRecoverable = shop.gstRegistrationType === 'REGULAR';
  const billDate = parseDateOrDefault(input.billDate, 'purchase bill date');
  const additionalCostPaise = rupeesToPaise(input.additionalCost ?? '0');

  if (input.items.length === 0) {
    throw new PurchaseError('Add at least one product line item.');
  }

  let totalTaxablePaise = 0n;
  let totalCgstPaise = 0n;
  let totalSgstPaise = 0n;
  let totalIgstPaise = 0n;
  let totalGstPaise = 0n;

  const preparedLines: Array<{
    productId: string;
    productName: string;
    sku: string;
    hsnCode: string | null;
    unit: string;
    qtyMilli: bigint;
    unitCostExGstPaise: bigint;
    gstRatePercent: number;
    taxablePaise: bigint;
    cgstPaise: bigint;
    sgstPaise: bigint;
    igstPaise: bigint;
    totalGstPaise: bigint;
    lineTotalPaise: bigint;
    batchNumber: string | null;
    expiryDate: Date | null;
  }> = [];

  for (const item of input.items) {
    const product = await tx.product.findFirst({
      where: { id: item.productId, shopId: input.shopId, isActive: true },
    });
    if (!product) {
      throw new PurchaseError('One of the selected products was not found in this shop.', 404);
    }

    const qtyMilli = qtyToMilli(item.quantity);
    const unitCostExGstPaise = rupeesToPaise(item.unitCostExGst);
    if (qtyMilli <= 0n || unitCostExGstPaise <= 0n) {
      throw new PurchaseError(
        `Quantity and unit purchase price for "${product.name}" must be greater than zero.`
      );
    }

    const taxablePaise = computeLineCostPaise(qtyMilli, unitCostExGstPaise);
    const gst = computeGstBreakup({
      baseAmountPaise: taxablePaise,
      gstRatePercent: product.gstRatePercent,
      isTaxInclusive: false,
      isInterState: interState,
      gstEnabled: product.gstRatePercent > 0,
    });

    const expiryDate = item.expiryDate?.trim()
      ? parseDateOrDefault(item.expiryDate, `expiry date for ${product.name}`)
      : null;

    totalTaxablePaise += gst.taxablePaise;
    totalCgstPaise += gst.cgstPaise;
    totalSgstPaise += gst.sgstPaise;
    totalIgstPaise += gst.igstPaise;
    totalGstPaise += gst.totalGstPaise;

    preparedLines.push({
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      hsnCode: product.hsnCode,
      unit: product.unit,
      qtyMilli,
      unitCostExGstPaise,
      gstRatePercent: product.gstRatePercent,
      taxablePaise: gst.taxablePaise,
      cgstPaise: gst.cgstPaise,
      sgstPaise: gst.sgstPaise,
      igstPaise: gst.igstPaise,
      totalGstPaise: gst.totalGstPaise,
      lineTotalPaise: gst.lineTotalPaise,
      batchNumber: item.batchNumber?.trim() || null,
      expiryDate,
    });
  }

  const allocatedAdditional = allocateProportionally(
    additionalCostPaise,
    preparedLines.map((l) => l.taxablePaise)
  );
  const grandTotalPaise = totalTaxablePaise + totalGstPaise + additionalCostPaise;

  const { cashPaidPaise, bankPaidPaise, payableDuePaise } = resolvePurchasePaymentSplit({
    paymentMethod: input.paymentMethod,
    grandTotalPaise,
    cashPaidInput: input.cashPaid,
    bankPaidInput: input.bankPaid,
  });

  if (payableDuePaise > 0n && !supplierId) {
    throw new PurchaseError('Select a supplier for credit or partial-payment purchase bills.');
  }

  const billCount = await tx.purchaseBill.count({ where: { shopId: input.shopId } });
  const billNumber = `PB-${String(billCount + 1).padStart(5, '0')}`;

  // Sum capitalized inventory cost cleanly so DR 1200 + DR 1300 === grandTotalPaise
  const lineCapitalized = preparedLines.map((line, i) => {
    const addCost = allocatedAdditional[i];
    const capitalizedCostPaise = itcRecoverable
      ? line.taxablePaise + addCost
      : line.taxablePaise + line.totalGstPaise + addCost;
    const landedUnitCostPaise = computeWeightedUnitCostPaise(capitalizedCostPaise, line.qtyMilli);
    return { addCost, capitalizedCostPaise, landedUnitCostPaise };
  });

  const totalInventoryDebitPaise = lineCapitalized.reduce(
    (sum, l) => sum + l.capitalizedCostPaise,
    0n
  );

  // Build balanced double-entry journal lines
  const invAcc = await ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.INVENTORY);
  const lines: JournalLineInput[] = [
    {
      accountId: invAcc.id,
      debitPaise: totalInventoryDebitPaise,
      creditPaise: 0n,
      narration: `Purchase ${billNumber} (${supplierInvoiceNo}) inventory landed cost`,
    },
  ];

  if (itcRecoverable && totalGstPaise > 0n) {
    const inputGstAcc = await ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.INPUT_GST);
    lines.push({
      accountId: inputGstAcc.id,
      debitPaise: totalGstPaise,
      creditPaise: 0n,
      narration: `Input GST credit (${billNumber})`,
    });
  }

  if (cashPaidPaise > 0n) {
    const cashAcc = await ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.CASH);
    lines.push({
      accountId: cashAcc.id,
      debitPaise: 0n,
      creditPaise: cashPaidPaise,
      narration: `Cash paid (${billNumber})`,
    });
  }
  if (bankPaidPaise > 0n) {
    const bankAcc = await ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.BANK);
    lines.push({
      accountId: bankAcc.id,
      debitPaise: 0n,
      creditPaise: bankPaidPaise,
      narration: `Bank paid (${billNumber})`,
    });
  }
  if (payableDuePaise > 0n) {
    const apAcc = await ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.ACCOUNTS_PAYABLE);
    lines.push({
      accountId: apAcc.id,
      debitPaise: 0n,
      creditPaise: payableDuePaise,
      narration: `Supplier payable — ${supplierName} (${billNumber})`,
    });
  }

  const je = await postBalancedJournal(tx, {
    shopId: input.shopId,
    entryDate: billDate,
    sourceType: 'PURCHASE',
    description: `Purchase Bill ${billNumber} from ${supplierName} (Inv: ${supplierInvoiceNo})`,
    createdByUserId: input.actorUserId,
    lines,
  });

  const bill = await tx.purchaseBill.create({
    data: {
      shopId: input.shopId,
      billNumber,
      supplierInvoiceNo,
      billDate,
      supplierId,
      supplierName,
      supplierGstin,
      placeOfSupply,
      isInterState: interState,
      taxablePaise: totalTaxablePaise,
      additionalCostPaise,
      cgstPaise: totalCgstPaise,
      sgstPaise: totalSgstPaise,
      igstPaise: totalIgstPaise,
      totalGstPaise,
      itcRecoverable,
      grandTotalPaise,
      paymentMethod: input.paymentMethod,
      cashPaidPaise,
      bankPaidPaise,
      payableDuePaise,
      status: 'POSTED',
      journalEntryId: je.id,
      replacesBillId: input.replacesBillId ?? null,
      idempotencyKey: cleanIdempotencyKey,
      notes: input.notes?.trim() || null,
      createdByUserId: input.actorUserId,
    },
  });

  // Create InventoryLots + StockMovements + PurchaseBillItems with exact landed costs
  for (let i = 0; i < preparedLines.length; i++) {
    const line = preparedLines[i];
    const cap = lineCapitalized[i];

    // Record stock in using exact capitalized cost (handle any 1-paise rounding difference vs qty*unitCost)
    const computedLineCost = computeLineCostPaise(line.qtyMilli, cap.landedUnitCostPaise);
    const stockIn = await recordStockIn(tx, {
      shopId: input.shopId,
      productId: line.productId,
      qtyMilli: line.qtyMilli,
      unitCostPaise: cap.landedUnitCostPaise,
      sourceType: 'PURCHASE',
      sourceId: bill.id,
      journalEntryId: je.id,
      batchNumber: line.batchNumber ?? undefined,
      expiryDate: line.expiryDate,
      receivedAt: billDate,
      note: `Purchase ${billNumber} (${supplierInvoiceNo})`,
      actorUserId: input.actorUserId,
    });

    // Reconcile any sub-paise rounding residual so Product.stockValuePaise === GL 1200 debit strictly
    const diff = cap.capitalizedCostPaise - computedLineCost;
    if (diff !== 0n) {
      const nextVal = stockIn.newValuePaise + diff;
      await tx.product.update({
        where: { id: line.productId },
        data: { stockValuePaise: nextVal >= 0n ? nextVal : 0n },
      });
      await tx.stockMovement.update({
        where: { id: stockIn.movement.id },
        data: {
          totalCostPaise: cap.capitalizedCostPaise,
          balanceValPaise: nextVal >= 0n ? nextVal : 0n,
        },
      });
    }

    await tx.purchaseBillItem.create({
      data: {
        purchaseBillId: bill.id,
        productId: line.productId,
        productName: line.productName,
        sku: line.sku,
        hsnCode: line.hsnCode,
        unit: line.unit,
        qtyMilli: line.qtyMilli,
        returnedQtyMilli: 0n,
        unitCostExGstPaise: line.unitCostExGstPaise,
        gstRatePercent: line.gstRatePercent,
        taxablePaise: line.taxablePaise,
        cgstPaise: line.cgstPaise,
        sgstPaise: line.sgstPaise,
        igstPaise: line.igstPaise,
        allocatedAdditionalCostPaise: cap.addCost,
        capitalizedCostPaise: cap.capitalizedCostPaise,
        landedUnitCostPaise: cap.landedUnitCostPaise,
        lineTotalPaise: line.lineTotalPaise + cap.addCost,
        batchNumber: line.batchNumber,
        expiryDate: line.expiryDate,
        inventoryLotId: stockIn.lot.id,
      },
    });
  }

  // Update supplier ledger when payable due > 0
  if (supplierId && payableDuePaise > 0n) {
    await tx.partyLedgerEntry.create({
      data: {
        shopId: input.shopId,
        partyId: supplierId,
        journalEntryId: je.id,
        entryType: 'PURCHASE',
        voucherNo: billNumber,
        entryDate: billDate,
        description: `Purchase Bill ${billNumber} (Inv: ${supplierInvoiceNo})`,
        partyAccountCode: CANONICAL_COA_CODES.ACCOUNTS_PAYABLE,
        offsetAccountCode: CANONICAL_COA_CODES.INVENTORY,
        partyDebitPaise: 0n,
        partyCreditPaise: payableDuePaise,
        offsetDebitPaise: payableDuePaise,
        offsetCreditPaise: 0n,
        isOpening: false,
        isReversed: false,
        createdByUserId: input.actorUserId,
      },
    });
    await recomputePartyBalance(tx, input.shopId, supplierId);
  }

  await recordAuditLog(
    {
      shopId: input.shopId,
      actorUserId: input.actorUserId,
      action: 'PURCHASE_CREATED',
      entityType: 'PurchaseBill',
      entityId: bill.id,
      details: {
        billNumber: bill.billNumber,
        supplierInvoiceNo,
        supplierName,
        grandTotalPaise: grandTotalPaise.toString(),
        payableDuePaise: payableDuePaise.toString(),
        itcRecoverable,
        journalEntryId: je.id,
      },
    },
    tx
  );

  return tx.purchaseBill.findUniqueOrThrow({
    where: { id: bill.id },
    include: { items: true, returns: { include: { items: true } } },
  });
}

export async function postPurchaseBillForShop(input: CreatePurchaseInput) {
  return prisma.$transaction(async (tx) => postPurchaseInsideTx(tx, input));
}

export async function updatePurchaseBillForShop(input: UpdatePurchaseInput) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.purchaseBill.findFirst({
      where: { id: input.billId, shopId: input.shopId },
      include: { items: true, returns: true },
    });
    if (!existing) {
      throw new PurchaseError('Purchase bill not found in this shop.', 404);
    }
    if (existing.status !== 'POSTED') {
      throw new PurchaseError(
        `Purchase bill ${existing.billNumber} has already been reversed and cannot be edited.`,
        409
      );
    }

    const hasFinancialChanges =
      input.supplierId !== undefined ||
      input.supplierName !== undefined ||
      input.supplierInvoiceNo !== undefined ||
      input.billDate !== undefined ||
      input.placeOfSupply !== undefined ||
      input.additionalCost !== undefined ||
      input.paymentMethod !== undefined ||
      input.cashPaid !== undefined ||
      input.bankPaid !== undefined ||
      input.items !== undefined;

    if (!hasFinancialChanges) {
      const updated = await tx.purchaseBill.update({
        where: { id: existing.id },
        data: { notes: input.notes?.trim() || null },
        include: { items: true, returns: { include: { items: true } } },
      });
      await recordAuditLog(
        {
          shopId: input.shopId,
          actorUserId: input.actorUserId,
          action: 'PURCHASE_NOTES_UPDATED',
          entityType: 'PurchaseBill',
          entityId: existing.id,
          details: { billNumber: existing.billNumber },
        },
        tx
      );
      return { replaced: false, bill: updated, reversedBillId: null };
    }

    // Never silently overwrite posted history with returns or partially consumed lots
    if (existing.returns.length > 0) {
      throw new PurchaseError(
        `Cannot edit ${existing.billNumber} because purchase returns already exist against it.`,
        409
      );
    }

    for (const item of existing.items) {
      if (!item.inventoryLotId) continue;
      const lot = await tx.inventoryLot.findUnique({ where: { id: item.inventoryLotId } });
      if (!lot || lot.remainingQtyMilli !== item.qtyMilli) {
        throw new PurchaseError(
          `Cannot edit ${existing.billNumber} because stock from "${item.productName}" has already been consumed. Use a purchase return or adjustment instead.`,
          409
        );
      }
    }

    const reason = input.reason?.trim() || `Edited and replaced ${existing.billNumber}`;

    // 1. Reverse original GL journal entry
    let reversalJournalEntryId: string | null = null;
    if (existing.journalEntryId) {
      const rev = await reverseJournalEntry(tx, {
        shopId: input.shopId,
        journalEntryId: existing.journalEntryId,
        actorUserId: input.actorUserId,
        reason,
      });
      reversalJournalEntryId = rev.reversal.id;
    }

    // 2. Drain each exact unconsumed InventoryLot & write REVERSAL StockMovement
    for (const item of existing.items) {
      const product = await tx.product.findUniqueOrThrow({ where: { id: item.productId } });
      if (item.inventoryLotId) {
        await tx.inventoryLot.update({
          where: { id: item.inventoryLotId },
          data: { remainingQtyMilli: 0n },
        });
      }
      const nextQty =
        product.currentStockMilli >= item.qtyMilli ? product.currentStockMilli - item.qtyMilli : 0n;
      const nextVal =
        product.stockValuePaise >= item.capitalizedCostPaise
          ? product.stockValuePaise - item.capitalizedCostPaise
          : 0n;

      await tx.product.update({
        where: { id: product.id },
        data: { currentStockMilli: nextQty, stockValuePaise: nextVal },
      });

      await tx.stockMovement.create({
        data: {
          shopId: input.shopId,
          productId: product.id,
          direction: 'OUT',
          sourceType: 'REVERSAL',
          sourceId: existing.id,
          journalEntryId: reversalJournalEntryId,
          qtyMilli: item.qtyMilli,
          unitCostPaise: item.landedUnitCostPaise,
          totalCostPaise: item.capitalizedCostPaise,
          balanceQtyMilli: nextQty,
          balanceValPaise: nextVal,
          note: `Reversal of ${existing.billNumber}: ${reason}`,
          lotBreakdownJson: JSON.stringify(
            item.inventoryLotId
              ? [
                  {
                    lotId: item.inventoryLotId,
                    qtyMilli: item.qtyMilli.toString(),
                    unitCostPaise: item.landedUnitCostPaise.toString(),
                  },
                ]
              : []
          ),
          createdByUserId: input.actorUserId,
        },
      });
    }

    // 3. Reverse supplier ledger entry if payable existed
    if (existing.supplierId && existing.payableDuePaise > 0n) {
      const origPartyEntry = await tx.partyLedgerEntry.findFirst({
        where: {
          shopId: input.shopId,
          partyId: existing.supplierId,
          voucherNo: existing.billNumber,
          isReversed: false,
        },
      });
      if (origPartyEntry) {
        await tx.partyLedgerEntry.update({
          where: { id: origPartyEntry.id },
          data: { isReversed: true },
        });
        await tx.partyLedgerEntry.create({
          data: {
            shopId: input.shopId,
            partyId: existing.supplierId,
            journalEntryId: reversalJournalEntryId,
            entryType: 'PURCHASE_REVERSAL',
            voucherNo: `PBR-${existing.billNumber}`,
            entryDate: new Date(),
            description: `Reversal of ${existing.billNumber}: ${reason}`,
            partyAccountCode: origPartyEntry.partyAccountCode,
            offsetAccountCode: origPartyEntry.offsetAccountCode,
            partyDebitPaise: origPartyEntry.partyCreditPaise,
            partyCreditPaise: origPartyEntry.partyDebitPaise,
            offsetDebitPaise: origPartyEntry.offsetCreditPaise,
            offsetCreditPaise: origPartyEntry.offsetDebitPaise,
            isOpening: false,
            isReversed: false,
            reversedEntryId: origPartyEntry.id,
            createdByUserId: input.actorUserId,
          },
        });
        await recomputePartyBalance(tx, input.shopId, existing.supplierId);
      }
    }

    // 4. Mark original bill REVERSED before creating replacement (frees duplicate invoice check)
    await tx.purchaseBill.update({
      where: { id: existing.id },
      data: {
        status: 'REVERSED',
        reversalJournalEntryId,
        reversalReason: reason,
      },
    });

    const replacement = await postPurchaseInsideTx(tx, {
      shopId: input.shopId,
      actorUserId: input.actorUserId,
      supplierId: input.supplierId !== undefined ? input.supplierId : existing.supplierId,
      supplierName: input.supplierName !== undefined ? input.supplierName : existing.supplierName,
      supplierInvoiceNo:
        input.supplierInvoiceNo !== undefined
          ? input.supplierInvoiceNo
          : existing.supplierInvoiceNo,
      billDate: input.billDate ?? existing.billDate.toISOString().slice(0, 10),
      placeOfSupply:
        input.placeOfSupply !== undefined ? input.placeOfSupply : existing.placeOfSupply,
      additionalCost:
        input.additionalCost !== undefined
          ? input.additionalCost
          : paiseToRupeesInput(existing.additionalCostPaise),
      paymentMethod:
        (input.paymentMethod ?? existing.paymentMethod) as
          | 'CASH'
          | 'BANK'
          | 'CREDIT'
          | 'PARTIAL',
      cashPaid:
        input.cashPaid !== undefined
          ? input.cashPaid
          : paiseToRupeesInput(existing.cashPaidPaise),
      bankPaid:
        input.bankPaid !== undefined
          ? input.bankPaid
          : paiseToRupeesInput(existing.bankPaidPaise),
      notes: input.notes !== undefined ? input.notes : existing.notes ?? undefined,
      replacesBillId: existing.id,
      items:
        input.items ??
        existing.items.map((it) => ({
          productId: it.productId,
          quantity: formatQty(it.qtyMilli),
          unitCostExGst: paiseToRupeesInput(it.unitCostExGstPaise),
          batchNumber: it.batchNumber ?? undefined,
          expiryDate: it.expiryDate ? it.expiryDate.toISOString().slice(0, 10) : undefined,
        })),
    });

    await tx.purchaseBill.update({
      where: { id: existing.id },
      data: { replacedByBillId: replacement.id },
    });

    await recordAuditLog(
      {
        shopId: input.shopId,
        actorUserId: input.actorUserId,
        action: 'PURCHASE_REPLACED',
        entityType: 'PurchaseBill',
        entityId: existing.id,
        details: {
          originalBillNumber: existing.billNumber,
          replacementBillId: replacement.id,
          replacementBillNumber: replacement.billNumber,
          reason,
        },
      },
      tx
    );

    return { replaced: true, bill: replacement, reversedBillId: existing.id };
  });
}

export async function postPurchaseReturnForShop(input: CreatePurchaseReturnInput) {
  return prisma.$transaction(async (tx) => {
    const cleanIdempotencyKey = input.idempotencyKey?.trim() || null;
    if (cleanIdempotencyKey) {
      const existingByKey = await tx.purchaseReturn.findUnique({
        where: {
          shopId_idempotencyKey: { shopId: input.shopId, idempotencyKey: cleanIdempotencyKey },
        },
      });
      if (existingByKey) {
        throw new PurchaseError(
          `Duplicate purchase return detected (already posted as ${existingByKey.returnNumber}).`,
          409
        );
      }
    }

    const bill = await tx.purchaseBill.findFirst({
      where: { id: input.billId, shopId: input.shopId },
      include: { items: true, returns: { include: { items: true } } },
    });
    if (!bill) {
      throw new PurchaseError('Purchase bill not found in this shop.', 404);
    }
    if (bill.status !== 'POSTED') {
      throw new PurchaseError(`Cannot return items on reversed bill ${bill.billNumber}.`, 409);
    }
    if (input.settlementMethod === 'PAYABLE_ADJUSTMENT' && !bill.supplierId) {
      throw new PurchaseError('Cannot adjust payable on a bill without a linked supplier.');
    }

    const reason = input.reason.trim();
    if (reason.length < 3) {
      throw new PurchaseError('Enter a reason for the purchase return.');
    }
    const returnDate = parseDateOrDefault(input.returnDate, 'return date');

    const prevReturnedByItem = new Map<
      string,
      {
        qtyMilli: bigint;
        taxablePaise: bigint;
        cgstPaise: bigint;
        sgstPaise: bigint;
        igstPaise: bigint;
        lineTotalPaise: bigint;
      }
    >();
    for (const prevRet of bill.returns) {
      for (const ri of prevRet.items) {
        const cur = prevReturnedByItem.get(ri.purchaseBillItemId) ?? {
          qtyMilli: 0n,
          taxablePaise: 0n,
          cgstPaise: 0n,
          sgstPaise: 0n,
          igstPaise: 0n,
          lineTotalPaise: 0n,
        };
        cur.qtyMilli += ri.qtyMilli;
        cur.taxablePaise += ri.taxablePaise;
        cur.cgstPaise += ri.cgstPaise;
        cur.sgstPaise += ri.sgstPaise;
        cur.igstPaise += ri.igstPaise;
        cur.lineTotalPaise += ri.lineTotalPaise;
        prevReturnedByItem.set(ri.purchaseBillItemId, cur);
      }
    }

    // Track duplicate line references within the same request
    const requestedPerLine = new Map<string, bigint>();
    for (const reqItem of input.items) {
      const qtyMilli = qtyToMilli(reqItem.quantity);
      if (qtyMilli <= 0n) {
        throw new PurchaseError('Return quantity must be greater than zero.');
      }
      requestedPerLine.set(
        reqItem.purchaseBillItemId,
        (requestedPerLine.get(reqItem.purchaseBillItemId) ?? 0n) + qtyMilli
      );
    }

    let totalTaxablePaise = 0n;
    let totalCgstPaise = 0n;
    let totalSgstPaise = 0n;
    let totalIgstPaise = 0n;
    let totalGstPaise = 0n;
    let totalSettlementPaise = 0n;
    let totalInventoryReversedPaise = 0n;

    const preparedReturnItems: Array<{
      purchaseBillItemId: string;
      productId: string;
      productName: string;
      unit: string;
      qtyMilli: bigint;
      taxablePaise: bigint;
      cgstPaise: bigint;
      sgstPaise: bigint;
      igstPaise: bigint;
      inventoryReversedPaise: bigint;
      lineTotalPaise: bigint;
    }> = [];

    for (const [billItemId, qtyMilli] of requestedPerLine.entries()) {
      const billItem = bill.items.find((it) => it.id === billItemId);
      if (!billItem) {
        throw new PurchaseError('One of the return items does not belong to this purchase bill.', 404);
      }

      const prev = prevReturnedByItem.get(billItemId) ?? {
        qtyMilli: 0n,
        taxablePaise: 0n,
        cgstPaise: 0n,
        sgstPaise: 0n,
        igstPaise: 0n,
        lineTotalPaise: 0n,
      };
      const remainingQty = billItem.qtyMilli - prev.qtyMilli;
      if (qtyMilli > remainingQty) {
        throw new PurchaseError(
          `Return quantity (${formatQty(qtyMilli, billItem.unit)}) exceeds remaining returnable quantity (${formatQty(remainingQty, billItem.unit)}) for "${billItem.productName}".`
        );
      }

      const isFinalReturn = qtyMilli === remainingQty;
      const taxablePaise = isFinalReturn
        ? billItem.taxablePaise - prev.taxablePaise
        : proportionalPart(billItem.taxablePaise, qtyMilli, billItem.qtyMilli);
      const cgstPaise = isFinalReturn
        ? billItem.cgstPaise - prev.cgstPaise
        : proportionalPart(billItem.cgstPaise, qtyMilli, billItem.qtyMilli);
      const sgstPaise = isFinalReturn
        ? billItem.sgstPaise - prev.sgstPaise
        : proportionalPart(billItem.sgstPaise, qtyMilli, billItem.qtyMilli);
      const igstPaise = isFinalReturn
        ? billItem.igstPaise - prev.igstPaise
        : proportionalPart(billItem.igstPaise, qtyMilli, billItem.qtyMilli);
      const gstTotal = cgstPaise + sgstPaise + igstPaise;
      // Supplier credit excludes unrecoverable freight unless explicitly adjusted separately
      const lineTotalPaise = taxablePaise + gstTotal;

      // Deduct stock atomically via costing engine (blocks negative stock)
      const stockOut = await recordStockOut(tx, {
        shopId: input.shopId,
        productId: billItem.productId,
        qtyMilli,
        sourceType: 'PURCHASE_RETURN',
        sourceId: bill.id,
        note: `Purchase return against ${bill.billNumber}: ${reason}`,
        actorUserId: input.actorUserId,
      });

      totalTaxablePaise += taxablePaise;
      totalCgstPaise += cgstPaise;
      totalSgstPaise += sgstPaise;
      totalIgstPaise += igstPaise;
      totalGstPaise += gstTotal;
      totalSettlementPaise += lineTotalPaise;
      totalInventoryReversedPaise += stockOut.totalCostPaise;

      await tx.purchaseBillItem.update({
        where: { id: billItem.id },
        data: { returnedQtyMilli: prev.qtyMilli + qtyMilli },
      });

      preparedReturnItems.push({
        purchaseBillItemId: billItem.id,
        productId: billItem.productId,
        productName: billItem.productName,
        unit: billItem.unit,
        qtyMilli,
        taxablePaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
        inventoryReversedPaise: stockOut.totalCostPaise,
        lineTotalPaise,
      });
    }

    const itcReversedPaise = bill.itcRecoverable ? totalGstPaise : 0n;
    const returnCount = await tx.purchaseReturn.count({ where: { shopId: input.shopId } });
    const returnNumber = `PR-${String(returnCount + 1).padStart(5, '0')}`;

    const settleCode =
      input.settlementMethod === 'CASH'
        ? CANONICAL_COA_CODES.CASH
        : input.settlementMethod === 'BANK'
        ? CANONICAL_COA_CODES.BANK
        : CANONICAL_COA_CODES.ACCOUNTS_PAYABLE;

    const [settleAcc, invAcc] = await Promise.all([
      ensureAccountByCode(tx, input.shopId, settleCode),
      ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.INVENTORY),
    ]);

    const lines: JournalLineInput[] = [
      {
        accountId: settleAcc.id,
        debitPaise: totalSettlementPaise,
        creditPaise: 0n,
        narration: `Purchase return ${returnNumber} (${bill.billNumber})`,
      },
      {
        accountId: invAcc.id,
        debitPaise: 0n,
        creditPaise: totalInventoryReversedPaise,
        narration: `Inventory reduced (${returnNumber})`,
      },
    ];

    if (itcReversedPaise > 0n) {
      const inputGstAcc = await ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.INPUT_GST);
      lines.push({
        accountId: inputGstAcc.id,
        debitPaise: 0n,
        creditPaise: itcReversedPaise,
        narration: `Input GST reversed (${returnNumber})`,
      });
    }

    // Reconcile any valuation difference (e.g. weighted-average drift or freight) via 5200 Inventory Adjustment
    const expectedCredit = totalInventoryReversedPaise + itcReversedPaise;
    const variance = totalSettlementPaise - expectedCredit;
    if (variance !== 0n) {
      const adjAcc = await ensureAccountByCode(
        tx,
        input.shopId,
        CANONICAL_COA_CODES.INVENTORY_ADJUSTMENT
      );
      if (variance > 0n) {
        lines.push({
          accountId: adjAcc.id,
          debitPaise: 0n,
          creditPaise: variance,
          narration: `Purchase return valuation variance (${returnNumber})`,
        });
      } else {
        lines.push({
          accountId: adjAcc.id,
          debitPaise: -variance,
          creditPaise: 0n,
          narration: `Purchase return valuation variance (${returnNumber})`,
        });
      }
    }

    const je = await postBalancedJournal(tx, {
      shopId: input.shopId,
      entryDate: returnDate,
      sourceType: 'ADJUSTMENT',
      sourceId: bill.id,
      description: `Purchase Return ${returnNumber} against ${bill.billNumber} (${reason})`,
      createdByUserId: input.actorUserId,
      lines,
    });

    const purchaseReturn = await tx.purchaseReturn.create({
      data: {
        shopId: input.shopId,
        returnNumber,
        returnDate,
        purchaseBillId: bill.id,
        supplierId: bill.supplierId,
        supplierName: bill.supplierName,
        taxablePaise: totalTaxablePaise,
        cgstPaise: totalCgstPaise,
        sgstPaise: totalSgstPaise,
        igstPaise: totalIgstPaise,
        totalGstPaise,
        itcReversedPaise,
        inventoryReversedPaise: totalInventoryReversedPaise,
        grandTotalPaise: totalSettlementPaise,
        settlementMethod: input.settlementMethod,
        reason,
        idempotencyKey: cleanIdempotencyKey,
        journalEntryId: je.id,
        createdByUserId: input.actorUserId,
        items: { create: preparedReturnItems },
      },
      include: { items: true },
    });

    // Update supplier ledger when settling against AP (2001)
    if (input.settlementMethod === 'PAYABLE_ADJUSTMENT' && bill.supplierId) {
      await tx.partyLedgerEntry.create({
        data: {
          shopId: input.shopId,
          partyId: bill.supplierId,
          journalEntryId: je.id,
          entryType: 'PURCHASE_RETURN',
          voucherNo: returnNumber,
          entryDate: returnDate,
          description: `Purchase Return ${returnNumber} vs ${bill.billNumber}: ${reason}`,
          partyAccountCode: CANONICAL_COA_CODES.ACCOUNTS_PAYABLE,
          offsetAccountCode: CANONICAL_COA_CODES.INVENTORY,
          partyDebitPaise: totalSettlementPaise,
          partyCreditPaise: 0n,
          offsetDebitPaise: 0n,
          offsetCreditPaise: totalSettlementPaise,
          isOpening: false,
          isReversed: false,
          createdByUserId: input.actorUserId,
        },
      });
      await recomputePartyBalance(tx, input.shopId, bill.supplierId);
    }

    await recordAuditLog(
      {
        shopId: input.shopId,
        actorUserId: input.actorUserId,
        action: 'PURCHASE_RETURNED',
        entityType: 'PurchaseReturn',
        entityId: purchaseReturn.id,
        details: {
          returnNumber,
          billNumber: bill.billNumber,
          settlementMethod: input.settlementMethod,
          grandTotalPaise: totalSettlementPaise.toString(),
          itcReversedPaise: itcReversedPaise.toString(),
          inventoryReversedPaise: totalInventoryReversedPaise.toString(),
          journalEntryId: je.id,
        },
      },
      tx
    );

    return purchaseReturn;
  });
}

export function serializePurchaseBill(
  b: Prisma.PurchaseBillGetPayload<{
    include: { items: true; returns: { include: { items: true } } };
  }>
) {
  return {
    id: b.id,
    shopId: b.shopId,
    billNumber: b.billNumber,
    supplierInvoiceNo: b.supplierInvoiceNo,
    billDate: b.billDate.toISOString().slice(0, 10),
    supplierId: b.supplierId,
    supplierName: b.supplierName,
    supplierGstin: b.supplierGstin,
    placeOfSupply: b.placeOfSupply,
    isInterState: b.isInterState,
    taxablePaise: b.taxablePaise.toString(),
    additionalCostPaise: b.additionalCostPaise.toString(),
    cgstPaise: b.cgstPaise.toString(),
    sgstPaise: b.sgstPaise.toString(),
    igstPaise: b.igstPaise.toString(),
    totalGstPaise: b.totalGstPaise.toString(),
    itcRecoverable: b.itcRecoverable,
    grandTotalPaise: b.grandTotalPaise.toString(),
    paymentMethod: b.paymentMethod,
    cashPaidPaise: b.cashPaidPaise.toString(),
    bankPaidPaise: b.bankPaidPaise.toString(),
    payableDuePaise: b.payableDuePaise.toString(),
    status: b.status,
    journalEntryId: b.journalEntryId,
    reversalJournalEntryId: b.reversalJournalEntryId,
    reversalReason: b.reversalReason,
    replacesBillId: b.replacesBillId,
    replacedByBillId: b.replacedByBillId,
    notes: b.notes,
    items: b.items.map((it) => ({
      id: it.id,
      productId: it.productId,
      productName: it.productName,
      sku: it.sku,
      hsnCode: it.hsnCode,
      unit: it.unit,
      qtyMilli: it.qtyMilli.toString(),
      returnedQtyMilli: it.returnedQtyMilli.toString(),
      unitCostExGstPaise: it.unitCostExGstPaise.toString(),
      gstRatePercent: it.gstRatePercent,
      taxablePaise: it.taxablePaise.toString(),
      cgstPaise: it.cgstPaise.toString(),
      sgstPaise: it.sgstPaise.toString(),
      igstPaise: it.igstPaise.toString(),
      allocatedAdditionalCostPaise: it.allocatedAdditionalCostPaise.toString(),
      capitalizedCostPaise: it.capitalizedCostPaise.toString(),
      landedUnitCostPaise: it.landedUnitCostPaise.toString(),
      lineTotalPaise: it.lineTotalPaise.toString(),
      batchNumber: it.batchNumber,
      expiryDate: it.expiryDate ? it.expiryDate.toISOString().slice(0, 10) : null,
      inventoryLotId: it.inventoryLotId,
    })),
    returns: b.returns.map((r) => ({
      id: r.id,
      returnNumber: r.returnNumber,
      returnDate: r.returnDate.toISOString().slice(0, 10),
      taxablePaise: r.taxablePaise.toString(),
      totalGstPaise: r.totalGstPaise.toString(),
      itcReversedPaise: r.itcReversedPaise.toString(),
      inventoryReversedPaise: r.inventoryReversedPaise.toString(),
      grandTotalPaise: r.grandTotalPaise.toString(),
      settlementMethod: r.settlementMethod,
      reason: r.reason,
      journalEntryId: r.journalEntryId,
      items: r.items.map((ri) => ({
        id: ri.id,
        purchaseBillItemId: ri.purchaseBillItemId,
        productId: ri.productId,
        productName: ri.productName,
        unit: ri.unit,
        qtyMilli: ri.qtyMilli.toString(),
        taxablePaise: ri.taxablePaise.toString(),
        cgstPaise: ri.cgstPaise.toString(),
        sgstPaise: ri.sgstPaise.toString(),
        igstPaise: ri.igstPaise.toString(),
        inventoryReversedPaise: ri.inventoryReversedPaise.toString(),
        lineTotalPaise: ri.lineTotalPaise.toString(),
      })),
    })),
  };
}

export async function listPurchasesForShop(params: { shopId: string; search?: string }) {
  const q = params.search?.trim() ?? '';
  const bills = await prisma.purchaseBill.findMany({
    where: {
      shopId: params.shopId,
      ...(q
        ? {
            OR: [
              { billNumber: { contains: q } },
              { supplierInvoiceNo: { contains: q } },
              { supplierName: { contains: q } },
            ],
          }
        : {}),
    },
    include: { items: true, returns: { include: { items: true } } },
    orderBy: [{ billDate: 'desc' }, { createdAt: 'desc' }],
    take: 200,
  });

  const postedIds = bills.filter((b) => b.status === 'POSTED').map((b) => b.id);
  const openMap = postedIds.length > 0
    ? await getPurchaseBillOpenBalances(prisma, params.shopId, postedIds)
    : new Map<string, bigint>();

  let totalPurchasesPaise = 0n;
  let totalItcPaise = 0n;
  let totalPayablePaise = 0n;
  let totalReturnsPaise = 0n;

  for (const b of bills) {
    if (b.status !== 'POSTED') continue;
    totalPurchasesPaise += b.grandTotalPaise;
    totalItcPaise += b.itcRecoverable ? b.totalGstPaise : 0n;
    totalPayablePaise += openMap.get(b.id) ?? 0n;
    for (const r of b.returns) {
      totalReturnsPaise += r.grandTotalPaise;
      totalItcPaise -= r.itcReversedPaise;
    }
  }

  return {
    summary: {
      billCount: bills.filter((b) => b.status === 'POSTED').length,
      totalPurchasesPaise: totalPurchasesPaise.toString(),
      totalItcPaise: totalItcPaise.toString(),
      totalPayablePaise: totalPayablePaise.toString(),
      totalReturnsPaise: totalReturnsPaise.toString(),
    },
    bills: bills.map((b) => ({
      ...serializePurchaseBill(b),
      openPayablePaise: b.status === 'POSTED' ? (openMap.get(b.id) ?? 0n).toString() : '0',
    })),
  };
}

export async function getPurchaseBillForShop(shopId: string, billId: string) {
  const bill = await prisma.purchaseBill.findFirst({
    where: { id: billId, shopId },
    include: { items: true, returns: { include: { items: true } } },
  });
  if (!bill) {
    throw new PurchaseError('Purchase bill not found in this shop.', 404);
  }
  return serializePurchaseBill(bill);
}
