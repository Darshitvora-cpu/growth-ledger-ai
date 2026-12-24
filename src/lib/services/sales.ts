import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { recordAuditLog } from '@/lib/audit';
import {
  CANONICAL_COA_CODES,
  ensureAccountByCode,
  postBalancedJournal,
  type JournalLineInput,
} from '@/lib/accounting';
import { computeGstBreakup, isInterStateSupply } from '@/lib/gst';
import { formatQty, qtyToMilli, rupeesToPaise } from '@/lib/format';
import { computeLineCostPaise, computeWeightedUnitCostPaise, recordStockIn, recordStockOut } from '@/lib/inventory';
import { getSalesInvoiceOpenBalances } from './payments';

export class SalesError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface SaleItemInput {
  productId: string;
  quantity: string | number;
  unitPrice?: string | number;
  discountAmount?: string | number;
}

export interface CreateSaleInput {
  shopId: string;
  actorUserId: string;
  customerId?: string | null;
  customerName?: string;
  customerMobile?: string;
  placeOfSupply?: string;
  invoiceDate?: string;
  isTaxInclusive: boolean;
  paymentMethod: 'CASH' | 'UPI' | 'CARD' | 'CREDIT' | 'SPLIT' | 'PARTIAL';
  cashPaid?: string | number;
  bankPaid?: string | number;
  idempotencyKey?: string;
  notes?: string;
  items: SaleItemInput[];
}

export interface CreateSalesReturnInput {
  shopId: string;
  invoiceId: string;
  actorUserId: string;
  returnDate?: string;
  settlementMethod: 'CASH' | 'BANK' | 'CREDIT_ADJUSTMENT';
  reason: string;
  idempotencyKey?: string;
  items: Array<{
    salesInvoiceItemId: string;
    quantity: string | number;
  }>;
}

export function resolveSalePaymentSplit(params: {
  paymentMethod: 'CASH' | 'UPI' | 'CARD' | 'CREDIT' | 'SPLIT' | 'PARTIAL';
  grandTotalPaise: bigint;
  customerId?: string | null;
  cashPaidInput?: string | number;
  bankPaidInput?: string | number;
}): { cashPaidPaise: bigint; bankPaidPaise: bigint; creditDuePaise: bigint } {
  const { paymentMethod, grandTotalPaise, customerId } = params;

  if (paymentMethod === 'CASH') {
    return { cashPaidPaise: grandTotalPaise, bankPaidPaise: 0n, creditDuePaise: 0n };
  }
  if (paymentMethod === 'UPI' || paymentMethod === 'CARD') {
    return { cashPaidPaise: 0n, bankPaidPaise: grandTotalPaise, creditDuePaise: 0n };
  }
  if (paymentMethod === 'CREDIT') {
    if (!customerId) {
      throw new SalesError('Select a customer for credit sales.');
    }
    return { cashPaidPaise: 0n, bankPaidPaise: 0n, creditDuePaise: grandTotalPaise };
  }

  const cashPaidPaise = rupeesToPaise(params.cashPaidInput ?? '0');
  const bankPaidPaise = rupeesToPaise(params.bankPaidInput ?? '0');
  const paidNow = cashPaidPaise + bankPaidPaise;

  if (paymentMethod === 'SPLIT') {
    if (paidNow !== grandTotalPaise) {
      throw new SalesError('For Split payment, Cash + UPI/Card must equal the Grand Total.');
    }
    return { cashPaidPaise, bankPaidPaise, creditDuePaise: 0n };
  }

  if (!customerId) {
    throw new SalesError('Select a customer for partial-credit sales.');
  }
  if (paidNow <= 0n || paidNow >= grandTotalPaise) {
    throw new SalesError(
      'For Partial payment, paid amount must be greater than ₹0 and less than Grand Total.'
    );
  }
  return { cashPaidPaise, bankPaidPaise, creditDuePaise: grandTotalPaise - paidNow };
}

