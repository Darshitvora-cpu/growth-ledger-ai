import { prisma } from '@/lib/prisma';
import { CANONICAL_COA_CODES, getTrialBalanceForShop } from '@/lib/accounting';

export type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'custom';

export function resolveReportDateRange(params: {
  period?: string;
  from?: string;
  to?: string;
  anchorDate?: Date;
}): { period: ReportPeriod; startDate: Date; endDate: Date; label: string } {
  const period = (
    ['daily', 'weekly', 'monthly', 'quarterly', 'yearly', 'custom'].includes(params.period ?? '')
      ? params.period
      : 'monthly'
  ) as ReportPeriod;

  if (period === 'custom' && params.from && params.to) {
    const startDate = new Date(`${params.from}T00:00:00.000Z`);
    const endDate = new Date(`${params.to}T23:59:59.999Z`);
    if (!Number.isNaN(startDate.getTime()) && !Number.isNaN(endDate.getTime())) {
      return { period, startDate, endDate, label: `${params.from} to ${params.to}` };
    }
  }

  const anchor = params.anchorDate ?? new Date();
  const y = anchor.getUTCFullYear();
  const m = anchor.getUTCMonth();
  const d = anchor.getUTCDate();

  if (period === 'daily') {
    const startDate = new Date(Date.UTC(y, m, d, 0, 0, 0, 0));
    const endDate = new Date(Date.UTC(y, m, d, 23, 59, 59, 999));
    return { period, startDate, endDate, label: startDate.toISOString().slice(0, 10) };
  }

  if (period === 'weekly') {
    const dayOfWeek = anchor.getUTCDay();
    const diffToMon = (dayOfWeek + 6) % 7;
    const startDate = new Date(Date.UTC(y, m, d - diffToMon, 0, 0, 0, 0));
    const endDate = new Date(Date.UTC(y, m, d - diffToMon + 6, 23, 59, 59, 999));
    return {
      period,
      startDate,
      endDate,
      label: `${startDate.toISOString().slice(0, 10)} to ${endDate.toISOString().slice(0, 10)}`,
    };
  }

  if (period === 'quarterly') {
    const qStartMonth = Math.floor(m / 3) * 3;
    const startDate = new Date(Date.UTC(y, qStartMonth, 1, 0, 0, 0, 0));
    const endDate = new Date(Date.UTC(y, qStartMonth + 3, 0, 23, 59, 59, 999));
    const qNum = Math.floor(m / 3) + 1;
    return { period, startDate, endDate, label: `Q${qNum} ${y}` };
  }

  if (period === 'yearly') {
    // Indian Financial Year: Apr 1 - Mar 31
    const fyStartYear = m >= 3 ? y : y - 1;
    const startDate = new Date(Date.UTC(fyStartYear, 3, 1, 0, 0, 0, 0));
    const endDate = new Date(Date.UTC(fyStartYear + 1, 2, 31, 23, 59, 59, 999));
    return {
      period,
      startDate,
      endDate,
      label: `FY ${fyStartYear}-${String(fyStartYear + 1).slice(-2)}`,
    };
  }

  const startDate = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));
  const endDate = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999));
  return { period: 'monthly', startDate, endDate, label: `${y}-${String(m + 1).padStart(2, '0')}` };
}

