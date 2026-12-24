import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { createSessionToken, hashPassword, SESSION_COOKIE_NAME } from '@/lib/auth';
import {
  getTrialBalanceForShop,
  seedChartOfAccounts,
} from '@/lib/accounting';
import { createProductForShop } from '@/lib/services/products';
import { createPartyForShop, getPartyLedgerForShop } from '@/lib/services/parties';
import { listPurchasesForShop, postPurchaseBillForShop, postPurchaseReturnForShop } from '@/lib/services/purchases';
import { listSalesForShop, postSalesInvoiceForShop, postSalesReturnForShop } from '@/lib/services/sales';
import {
  ExpenseError,
  postExpenseForShop,
  reverseExpenseForShop,
  updateExpenseForShop,
} from '@/lib/services/expenses';
import {
  PaymentError,
  postPartyPaymentForShop,
  reversePartyPaymentForShop,
} from '@/lib/services/payments';
import { getFinancialReportsForShop } from '@/lib/services/reports';

let mockCookieToken: string | undefined;
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === SESSION_COOKIE_NAME && mockCookieToken
        ? { name, value: mockCookieToken }
        : undefined,
    set: () => {},
    delete: () => {},
  }),
}));

import { GET as getExpensesRoute, POST as postExpensesRoute } from '@/app/api/expenses/route';
import { GET as getPaymentsRoute, POST as postPaymentsRoute } from '@/app/api/payments/route';
import { GET as getReportsRoute } from '@/app/api/reports/route';