function parseDateOrDefault(input: string | undefined, label: string): Date {
  const trimmed = input?.trim();
  if (!trimmed) return new Date();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T00:00:00.000Z`)
    : new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new SalesError(`Invalid ${label}.`);
  }
  return parsed;
}

function proportionalPart(total: bigint, partQty: bigint, baseQty: bigint): bigint {
  if (total <= 0n || partQty <= 0n || baseQty <= 0n) return 0n;
  return (total * partQty + baseQty / 2n) / baseQty;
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

export async function postSalesInvoiceForShop(input: CreateSaleInput) {
  return prisma.$transaction(async (tx) => {
    const cleanIdempotencyKey = input.idempotencyKey?.trim() || null;
    if (cleanIdempotencyKey) {
      const existing = await tx.salesInvoice.findUnique({
        where: {
          shopId_idempotencyKey: { shopId: input.shopId, idempotencyKey: cleanIdempotencyKey },
        },
        select: { invoiceNumber: true },
      });
      if (existing) {
        throw new SalesError(
          `Duplicate sale submission detected (already posted as ${existing.invoiceNumber}).`,
          409
        );
      }
    }

    const shop = await tx.shop.findUniqueOrThrow({
      where: { id: input.shopId },
      select: { id: true, state: true, gstin: true, gstRegistrationType: true, costingMethod: true },
    });

    let customerId: string | null = input.customerId?.trim() || null;
    let customerName = input.customerName?.trim() || 'Walk-in Customer';
    let customerMobile = input.customerMobile?.trim() || null;
    let customerGstin: string | null = null;
    let placeOfSupply = input.placeOfSupply?.trim() || shop.state;

    if (customerId) {
      const customer = await tx.party.findFirst({
        where: {
          id: customerId,
          shopId: input.shopId,
          isActive: true,
          partyType: { in: ['CUSTOMER', 'BOTH'] },
        },
      });
      if (!customer) {
        throw new SalesError('Selected customer was not found in this shop.', 404);
      }
      customerId = customer.id;
      customerName = customer.name;
      customerMobile = customer.mobile;
      customerGstin = customer.gstin;
      if (!input.placeOfSupply?.trim() && customer.state) {
        placeOfSupply = customer.state;
      }
    }

    const interState = isInterStateSupply(shop.state, placeOfSupply, {
      shopGstin: shop.gstin,
      partyGstin: customerGstin,
    });
    const gstEnabled = shop.gstRegistrationType === 'REGULAR';
    const invoiceDate = parseDateOrDefault(input.invoiceDate, 'invoice date');

    if (input.items.length === 0) {
      throw new SalesError('Add at least one item to the invoice.');
    }

    let totalDiscountPaise = 0n;
    let totalTaxablePaise = 0n;
    let totalCgstPaise = 0n;
    let totalSgstPaise = 0n;
    let totalIgstPaise = 0n;
    let totalGstPaise = 0n;
    let grandTotalPaise = 0n;
    let totalCogsPaise = 0n;

    const preparedItems: Array<{
      productId: string;
      productName: string;
      sku: string;
      barcode: string | null;
      hsnCode: string | null;
      unit: string;
      qtyMilli: bigint;
      unitPricePaise: bigint;
      discountPaise: bigint;
      gstRatePercent: number;
      taxablePaise: bigint;
      cgstPaise: bigint;
      sgstPaise: bigint;
      igstPaise: bigint;
      lineTotalPaise: bigint;
      cogsPaise: bigint;
      stockOutMovId: string;
    }> = [];

    for (const item of input.items) {
      const product = await tx.product.findFirst({
        where: { id: item.productId, shopId: input.shopId, isActive: true },
      });
      if (!product) {
        throw new SalesError('One of the selected products was not found in this shop.', 404);
      }

      const qtyMilli = qtyToMilli(item.quantity);
      if (qtyMilli <= 0n) {
        throw new SalesError(`Quantity for "${product.name}" must be greater than zero.`);
      }

      const unitPricePaise =
        item.unitPrice !== undefined ? rupeesToPaise(item.unitPrice) : product.sellingPricePaise;
      if (unitPricePaise <= 0n) {
        throw new SalesError(`Selling price for "${product.name}" must be greater than zero.`);
      }

      const grossPaise = computeLineCostPaise(qtyMilli, unitPricePaise);
      const discountPaise = rupeesToPaise(item.discountAmount ?? '0');
      if (discountPaise < 0n || discountPaise >= grossPaise) {
        throw new SalesError(
          `Discount for "${product.name}" must be less than the line amount.`
        );
      }

      // Per Indian GST valuation rules, trade discounts apply before GST calculation
      const discountedBasePaise = grossPaise - discountPaise;
      const gst = computeGstBreakup({
        baseAmountPaise: discountedBasePaise,
        gstRatePercent: product.gstRatePercent,
        isTaxInclusive: input.isTaxInclusive,
        isInterState: interState,
        gstEnabled,
      });

      const stockOut = await recordStockOut(tx, {
        shopId: input.shopId,
        productId: product.id,
        qtyMilli,
        sourceType: 'SALE',
        note: `POS Sale to ${customerName}`,
        actorUserId: input.actorUserId,
      });

      totalDiscountPaise += discountPaise;
      totalTaxablePaise += gst.taxablePaise;
      totalCgstPaise += gst.cgstPaise;
      totalSgstPaise += gst.sgstPaise;
      totalIgstPaise += gst.igstPaise;
      totalGstPaise += gst.totalGstPaise;
      grandTotalPaise += gst.lineTotalPaise;
      totalCogsPaise += stockOut.totalCostPaise;

      preparedItems.push({
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        barcode: product.barcode,
        hsnCode: product.hsnCode,
        unit: product.unit,
        qtyMilli,
        unitPricePaise,
        discountPaise,
        gstRatePercent: gstEnabled ? product.gstRatePercent : 0,
        taxablePaise: gst.taxablePaise,
        cgstPaise: gst.cgstPaise,
        sgstPaise: gst.sgstPaise,
        igstPaise: gst.igstPaise,
        lineTotalPaise: gst.lineTotalPaise,
        cogsPaise: stockOut.totalCostPaise,
        stockOutMovId: stockOut.movement.id,
      });
    }

    const { cashPaidPaise, bankPaidPaise, creditDuePaise } = resolveSalePaymentSplit({
      paymentMethod: input.paymentMethod,
      grandTotalPaise,
      customerId,
      cashPaidInput: input.cashPaid,
      bankPaidInput: input.bankPaid,
    });

    const count = await tx.salesInvoice.count({ where: { shopId: input.shopId } });
    const invoiceNumber = `INV-${String(count + 1).padStart(5, '0')}`;

    const [cashAcc, bankAcc, arAcc, salesAcc, outputGstAcc, cogsAcc, invAcc] = await Promise.all([
      ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.CASH),
      ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.BANK),
      ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.ACCOUNTS_RECEIVABLE),
      ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.SALES_REVENUE),
      ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.OUTPUT_GST),
      ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.COGS),
      ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.INVENTORY),
    ]);

    const lines: JournalLineInput[] = [];
    if (cashPaidPaise > 0n) {
      lines.push({
        accountId: cashAcc.id,
        debitPaise: cashPaidPaise,
        creditPaise: 0n,
        narration: `Cash received (${invoiceNumber})`,
      });
    }
    if (bankPaidPaise > 0n) {
      lines.push({
        accountId: bankAcc.id,
        debitPaise: bankPaidPaise,
        creditPaise: 0n,
        narration: `UPI/Card/Bank received (${invoiceNumber})`,
      });
    }
    if (creditDuePaise > 0n) {
      lines.push({
        accountId: arAcc.id,
        debitPaise: creditDuePaise,
        creditPaise: 0n,
        narration: `Customer receivable — ${customerName} (${invoiceNumber})`,
      });
    }
    if (totalTaxablePaise > 0n) {
      lines.push({
        accountId: salesAcc.id,
        debitPaise: 0n,
        creditPaise: totalTaxablePaise,
        narration: `Sales revenue ex-GST (${invoiceNumber})`,
      });
    }
    if (totalGstPaise > 0n) {
      lines.push({
        accountId: outputGstAcc.id,
        debitPaise: 0n,
        creditPaise: totalGstPaise,
        narration: `Output GST liability (${invoiceNumber})`,
      });
    }
    if (totalCogsPaise > 0n) {
      lines.push({
        accountId: cogsAcc.id,
        debitPaise: totalCogsPaise,
        creditPaise: 0n,
        narration: `COGS — ${shop.costingMethod} (${invoiceNumber})`,
      });
      lines.push({
        accountId: invAcc.id,
        debitPaise: 0n,
        creditPaise: totalCogsPaise,
        narration: `Inventory reduction (${invoiceNumber})`,
      });
    }

    const je = await postBalancedJournal(tx, {
      shopId: input.shopId,
      entryDate: invoiceDate,
      sourceType: 'SALE',
      description: `Sales Invoice ${invoiceNumber} — ${customerName} (${input.paymentMethod})`,
      createdByUserId: input.actorUserId,
      lines,
    });

    const invoice = await tx.salesInvoice.create({
      data: {
        shopId: input.shopId,
        invoiceNumber,
        invoiceDate,
        customerId,
        customerName,
        customerMobile,
        customerGstin,
        placeOfSupply,
        isInterState: interState,
        isTaxInclusive: input.isTaxInclusive,
        gstEnabled,
        discountPaise: totalDiscountPaise,
        taxablePaise: totalTaxablePaise,
        cgstPaise: totalCgstPaise,
        sgstPaise: totalSgstPaise,
        igstPaise: totalIgstPaise,
        totalGstPaise,
        grandTotalPaise,
        cogsPaise: totalCogsPaise,
        paymentMethod: input.paymentMethod,
        cashPaidPaise,
        bankPaidPaise,
        creditDuePaise,
        status: 'POSTED',
        journalEntryId: je.id,
        idempotencyKey: cleanIdempotencyKey,
        notes: input.notes?.trim() || null,
        createdByUserId: input.actorUserId,
        items: { create: preparedItems },
      },
      include: { items: true, returns: { include: { items: true } } },
    });

    // Link outward stock movements to invoice & journal
    for (const pi of preparedItems) {
      await tx.stockMovement.update({
        where: { id: pi.stockOutMovId },
        data: { sourceId: invoice.id, journalEntryId: je.id },
      });
    }

    // Update customer ledger on credit / partial-credit sales
    if (customerId && creditDuePaise > 0n) {
      await tx.partyLedgerEntry.create({
        data: {
          shopId: input.shopId,
          partyId: customerId,
          journalEntryId: je.id,
          entryType: 'SALE',
          voucherNo: invoiceNumber,
          entryDate: invoiceDate,
          description: `Sales Invoice ${invoiceNumber} (${input.paymentMethod})`,
          partyAccountCode: CANONICAL_COA_CODES.ACCOUNTS_RECEIVABLE,
          offsetAccountCode: CANONICAL_COA_CODES.SALES_REVENUE,
          partyDebitPaise: creditDuePaise,
          partyCreditPaise: 0n,
          offsetDebitPaise: 0n,
          offsetCreditPaise: creditDuePaise,
          isOpening: false,
          isReversed: false,
          createdByUserId: input.actorUserId,
        },
      });
      await recomputePartyBalance(tx, input.shopId, customerId);
    }

    await recordAuditLog(
      {
        shopId: input.shopId,
        actorUserId: input.actorUserId,
        action: 'SALE_POSTED',
        entityType: 'SalesInvoice',
        entityId: invoice.id,
        details: {
          invoiceNumber,
          customerName,
          paymentMethod: input.paymentMethod,
          grandTotalPaise: grandTotalPaise.toString(),
          taxablePaise: totalTaxablePaise.toString(),
          totalGstPaise: totalGstPaise.toString(),
          creditDuePaise: creditDuePaise.toString(),
          journalEntryId: je.id,
        },
      },
      tx
    );

    return invoice;
  });
}

export async function postSalesReturnForShop(input: CreateSalesReturnInput) {
  return prisma.$transaction(async (tx) => {
    const cleanIdempotencyKey = input.idempotencyKey?.trim() || null;
    if (cleanIdempotencyKey) {
      const existingByKey = await tx.salesReturn.findUnique({
        where: {
          shopId_idempotencyKey: { shopId: input.shopId, idempotencyKey: cleanIdempotencyKey },
        },
        select: { returnNumber: true },
      });
      if (existingByKey) {
        throw new SalesError(
          `Duplicate sales return detected (already posted as ${existingByKey.returnNumber}).`,
          409
        );
      }
    }

    const invoice = await tx.salesInvoice.findFirst({
      where: { id: input.invoiceId, shopId: input.shopId },
      include: { items: true, returns: { include: { items: true } } },
    });
    if (!invoice) {
      throw new SalesError('Sales invoice not found in this shop.', 404);
    }
    if (invoice.status !== 'POSTED') {
      throw new SalesError(`Cannot return items on reversed invoice ${invoice.invoiceNumber}.`, 409);
    }
    if (input.settlementMethod === 'CREDIT_ADJUSTMENT' && !invoice.customerId) {
      throw new SalesError('Credit adjustment is only available for named customer invoices.');
    }

    const reason = input.reason.trim();
    if (reason.length < 3) {
      throw new SalesError('Enter a reason for the sales return.');
    }
    const returnDate = parseDateOrDefault(input.returnDate, 'return date');

    const prevByItem = new Map<
      string,
      {
        qtyMilli: bigint;
        taxablePaise: bigint;
        cgstPaise: bigint;
        sgstPaise: bigint;
        igstPaise: bigint;
        lineTotalPaise: bigint;
        cogsPaise: bigint;
      }
    >();
    for (const prevRet of invoice.returns) {
      for (const ri of prevRet.items) {
        const cur = prevByItem.get(ri.salesInvoiceItemId) ?? {
          qtyMilli: 0n,
          taxablePaise: 0n,
          cgstPaise: 0n,
          sgstPaise: 0n,
          igstPaise: 0n,
          lineTotalPaise: 0n,
          cogsPaise: 0n,
        };
        cur.qtyMilli += ri.qtyMilli;
        cur.taxablePaise += ri.taxablePaise;
        cur.cgstPaise += ri.cgstPaise;
        cur.sgstPaise += ri.sgstPaise;
        cur.igstPaise += ri.igstPaise;
        cur.lineTotalPaise += ri.lineTotalPaise;
        cur.cogsPaise += ri.cogsPaise;
        prevByItem.set(ri.salesInvoiceItemId, cur);
      }
    }

    // Aggregate duplicate line IDs within the same request
    const requestedPerLine = new Map<string, bigint>();
    for (const reqItem of input.items) {
      const qtyMilli = qtyToMilli(reqItem.quantity);
      if (qtyMilli <= 0n) {
        throw new SalesError('Return quantity must be greater than zero.');
      }
      requestedPerLine.set(
        reqItem.salesInvoiceItemId,
        (requestedPerLine.get(reqItem.salesInvoiceItemId) ?? 0n) + qtyMilli
      );
    }

    let totalTaxable = 0n;
    let totalCgst = 0n;
    let totalSgst = 0n;
    let totalIgst = 0n;
    let totalGst = 0n;
    let grandTotal = 0n;
    let totalCogsRestored = 0n;

    const preparedItems: Array<{
      salesInvoiceItemId: string;
      productId: string;
      productName: string;
      unit: string;
      qtyMilli: bigint;
      taxablePaise: bigint;
      cgstPaise: bigint;
      sgstPaise: bigint;
      igstPaise: bigint;
      lineTotalPaise: bigint;
      cogsPaise: bigint;
      stockInMovId: string;
    }> = [];

    for (const [invItemId, qtyMilli] of requestedPerLine.entries()) {
      const invItem = invoice.items.find((i) => i.id === invItemId);
      if (!invItem) {
        throw new SalesError('Returned item does not belong to this sales invoice.', 404);
      }

      const prev = prevByItem.get(invItemId) ?? {
        qtyMilli: 0n,
        taxablePaise: 0n,
        cgstPaise: 0n,
        sgstPaise: 0n,
        igstPaise: 0n,
        lineTotalPaise: 0n,
        cogsPaise: 0n,
      };
      const remainingQty = invItem.qtyMilli - prev.qtyMilli;
      if (qtyMilli > remainingQty) {
        throw new SalesError(
          `Return quantity (${formatQty(qtyMilli, invItem.unit)}) exceeds remaining returnable quantity (${formatQty(remainingQty, invItem.unit)}) for "${invItem.productName}".`
        );
      }

      const isFinalReturn = qtyMilli === remainingQty;
      const cgst = isFinalReturn
        ? invItem.cgstPaise - prev.cgstPaise
        : proportionalPart(invItem.cgstPaise, qtyMilli, invItem.qtyMilli);
      const sgst = isFinalReturn
        ? invItem.sgstPaise - prev.sgstPaise
        : proportionalPart(invItem.sgstPaise, qtyMilli, invItem.qtyMilli);
      const igst = isFinalReturn
        ? invItem.igstPaise - prev.igstPaise
        : proportionalPart(invItem.igstPaise, qtyMilli, invItem.qtyMilli);
      const lineTotal = isFinalReturn
        ? invItem.lineTotalPaise - prev.lineTotalPaise
        : proportionalPart(invItem.lineTotalPaise, qtyMilli, invItem.qtyMilli);
      const gstTotal = cgst + sgst + igst;
      const taxable = isFinalReturn
        ? invItem.taxablePaise - prev.taxablePaise
        : lineTotal - gstTotal;
      const cogsPortion = isFinalReturn
        ? invItem.cogsPaise - prev.cogsPaise
        : proportionalPart(invItem.cogsPaise, qtyMilli, invItem.qtyMilli);

      // Restore inventory strictly at original sold cost basis (+ residual paise reconciliation)
      const unitCost = computeWeightedUnitCostPaise(invItem.cogsPaise, invItem.qtyMilli);
      const stockIn = await recordStockIn(tx, {
        shopId: input.shopId,
        productId: invItem.productId,
        qtyMilli,
        unitCostPaise: unitCost,
        sourceType: 'SALES_RETURN',
        sourceId: invoice.id,
        note: `Sales Return against ${invoice.invoiceNumber}: ${reason}`,
        actorUserId: input.actorUserId,
      });

      const computedInCost = computeLineCostPaise(qtyMilli, unitCost);
      const costDiff = cogsPortion - computedInCost;
      if (costDiff !== 0n) {
        const nextVal = stockIn.newValuePaise + costDiff;
        await tx.product.update({
          where: { id: invItem.productId },
          data: { stockValuePaise: nextVal >= 0n ? nextVal : 0n },
        });
        await tx.stockMovement.update({
          where: { id: stockIn.movement.id },
          data: {
            totalCostPaise: cogsPortion,
            balanceValPaise: nextVal >= 0n ? nextVal : 0n,
          },
        });
      }

      await tx.salesInvoiceItem.update({
        where: { id: invItem.id },
        data: { returnedQtyMilli: prev.qtyMilli + qtyMilli },
      });

      totalTaxable += taxable;
      totalCgst += cgst;
      totalSgst += sgst;
      totalIgst += igst;
      totalGst += gstTotal;
      grandTotal += lineTotal;
      totalCogsRestored += cogsPortion;

      preparedItems.push({
        salesInvoiceItemId: invItem.id,
        productId: invItem.productId,
        productName: invItem.productName,
        unit: invItem.unit,
        qtyMilli,
        taxablePaise: taxable,
        cgstPaise: cgst,
        sgstPaise: sgst,
        igstPaise: igst,
        lineTotalPaise: lineTotal,
        cogsPaise: cogsPortion,
        stockInMovId: stockIn.movement.id,
      });
    }

    const retCount = await tx.salesReturn.count({ where: { shopId: input.shopId } });
    const returnNumber = `SR-${String(retCount + 1).padStart(5, '0')}`;

    const settleCode =
      input.settlementMethod === 'CASH'
        ? CANONICAL_COA_CODES.CASH
        : input.settlementMethod === 'BANK'
        ? CANONICAL_COA_CODES.BANK
        : CANONICAL_COA_CODES.ACCOUNTS_RECEIVABLE;

    const [salesRetAcc, outGstAcc, settleAcc, invAcc, cogsAcc] = await Promise.all([
      ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.SALES_RETURNS),
      ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.OUTPUT_GST),
      ensureAccountByCode(tx, input.shopId, settleCode),
      ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.INVENTORY),
      ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.COGS),
    ]);

    const exactTaxable = grandTotal - totalGst;
    const lines: JournalLineInput[] = [];
    if (exactTaxable > 0n) {
      lines.push({
        accountId: salesRetAcc.id,
        debitPaise: exactTaxable,
        creditPaise: 0n,
        narration: `Sales return ex-GST (${returnNumber})`,
      });
    }
    if (totalGst > 0n) {
      lines.push({
        accountId: outGstAcc.id,
        debitPaise: totalGst,
        creditPaise: 0n,
        narration: `Output GST reversed (${returnNumber})`,
      });
    }
    lines.push({
      accountId: settleAcc.id,
      debitPaise: 0n,
      creditPaise: grandTotal,
      narration: `Sales return refund/adjustment (${returnNumber})`,
    });
    if (totalCogsRestored > 0n) {
      lines.push({
        accountId: invAcc.id,
        debitPaise: totalCogsRestored,
        creditPaise: 0n,
        narration: `Inventory restored at original cost (${returnNumber})`,
      });
      lines.push({
        accountId: cogsAcc.id,
        debitPaise: 0n,
        creditPaise: totalCogsRestored,
        narration: `COGS reversed (${returnNumber})`,
      });
    }

    const je = await postBalancedJournal(tx, {
      shopId: input.shopId,
      entryDate: returnDate,
      sourceType: 'ADJUSTMENT',
      sourceId: invoice.id,
      description: `Sales Return ${returnNumber} against ${invoice.invoiceNumber} (${reason})`,
      createdByUserId: input.actorUserId,
      lines,
    });

    const salesReturn = await tx.salesReturn.create({
      data: {
        shopId: input.shopId,
        returnNumber,
        returnDate,
        salesInvoiceId: invoice.id,
        customerId: invoice.customerId,
        customerName: invoice.customerName,
        taxablePaise: totalTaxable,
        cgstPaise: totalCgst,
        sgstPaise: totalSgst,
        igstPaise: totalIgst,
        totalGstPaise: totalGst,
        grandTotalPaise: grandTotal,
        cogsRestoredPaise: totalCogsRestored,
        settlementMethod: input.settlementMethod,
        reason,
        idempotencyKey: cleanIdempotencyKey,
        journalEntryId: je.id,
        createdByUserId: input.actorUserId,
        items: { create: preparedItems },
      },
      include: { items: true },
    });

    for (const pi of preparedItems) {
      await tx.stockMovement.update({
        where: { id: pi.stockInMovId },
        data: { sourceId: salesReturn.id, journalEntryId: je.id },
      });
    }

    // Update customer ledger when crediting AR (1100)
    if (input.settlementMethod === 'CREDIT_ADJUSTMENT' && invoice.customerId) {
      await tx.partyLedgerEntry.create({
        data: {
          shopId: input.shopId,
          partyId: invoice.customerId,
          journalEntryId: je.id,
          entryType: 'SALES_RETURN',
          voucherNo: returnNumber,
          entryDate: returnDate,
          description: `Sales Return ${returnNumber} vs ${invoice.invoiceNumber}: ${reason}`,
          partyAccountCode: CANONICAL_COA_CODES.ACCOUNTS_RECEIVABLE,
          offsetAccountCode: CANONICAL_COA_CODES.SALES_RETURNS,
          partyDebitPaise: 0n,
          partyCreditPaise: grandTotal,
          offsetDebitPaise: grandTotal,
          offsetCreditPaise: 0n,
          isOpening: false,
          isReversed: false,
          createdByUserId: input.actorUserId,
        },
      });
      await recomputePartyBalance(tx, input.shopId, invoice.customerId);
    }

    await recordAuditLog(
      {
        shopId: input.shopId,
        actorUserId: input.actorUserId,
        action: 'SALES_RETURNED',
        entityType: 'SalesReturn',
        entityId: salesReturn.id,
        details: {
          returnNumber,
          invoiceNumber: invoice.invoiceNumber,
          settlementMethod: input.settlementMethod,
          grandTotalPaise: grandTotal.toString(),
          totalGstPaise: totalGst.toString(),
          cogsRestoredPaise: totalCogsRestored.toString(),
          journalEntryId: je.id,
        },
      },
      tx
    );

    return salesReturn;
  });
}

export function serializeSalesInvoice(
  inv: Prisma.SalesInvoiceGetPayload<{
    include: { items: true; returns: { include: { items: true } } };
  }>,
  includeCostAndProfit: boolean
) {
  const grossProfit = inv.taxablePaise - inv.cogsPaise;
  return {
    id: inv.id,
    shopId: inv.shopId,
    invoiceNumber: inv.invoiceNumber,
    invoiceDate: inv.invoiceDate.toISOString().slice(0, 10),
    customerId: inv.customerId,
    customerName: inv.customerName,
    customerMobile: inv.customerMobile,
    customerGstin: inv.customerGstin,
    placeOfSupply: inv.placeOfSupply,
    isInterState: inv.isInterState,
    isTaxInclusive: inv.isTaxInclusive,
    gstEnabled: inv.gstEnabled,
    discountPaise: inv.discountPaise.toString(),
    taxablePaise: inv.taxablePaise.toString(),
    cgstPaise: inv.cgstPaise.toString(),
    sgstPaise: inv.sgstPaise.toString(),
    igstPaise: inv.igstPaise.toString(),
    totalGstPaise: inv.totalGstPaise.toString(),
    grandTotalPaise: inv.grandTotalPaise.toString(),
    cogsPaise: includeCostAndProfit ? inv.cogsPaise.toString() : null,
    grossProfitPaise: includeCostAndProfit ? grossProfit.toString() : null,
    paymentMethod: inv.paymentMethod,
    cashPaidPaise: inv.cashPaidPaise.toString(),
    bankPaidPaise: inv.bankPaidPaise.toString(),
    creditDuePaise: inv.creditDuePaise.toString(),
    status: inv.status,
    journalEntryId: inv.journalEntryId,
    notes: inv.notes,
    items: inv.items.map((it) => ({
      id: it.id,
      productId: it.productId,
      productName: it.productName,
      sku: it.sku,
      barcode: it.barcode,
      hsnCode: it.hsnCode,
      unit: it.unit,
      qtyMilli: it.qtyMilli.toString(),
      returnedQtyMilli: it.returnedQtyMilli.toString(),
      unitPricePaise: it.unitPricePaise.toString(),
      discountPaise: it.discountPaise.toString(),
      gstRatePercent: it.gstRatePercent,
      taxablePaise: it.taxablePaise.toString(),
      cgstPaise: it.cgstPaise.toString(),
      sgstPaise: it.sgstPaise.toString(),
      igstPaise: it.igstPaise.toString(),
      lineTotalPaise: it.lineTotalPaise.toString(),
      cogsPaise: includeCostAndProfit ? it.cogsPaise.toString() : null,
    })),
    returns: inv.returns.map((r) => ({
      id: r.id,
      returnNumber: r.returnNumber,
      returnDate: r.returnDate.toISOString().slice(0, 10),
      taxablePaise: r.taxablePaise.toString(),
      totalGstPaise: r.totalGstPaise.toString(),
      grandTotalPaise: r.grandTotalPaise.toString(),
      cogsRestoredPaise: includeCostAndProfit ? r.cogsRestoredPaise.toString() : null,
      settlementMethod: r.settlementMethod,
      reason: r.reason,
      journalEntryId: r.journalEntryId,
      items: r.items.map((ri) => ({
        id: ri.id,
        salesInvoiceItemId: ri.salesInvoiceItemId,
        productId: ri.productId,
        productName: ri.productName,
        unit: ri.unit,
        qtyMilli: ri.qtyMilli.toString(),
        taxablePaise: ri.taxablePaise.toString(),
        cgstPaise: ri.cgstPaise.toString(),
        sgstPaise: ri.sgstPaise.toString(),
        igstPaise: ri.igstPaise.toString(),
        lineTotalPaise: ri.lineTotalPaise.toString(),
        cogsPaise: includeCostAndProfit ? ri.cogsPaise.toString() : null,
      })),
    })),
  };
}

export async function listSalesForShop(params: {
  shopId: string;
  search?: string;
  dateFilter?: string;
  includeCostAndProfit: boolean;
}) {
  const q = params.search?.trim() ?? '';
  const dateFilter = params.dateFilter?.trim() ?? '';

  const invoices = await prisma.salesInvoice.findMany({
    where: {
      shopId: params.shopId,
      ...(q
        ? {
            OR: [
              { invoiceNumber: { contains: q } },
              { customerName: { contains: q } },
              { customerMobile: { contains: q } },
            ],
          }
        : {}),
    },
    include: { items: true, returns: { include: { items: true } } },
    orderBy: [{ invoiceDate: 'desc' }, { createdAt: 'desc' }],
    take: 200,
  });

  const postedIds = invoices.filter((i) => i.status === 'POSTED').map((i) => i.id);
  const openMap = postedIds.length > 0
    ? await getSalesInvoiceOpenBalances(prisma, params.shopId, postedIds)
    : new Map<string, bigint>();

  const dayMap = new Map<
    string,
    {
      date: string;
      billCount: number;
      taxablePaise: bigint;
      gstPaise: bigint;
      grandTotalPaise: bigint;
      cashPaise: bigint;
      bankPaise: bigint;
      creditPaise: bigint;
      cogsPaise: bigint;
    }
  >();

  let totalNetSalesPaise = 0n;
  let totalOutputGstPaise = 0n;
  let totalGrandPaise = 0n;
  let totalReturnsPaise = 0n;
  let totalCogsPaise = 0n;

  for (const inv of invoices) {
    if (inv.status !== 'POSTED') continue;
    const dayKey = inv.invoiceDate.toISOString().slice(0, 10);
    const cur = dayMap.get(dayKey) ?? {
      date: dayKey,
      billCount: 0,
      taxablePaise: 0n,
      gstPaise: 0n,
      grandTotalPaise: 0n,
      cashPaise: 0n,
      bankPaise: 0n,
      creditPaise: 0n,
      cogsPaise: 0n,
    };
    cur.billCount += 1;
    cur.taxablePaise += inv.taxablePaise;
    cur.gstPaise += inv.totalGstPaise;
    cur.grandTotalPaise += inv.grandTotalPaise;
    cur.cashPaise += inv.cashPaidPaise;
    cur.bankPaise += inv.bankPaidPaise;
    cur.creditPaise += openMap.get(inv.id) ?? 0n;
    cur.cogsPaise += inv.cogsPaise;
    dayMap.set(dayKey, cur);

    totalNetSalesPaise += inv.taxablePaise;
    totalOutputGstPaise += inv.totalGstPaise;
    totalGrandPaise += inv.grandTotalPaise;
    totalCogsPaise += inv.cogsPaise;

    for (const r of inv.returns) {
      totalReturnsPaise += r.grandTotalPaise;
      totalNetSalesPaise -= r.taxablePaise;
      totalOutputGstPaise -= r.totalGstPaise;
      totalCogsPaise -= r.cogsRestoredPaise;
    }
  }

  const filtered = dateFilter
    ? invoices.filter((inv) => inv.invoiceDate.toISOString().slice(0, 10) === dateFilter)
    : invoices;

  const dailySummary = Array.from(dayMap.values())
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .map((d) => ({
      date: d.date,
      billCount: d.billCount,
      taxablePaise: d.taxablePaise.toString(),
      gstPaise: d.gstPaise.toString(),
      grandTotalPaise: d.grandTotalPaise.toString(),
      cashPaise: d.cashPaise.toString(),
      bankPaise: d.bankPaise.toString(),
      creditPaise: d.creditPaise.toString(),
      grossProfitPaise: params.includeCostAndProfit
        ? (d.taxablePaise - d.cogsPaise).toString()
        : null,
    }));

  return {
    summary: {
      invoiceCount: invoices.filter((i) => i.status === 'POSTED').length,
      netSalesExGstPaise: totalNetSalesPaise.toString(),
      netOutputGstPaise: totalOutputGstPaise.toString(),
      grossBillingPaise: totalGrandPaise.toString(),
      totalReturnsPaise: totalReturnsPaise.toString(),
      cogsPaise: params.includeCostAndProfit ? totalCogsPaise.toString() : null,
      grossProfitPaise: params.includeCostAndProfit
        ? (totalNetSalesPaise - totalCogsPaise).toString()
        : null,
    },
    dailySummary,
    invoices: filtered.map((inv) => serializeSalesInvoice(inv, params.includeCostAndProfit)),
  };
}

export async function getSalesInvoiceForShop(
  shopId: string,
  invoiceId: string,
  includeCostAndProfit: boolean
) {
  const inv = await prisma.salesInvoice.findFirst({
    where: { id: invoiceId, shopId },
    include: { items: true, returns: { include: { items: true } } },
  });
  if (!inv) {
    throw new SalesError('Sales invoice not found in this shop.', 404);
  }
  return serializeSalesInvoice(inv, includeCostAndProfit);
}