export async function getFinancialReportsForShop(params: {
  shopId: string;
  period?: string;
  from?: string;
  to?: string;
}) {
  const range = resolveReportDateRange({
    period: params.period,
    from: params.from,
    to: params.to,
  });
  const dateWhere = { gte: range.startDate, lte: range.endDate };

  const [
    shop,
    trialBalance,
    periodLines,
    expensesInPeriod,
    purchasesInPeriod,
    purchaseReturnsInPeriod,
    salesInPeriod,
    salesReturnsInPeriod,
    parties,
    products,
  ] = await Promise.all([
    prisma.shop.findUniqueOrThrow({
      where: { id: params.shopId },
      select: { id: true, name: true, costingMethod: true, gstRegistrationType: true },
    }),
    getTrialBalanceForShop(prisma, params.shopId),
    prisma.journalLine.findMany({
      where: {
        journalEntry: { shopId: params.shopId, entryDate: dateWhere },
      },
      include: { account: { select: { code: true } } },
    }),
    prisma.expense.findMany({
      where: { shopId: params.shopId, status: 'POSTED', expenseDate: dateWhere },
      select: { classification: true, category: true, amountPaise: true, gstPaise: true, totalPaise: true, itcRecoverable: true },
    }),
    prisma.purchaseBill.findMany({
      where: { shopId: params.shopId, status: 'POSTED', billDate: dateWhere },
      select: { taxablePaise: true, additionalCostPaise: true, totalGstPaise: true, grandTotalPaise: true, itcRecoverable: true },
    }),
    prisma.purchaseReturn.findMany({
      where: { shopId: params.shopId, returnDate: dateWhere },
      select: { taxablePaise: true, itcReversedPaise: true, grandTotalPaise: true },
    }),
    prisma.salesInvoice.findMany({
      where: { shopId: params.shopId, status: 'POSTED', invoiceDate: dateWhere },
      select: { taxablePaise: true, totalGstPaise: true, grandTotalPaise: true, cogsPaise: true },
    }),
    prisma.salesReturn.findMany({
      where: { shopId: params.shopId, returnDate: dateWhere },
      select: { taxablePaise: true, totalGstPaise: true, grandTotalPaise: true, cogsRestoredPaise: true },
    }),
    prisma.party.findMany({
      where: { shopId: params.shopId, isActive: true },
      select: { id: true, name: true, partyType: true, currentBalancePaise: true },
      orderBy: { name: 'asc' },
    }),
    prisma.product.findMany({
      where: { shopId: params.shopId, isActive: true },
      select: { currentStockMilli: true, stockValuePaise: true },
    }),
  ]);

  // Period-scoped P&L strictly from posted GL journal lines (GST NEVER included in revenue!)
  const periodByCode = new Map<string, { dr: bigint; cr: bigint }>();
  for (const l of periodLines) {
    const cur = periodByCode.get(l.account.code) ?? { dr: 0n, cr: 0n };
    cur.dr += l.debitPaise;
    cur.cr += l.creditPaise;
    periodByCode.set(l.account.code, cur);
  }
  const getDrMinusCr = (code: string) => {
    const r = periodByCode.get(code);
    return r ? r.dr - r.cr : 0n;
  };
  const getCrMinusDr = (code: string) => {
    const r = periodByCode.get(code);
    return r ? r.cr - r.dr : 0n;
  };

  const grossSalesRevenuePaise = getCrMinusDr(CANONICAL_COA_CODES.SALES_REVENUE);
  const salesReturnsPaise = getDrMinusCr(CANONICAL_COA_CODES.SALES_RETURNS);
  const netSalesPaise = grossSalesRevenuePaise - salesReturnsPaise;
  const cogsPaise = getDrMinusCr(CANONICAL_COA_CODES.COGS);
  const grossProfitPaise = netSalesPaise - cogsPaise;
  const operatingExpensesPaise = getDrMinusCr(CANONICAL_COA_CODES.OPERATING_EXPENSES);
  const inventoryAdjustmentPaise = getDrMinusCr(CANONICAL_COA_CODES.INVENTORY_ADJUSTMENT);
  const financeCostPaise = getDrMinusCr(CANONICAL_COA_CODES.FINANCE_COST);
  const netProfitPaise =
    grossProfitPaise - operatingExpensesPaise - inventoryAdjustmentPaise - financeCostPaise;

  // Period purchase summary (net of purchase returns)
  const grossPurchasesTaxable = purchasesInPeriod.reduce((s, p) => s + p.taxablePaise, 0n);
  const purchaseAddCost = purchasesInPeriod.reduce((s, p) => s + p.additionalCostPaise, 0n);
  const purchaseRetTaxable = purchaseReturnsInPeriod.reduce((s, r) => s + r.taxablePaise, 0n);
  const netPurchasesPaise = grossPurchasesTaxable + purchaseAddCost - purchaseRetTaxable;

  // Expense breakdown by category (separate P&L vs Balance Sheet non-P&L)
  const expByCat = new Map<string, { category: string; classification: string; amountPaise: bigint }>();
  for (const e of expensesInPeriod) {
    const netAmt = e.itcRecoverable ? e.amountPaise : e.totalPaise;
    const key = `${e.classification}:${e.category}`;
    const cur = expByCat.get(key) ?? {
      category: e.category,
      classification: e.classification,
      amountPaise: 0n,
    };
    cur.amountPaise += netAmt;
    expByCat.set(key, cur);
  }
  const expenseBreakdown = Array.from(expByCat.values())
    .sort((a, b) => (a.amountPaise < b.amountPaise ? 1 : -1))
    .map((x) => ({
      category: x.category,
      classification: x.classification,
      amountPaise: x.amountPaise.toString(),
    }));

  // Cumulative Balance Sheet / Point-in-time accounts strictly from Trial Balance
  const tbNet = (code: string) =>
    trialBalance.rows.find((r) => r.code === code)?.netBalancePaise ?? 0n;

  const cashBalancePaise = tbNet(CANONICAL_COA_CODES.CASH);
  const bankBalancePaise = tbNet(CANONICAL_COA_CODES.BANK);
  const inventoryGlValuePaise = tbNet(CANONICAL_COA_CODES.INVENTORY);
  const inventorySubledgerValuePaise = products.reduce((s, p) => s + p.stockValuePaise, 0n);
  const gstInputCreditPaise = tbNet(CANONICAL_COA_CODES.INPUT_GST);
  const gstOutputPayablePaise = -tbNet(CANONICAL_COA_CODES.OUTPUT_GST);
  const netGstPayablePaise = gstOutputPayablePaise - gstInputCreditPaise;

  // Period GST movement
  const periodOutputGstPaise = -getDrMinusCr(CANONICAL_COA_CODES.OUTPUT_GST);
  const periodInputGstPaise = getDrMinusCr(CANONICAL_COA_CODES.INPUT_GST);

  // Party outstanding balances (from live PartyLedgerEntry-backed currentBalancePaise)
  const customerBalances = parties
    .filter((p) => p.currentBalancePaise > 0n)
    .map((p) => ({ id: p.id, name: p.name, amountPaise: p.currentBalancePaise.toString() }));
  const supplierBalances = parties
    .filter((p) => p.currentBalancePaise < 0n)
    .map((p) => ({ id: p.id, name: p.name, amountPaise: (-p.currentBalancePaise).toString() }));

  const totalCustomerReceivablesPaise = parties.reduce(
    (s, p) => s + (p.currentBalancePaise > 0n ? p.currentBalancePaise : 0n),
    0n
  );
  const totalSupplierPayablesPaise = parties.reduce(
    (s, p) => s + (p.currentBalancePaise < 0n ? -p.currentBalancePaise : 0n),
    0n
  );

  return {
    shop,
    range: {
      period: range.period,
      label: range.label,
      from: range.startDate.toISOString().slice(0, 10),
      to: range.endDate.toISOString().slice(0, 10),
    },
    profitAndLoss: {
      grossSalesRevenuePaise: grossSalesRevenuePaise.toString(),
      salesReturnsPaise: salesReturnsPaise.toString(),
      netSalesPaise: netSalesPaise.toString(),
      cogsPaise: cogsPaise.toString(),
      grossProfitPaise: grossProfitPaise.toString(),
      operatingExpensesPaise: operatingExpensesPaise.toString(),
      inventoryAdjustmentPaise: inventoryAdjustmentPaise.toString(),
      financeCostPaise: financeCostPaise.toString(),
      netProfitPaise: netProfitPaise.toString(),
    },
    salesSummary: {
      invoiceCount: salesInPeriod.length,
      returnCount: salesReturnsInPeriod.length,
      grossSalesBillingPaise: salesInPeriod.reduce((s, i) => s + i.grandTotalPaise, 0n).toString(),
      returnsBillingPaise: salesReturnsInPeriod.reduce((s, r) => s + r.grandTotalPaise, 0n).toString(),
    },
    purchaseSummary: {
      billCount: purchasesInPeriod.length,
      returnCount: purchaseReturnsInPeriod.length,
      netPurchasesPaise: netPurchasesPaise.toString(),
      grossPurchaseBillingPaise: purchasesInPeriod.reduce((s, p) => s + p.grandTotalPaise, 0n).toString(),
      returnsBillingPaise: purchaseReturnsInPeriod.reduce((s, r) => s + r.grandTotalPaise, 0n).toString(),
    },
    expenseBreakdown,
    balances: {
      cashBalancePaise: cashBalancePaise.toString(),
      bankBalancePaise: bankBalancePaise.toString(),
      customerReceivablesGlPaise: tbNet(CANONICAL_COA_CODES.ACCOUNTS_RECEIVABLE).toString(),
      customerReceivablesSubledgerPaise: totalCustomerReceivablesPaise.toString(),
      supplierPayablesGlPaise: (-tbNet(CANONICAL_COA_CODES.ACCOUNTS_PAYABLE)).toString(),
      supplierPayablesSubledgerPaise: totalSupplierPayablesPaise.toString(),
    },
    gstSummary: {
      periodOutputGstPaise: periodOutputGstPaise.toString(),
      periodInputGstPaise: periodInputGstPaise.toString(),
      periodNetGstPaise: (periodOutputGstPaise - periodInputGstPaise).toString(),
      cumulativeOutputGstPaise: gstOutputPayablePaise.toString(),
      cumulativeInputGstPaise: gstInputCreditPaise.toString(),
      cumulativeNetGstPayablePaise: netGstPayablePaise.toString(),
    },
    inventoryValuation: {
      costingMethod: shop.costingMethod,
      skuCount: products.length,
      totalQtyMilli: products.reduce((s, p) => s + p.currentStockMilli, 0n).toString(),
      glValuePaise: inventoryGlValuePaise.toString(),
      subledgerValuePaise: inventorySubledgerValuePaise.toString(),
      isReconciled: inventoryGlValuePaise === inventorySubledgerValuePaise,
    },
    customerBalances,
    supplierBalances,
    trialBalance: {
      totalDebitPaise: trialBalance.totalDebitPaise.toString(),
      totalCreditPaise: trialBalance.totalCreditPaise.toString(),
      isBalanced: trialBalance.isBalanced,
    },
  };
}