describe('Milestone 3C Integration Tests — Expenses, Payments, Summary Fixes, Reports & RBAC', () => {
  const createdUserIds: string[] = [];
  const createdShopIds: string[] = [];

  let ownerAId = '';
  let ownerAToken = '';
  let cashierAToken = '';
  let accountantAToken = '';
  let shopAId = '';
  let shopBId = '';
  let custId = '';
  let suppId = '';
  let itemId = '';

  beforeAll(async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const passHash = await hashPassword('M3CPass@123');

    const ownerA = await prisma.user.create({
      data: {
        fullName: 'M3C Owner A',
        email: `m3c_a_${suffix}@test.local`,
        mobile: `84${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    const cashierA = await prisma.user.create({
      data: {
        fullName: 'M3C Cashier A',
        email: `m3c_c_${suffix}@test.local`,
        mobile: `83${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    const acctA = await prisma.user.create({
      data: {
        fullName: 'M3C Accountant A',
        email: `m3c_acct_${suffix}@test.local`,
        mobile: `82${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    ownerAId = ownerA.id;
    createdUserIds.push(ownerA.id, cashierA.id, acctA.id);

    const shopA = await prisma.shop.create({
      data: {
        name: `M3C Full Shop ${suffix}`,
        state: 'Maharashtra',
        gstin: '27AABCS1429B1ZS',
        gstRegistrationType: 'REGULAR',
        costingMethod: 'FIFO',
        members: {
          create: [
            { userId: ownerA.id, role: 'OWNER' },
            { userId: cashierA.id, role: 'CASHIER' },
            { userId: acctA.id, role: 'ACCOUNTANT' },
          ],
        },
      },
    });
    const shopB = await prisma.shop.create({
      data: {
        name: `M3C Other Shop ${suffix}`,
        state: 'Gujarat',
        costingMethod: 'FIFO',
      },
    });
    shopAId = shopA.id;
    shopBId = shopB.id;
    createdShopIds.push(shopAId, shopBId);

    await seedChartOfAccounts(prisma, shopAId);
    await seedChartOfAccounts(prisma, shopBId);

    ownerAToken = await createSessionToken({ userId: ownerA.id, activeShopId: shopAId });
    cashierAToken = await createSessionToken({ userId: cashierA.id, activeShopId: shopAId });
    accountantAToken = await createSessionToken({ userId: acctA.id, activeShopId: shopAId });

    const cust = await createPartyForShop({
      shopId: shopAId,
      actorUserId: ownerA.id,
      partyType: 'CUSTOMER',
      name: 'Customer One',
      state: 'Maharashtra',
      creditLimit: '0',
      paymentTermsDays: 15,
      openingBalanceAmount: '0',
      openingBalanceDirection: 'NONE',
    });
    custId = cust.id;

    const supp = await createPartyForShop({
      shopId: shopAId,
      actorUserId: ownerA.id,
      partyType: 'SUPPLIER',
      name: 'Supplier One',
      state: 'Maharashtra',
      creditLimit: '0',
      paymentTermsDays: 30,
      openingBalanceAmount: '0',
      openingBalanceDirection: 'NONE',
    });
    suppId = supp.id;

    const prod = await createProductForShop({
      shopId: shopAId,
      actorUserId: ownerA.id,
      name: 'Tea Pack 500g',
      categoryName: 'Grocery',
      unit: 'pkt',
      purchasePrice: '100.00',
      sellingPrice: '200.00',
      gstRatePercent: 5,
      taxInclusive: false,
      openingStock: '0',
      minStock: '1',
    });
    itemId = prod.id;
  });

  afterAll(async () => {
    mockCookieToken = undefined;
    if (createdShopIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.paymentAllocation.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.partyPayment.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.expense.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.expenseCategory.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.salesReturnItem.deleteMany({
        where: { salesReturn: { shopId: { in: createdShopIds } } },
      });
      await prisma.salesReturn.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.salesInvoiceItem.deleteMany({
        where: { salesInvoice: { shopId: { in: createdShopIds } } },
      });
      await prisma.salesInvoice.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.purchaseReturnItem.deleteMany({
        where: { purchaseReturn: { shopId: { in: createdShopIds } } },
      });
      await prisma.purchaseReturn.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.purchaseBillItem.deleteMany({
        where: { purchaseBill: { shopId: { in: createdShopIds } } },
      });
      await prisma.purchaseBill.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.partyLedgerEntry.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.stockMovement.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.inventoryLot.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.journalLine.deleteMany({
        where: { journalEntry: { shopId: { in: createdShopIds } } },
      });
      await prisma.journalEntry.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.account.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.party.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.product.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.productCategory.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.shopMember.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.shop.deleteMany({ where: { id: { in: createdShopIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it('reconciles expenses (excl. loan principal from P&L), returns, settlements, open-balance summaries, and financial reports', async () => {
    const today = new Date().toISOString().slice(0, 10);

    // 1. Purchase 10 pkt @ ₹100 + 5% GST = ₹1050 credit
    const bill = await postPurchaseBillForShop({
      shopId: shopAId,
      actorUserId: ownerAId,
      supplierId: suppId,
      supplierInvoiceNo: 'S1-001',
      billDate: today,
      paymentMethod: 'CREDIT',
      items: [{ productId: itemId, quantity: '10', unitCostExGst: '100.00' }],
    });

    // Return 2 pkt (₹210 payable adjusted) -> open payable = ₹840
    await postPurchaseReturnForShop({
      shopId: shopAId,
      billId: bill.id,
      actorUserId: ownerAId,
      returnDate: today,
      settlementMethod: 'PAYABLE_ADJUSTMENT',
      reason: 'Damaged packs',
      items: [{ purchaseBillItemId: bill.items[0].id, quantity: '2' }],
    });

    // Supplier payment ₹500 (₹400 allocated to bill, ₹100 advance!)
    const supPay = await postPartyPaymentForShop({
      shopId: shopAId,
      actorUserId: ownerAId,
      partyId: suppId,
      direction: 'PAYMENT',
      paymentMethod: 'BANK',
      paymentDate: today,
      amount: '500.00',
      idempotencyKey: 'idem-pay-1',
      allocations: [{ purchaseBillId: bill.id, amount: '400.00' }],
    });
    expect(supPay.unallocatedPaise).toBe(10000n);

    // Summary fix check: open payable on bill = 1050 - 210 - 400 = ₹440.00
    const pList = await listPurchasesForShop({ shopId: shopAId });
    expect(pList.summary.totalPayablePaise).toBe('44000');

    // 2. Credit sale 5 pkt @ ₹200 + 5% GST = ₹1050 (Revenue ₹1000, GST ₹50, COGS ₹500)
    const inv = await postSalesInvoiceForShop({
      shopId: shopAId,
      actorUserId: ownerAId,
      customerId: custId,
      invoiceDate: today,
      isTaxInclusive: false,
      paymentMethod: 'CREDIT',
      items: [{ productId: itemId, quantity: '5', unitPrice: '200.00' }],
    });

    // Return 1 pkt (₹210 AR credit) -> open invoice = ₹840
    await postSalesReturnForShop({
      shopId: shopAId,
      invoiceId: inv.id,
      actorUserId: ownerAId,
      returnDate: today,
      settlementMethod: 'CREDIT_ADJUSTMENT',
      reason: 'Extra item',
      items: [{ salesInvoiceItemId: inv.items[0].id, quantity: '1' }],
    });

    // Customer receipt ₹340 allocated -> open invoice = ₹500
    const rcpt = await postPartyPaymentForShop({
      shopId: shopAId,
      actorUserId: ownerAId,
      partyId: custId,
      direction: 'RECEIPT',
      paymentMethod: 'CASH',
      paymentDate: today,
      amount: '340.00',
      idempotencyKey: 'idem-rcpt-1',
      allocations: [{ salesInvoiceId: inv.id, amount: '340.00' }],
    });

    // Duplicate & over-allocation guards
    await expect(
      postPartyPaymentForShop({
        shopId: shopAId,
        actorUserId: ownerAId,
        partyId: custId,
        direction: 'RECEIPT',
        paymentMethod: 'CASH',
        amount: '10.00',
        idempotencyKey: 'idem-rcpt-1',
      })
    ).rejects.toThrow(PaymentError);
    await expect(
      postPartyPaymentForShop({
        shopId: shopAId,
        actorUserId: ownerAId,
        partyId: custId,
        direction: 'RECEIPT',
        paymentMethod: 'CASH',
        amount: '600.00',
        allocations: [{ salesInvoiceId: inv.id, amount: '600.00' }],
      })
    ).rejects.toThrow(PaymentError);

    // Summary fix check: dailySummary creditPaise reflects open balance ₹500.00
    const sList = await listSalesForShop({ shopId: shopAId, includeCostAndProfit: true });
    expect(sList.dailySummary.find((d) => d.date === today)?.creditPaise).toBe('50000');

    // 3. Operating Expense ₹200 + ₹18 GST (recoverable ITC) & Loan Principal ₹1000 (NOT P&L!)
    const exp1 = await postExpenseForShop({
      shopId: shopAId,
      actorUserId: ownerAId,
      classification: 'OPERATING_EXPENSE',
      category: 'Internet & Phone',
      expenseDate: today,
      amount: '200.00',
      gstAmount: '18.00',
      paymentMethod: 'BANK',
      idempotencyKey: 'idem-exp-1',
    });
    await expect(
      postExpenseForShop({
        shopId: shopAId,
        actorUserId: ownerAId,
        classification: 'OPERATING_EXPENSE',
        category: 'Internet & Phone',
        amount: '200.00',
        paymentMethod: 'BANK',
        idempotencyKey: 'idem-exp-1',
      })
    ).rejects.toThrow(ExpenseError);

    await postExpenseForShop({
      shopId: shopAId,
      actorUserId: ownerAId,
      classification: 'LOAN_PRINCIPAL',
      category: 'Loan Principal Repayment',
      expenseDate: today,
      amount: '1000.00',
      paymentMethod: 'BANK',
    });

    // Replace expense cleanly (200 -> 100)
    await updateExpenseForShop({
      shopId: shopAId,
      expenseId: exp1.id,
      actorUserId: ownerAId,
      amount: '100.00',
      gstAmount: '18.00',
      reason: 'Invoice correction',
    });

    // Verify full P&L & Balance Sheet reconciliation:
    // Net Sales (ex-GST) = 1000 - 200 = ₹800.00
    // COGS = 500 - 100 = ₹400.00
    // Gross Profit = ₹400.00
    // Operating Expense = ₹100.00 (loan principal ₹1000 excluded!)
    // Net Profit = ₹300.00
    const report = await getFinancialReportsForShop({ shopId: shopAId, period: 'daily' });
    expect(report.trialBalance.isBalanced).toBe(true);
    expect(report.inventoryValuation.isReconciled).toBe(true);
    expect(report.profitAndLoss.netSalesPaise).toBe('80000');
    expect(report.profitAndLoss.cogsPaise).toBe('40000');
    expect(report.profitAndLoss.grossProfitPaise).toBe('40000');
    expect(report.profitAndLoss.operatingExpensesPaise).toBe('10000');
    expect(report.profitAndLoss.netProfitPaise).toBe('30000');
    expect(report.balances.customerReceivablesGlPaise).toBe('50000');
    expect(report.balances.customerReceivablesSubledgerPaise).toBe('50000');
    expect(report.balances.supplierPayablesGlPaise).toBe('34000'); // 440 open bill - 100 advance
    expect(report.balances.supplierPayablesSubledgerPaise).toBe('34000');

    // Reversing customer receipt restores open invoice balance back to ₹840
    await reversePartyPaymentForShop({
      shopId: shopAId,
      paymentId: rcpt.id,
      actorUserId: ownerAId,
      reason: 'Cheque bounced',
    });
    const custLedger = await getPartyLedgerForShop({ shopId: shopAId, partyId: custId });
    expect(custLedger.party.currentBalancePaise).toBe('84000');
    expect(custLedger.accountingCheck.isBalanced).toBe(true);

    // Reverse loan principal cleanly
    const loanExp = await prisma.expense.findFirstOrThrow({
      where: { shopId: shopAId, classification: 'LOAN_PRINCIPAL' },
    });
    await reverseExpenseForShop({
      shopId: shopAId,
      expenseId: loanExp.id,
      actorUserId: ownerAId,
      reason: 'Posted to wrong shop',
    });

    const tbFinal = await getTrialBalanceForShop(prisma, shopAId);
    expect(tbFinal.isBalanced).toBe(true);
  });

  it('enforces RBAC on expenses, payments, and reports routes', async () => {
    // CASHIER blocked from all 3
    mockCookieToken = cashierAToken;
    expect((await getExpensesRoute(new Request('http://localhost/api/expenses'))).status).toBe(403);
    expect((await getPaymentsRoute(new Request('http://localhost/api/payments'))).status).toBe(403);
    expect((await getReportsRoute(new Request('http://localhost/api/reports'))).status).toBe(403);

    // ACCOUNTANT read-only: GET allowed, POST blocked (403)
    mockCookieToken = accountantAToken;
    expect((await getExpensesRoute(new Request('http://localhost/api/expenses'))).status).toBe(200);
    expect((await getPaymentsRoute(new Request('http://localhost/api/payments'))).status).toBe(200);
    expect((await getReportsRoute(new Request('http://localhost/api/reports'))).status).toBe(200);
    expect(
      (
        await postExpensesRoute(
          new Request('http://localhost/api/expenses', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ category: 'Rent', amount: '100', paymentMethod: 'CASH' }),
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await postPaymentsRoute(
          new Request('http://localhost/api/payments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              partyId: custId,
              direction: 'RECEIPT',
              paymentMethod: 'CASH',
              amount: '100',
            }),
          })
        )
      ).status
    ).toBe(403);

    // OWNER allowed
    mockCookieToken = ownerAToken;
    expect((await getReportsRoute(new Request('http://localhost/api/reports?period=yearly'))).status).toBe(200);
  });
});
