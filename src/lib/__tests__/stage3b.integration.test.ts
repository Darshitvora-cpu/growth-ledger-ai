import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { createSessionToken, hashPassword, SESSION_COOKIE_NAME } from '@/lib/auth';
import {
  CANONICAL_COA_CODES,
  getTrialBalanceForShop,
  seedChartOfAccounts,
} from '@/lib/accounting';
import { InventoryError } from '@/lib/inventory';
import { createProductForShop } from '@/lib/services/products';
import { createPartyForShop, getPartyLedgerForShop } from '@/lib/services/parties';
import { postPurchaseBillForShop } from '@/lib/services/purchases';
import {
  listSalesForShop,
  postSalesInvoiceForShop,
  postSalesReturnForShop,
  SalesError,
} from '@/lib/services/sales';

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

import { GET as getSalesRoute, POST as postSalesRoute } from '@/app/api/sales/route';
import { GET as getSaleByIdRoute } from '@/app/api/sales/[id]/route';
import { GET as getBarcodeRoute } from '@/app/api/products/barcode/[code]/route';

describe('Milestone 3B Integration Tests — Sales/POS, FIFO/WAvg COGS, GST, Returns & RBAC', () => {
  const createdUserIds: string[] = [];
  const createdShopIds: string[] = [];

  let ownerAId = '';
  let ownerBId = '';
  let ownerAToken = '';
  let ownerBToken = '';
  let cashierAToken = '';
  let invAToken = '';
  let shopAId = ''; // REGULAR + FIFO
  let shopBId = ''; // COMPOSITION + WEIGHTED_AVERAGE
  let customerAId = '';
  let interStateCustAId = '';
  let riceId = '';
  let compProdId = '';

  beforeAll(async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const passHash = await hashPassword('M3BPass@123');

    const ownerA = await prisma.user.create({
      data: {
        fullName: 'M3B Owner A',
        email: `m3b_a_${suffix}@test.local`,
        mobile: `88${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    const ownerB = await prisma.user.create({
      data: {
        fullName: 'M3B Owner B',
        email: `m3b_b_${suffix}@test.local`,
        mobile: `87${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    const cashierA = await prisma.user.create({
      data: {
        fullName: 'M3B Cashier A',
        email: `m3b_c_${suffix}@test.local`,
        mobile: `86${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    const invA = await prisma.user.create({
      data: {
        fullName: 'M3B Inv A',
        email: `m3b_i_${suffix}@test.local`,
        mobile: `85${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    ownerAId = ownerA.id;
    ownerBId = ownerB.id;
    createdUserIds.push(ownerA.id, ownerB.id, cashierA.id, invA.id);

    const shopA = await prisma.shop.create({
      data: {
        name: `M3B FIFO Retail ${suffix}`,
        state: 'Maharashtra',
        gstin: '27AABCS1429B1ZS',
        gstRegistrationType: 'REGULAR',
        costingMethod: 'FIFO',
        members: {
          create: [
            { userId: ownerA.id, role: 'OWNER' },
            { userId: cashierA.id, role: 'CASHIER' },
            { userId: invA.id, role: 'INVENTORY_STAFF' },
          ],
        },
      },
    });
    const shopB = await prisma.shop.create({
      data: {
        name: `M3B WAVG Comp ${suffix}`,
        state: 'Gujarat',
        gstRegistrationType: 'COMPOSITION',
        costingMethod: 'WEIGHTED_AVERAGE',
        members: { create: { userId: ownerB.id, role: 'OWNER' } },
      },
    });
    shopAId = shopA.id;
    shopBId = shopB.id;
    createdShopIds.push(shopAId, shopBId);

    await seedChartOfAccounts(prisma, shopAId);
    await seedChartOfAccounts(prisma, shopBId);

    ownerAToken = await createSessionToken({ userId: ownerA.id, activeShopId: shopAId });
    ownerBToken = await createSessionToken({ userId: ownerB.id, activeShopId: shopBId });
    cashierAToken = await createSessionToken({ userId: cashierA.id, activeShopId: shopAId });
    invAToken = await createSessionToken({ userId: invA.id, activeShopId: shopAId });

    const custA = await createPartyForShop({
      shopId: shopAId,
      actorUserId: ownerA.id,
      partyType: 'CUSTOMER',
      name: 'Ramesh Retail',
      state: 'Maharashtra',
      gstin: '27XYZAB1234C1Z9',
      creditLimit: '0',
      paymentTermsDays: 15,
      openingBalanceAmount: '0',
      openingBalanceDirection: 'NONE',
    });
    customerAId = custA.id;

    const custInter = await createPartyForShop({
      shopId: shopAId,
      actorUserId: ownerA.id,
      partyType: 'CUSTOMER',
      name: 'Ahmedabad Mart',
      state: 'Maharashtra', // intentionally mismatched; GSTIN 24 triggers IGST
      gstin: '24AABCS1429B1ZS',
      creditLimit: '0',
      paymentTermsDays: 15,
      openingBalanceAmount: '0',
      openingBalanceDirection: 'NONE',
    });
    interStateCustAId = custInter.id;

    // Rice in Shop A (FIFO): Lot 1 = 10 kg @ ₹100, Lot 2 = 10 kg @ ₹120
    const rice = await createProductForShop({
      shopId: shopAId,
      actorUserId: ownerA.id,
      name: 'Premium Rice 1kg',
      categoryName: 'Grocery & Staples',
      barcode: '8909998887771',
      unit: 'kg',
      purchasePrice: '100.00',
      sellingPrice: '150.00',
      gstRatePercent: 5,
      taxInclusive: false,
      openingStock: '10',
      minStock: '2',
    });
    riceId = rice.id;

    await postPurchaseBillForShop({
      shopId: shopAId,
      actorUserId: ownerA.id,
      supplierInvoiceNo: 'SUP-RICE-2',
      paymentMethod: 'CASH',
      items: [{ productId: riceId, quantity: '10', unitCostExGst: '120.00' }],
    });

    // Biscuit box in Shop B (WAVG + COMPOSITION): Lot 1 = 10 @ ₹100, Lot 2 = 10 @ ₹140 (avg ₹120)
    const compProd = await createProductForShop({
      shopId: shopBId,
      actorUserId: ownerB.id,
      name: 'Family Biscuit Box',
      categoryName: 'Snacks',
      barcode: '8901112223334',
      unit: 'box',
      purchasePrice: '100.00',
      sellingPrice: '180.00',
      gstRatePercent: 12,
      taxInclusive: true,
      openingStock: '10',
      minStock: '1',
    });
    compProdId = compProd.id;

    await postPurchaseBillForShop({
      shopId: shopBId,
      actorUserId: ownerB.id,
      supplierInvoiceNo: 'CMP-BIS-2',
      paymentMethod: 'CASH',
      items: [{ productId: compProdId, quantity: '10', unitCostExGst: '140.00' }],
    });
  });

  afterAll(async () => {
    mockCookieToken = undefined;
    if (createdShopIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { shopId: { in: createdShopIds } } });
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

  it('posts FIFO cash sale with discount before GST, separates 4001/2100/5001, and prevents duplicates', async () => {
    // 12 kg @ ₹150 = ₹1800, discount ₹100 -> taxable ₹1700, 5% GST = ₹85 (CGST ₹42.50, SGST ₹42.50)
    // Grand total = ₹1785.00; FIFO COGS = 10*100 + 2*120 = ₹1240.00
    const inv = await postSalesInvoiceForShop({
      shopId: shopAId,
      actorUserId: ownerAId,
      invoiceDate: '2026-04-12',
      isTaxInclusive: false,
      paymentMethod: 'CASH',
      idempotencyKey: 'idem-sale-1',
      items: [{ productId: riceId, quantity: '12', unitPrice: '150.00', discountAmount: '100.00' }],
    });

    expect(inv.taxablePaise).toBe(170000n);
    expect(inv.cgstPaise).toBe(4250n);
    expect(inv.sgstPaise).toBe(4250n);
    expect(inv.grandTotalPaise).toBe(178500n);
    expect(inv.cogsPaise).toBe(124000n);

    // Duplicate idempotency key rejected
    await expect(
      postSalesInvoiceForShop({
        shopId: shopAId,
        actorUserId: ownerAId,
        isTaxInclusive: false,
        paymentMethod: 'CASH',
        idempotencyKey: 'idem-sale-1',
        items: [{ productId: riceId, quantity: '1' }],
      })
    ).rejects.toThrow(SalesError);

    // Insufficient stock blocked cleanly (only 8 kg left)
    await expect(
      postSalesInvoiceForShop({
        shopId: shopAId,
        actorUserId: ownerAId,
        isTaxInclusive: false,
        paymentMethod: 'CASH',
        items: [{ productId: riceId, quantity: '9' }],
      })
    ).rejects.toThrow(InventoryError);

    const tb = await getTrialBalanceForShop(prisma, shopAId);
    expect(tb.isBalanced).toBe(true);
    expect(tb.rows.find((r) => r.code === CANONICAL_COA_CODES.SALES_REVENUE)?.creditPaise).toBe(
      170000n
    );
    expect(tb.rows.find((r) => r.code === CANONICAL_COA_CODES.OUTPUT_GST)?.creditPaise).toBe(
      8500n
    );
    expect(tb.rows.find((r) => r.code === CANONICAL_COA_CODES.COGS)?.debitPaise).toBe(124000n);
  });

  it('posts partial-credit and inter-state IGST sales and updates customer receivable ledger (1100)', async () => {
    // 2 kg @ ₹150 tax-inclusive = ₹300, cash ₹100 + bank ₹50, AR due ₹150
    const partialInv = await postSalesInvoiceForShop({
      shopId: shopAId,
      actorUserId: ownerAId,
      customerId: customerAId,
      invoiceDate: '2026-04-12',
      isTaxInclusive: true,
      paymentMethod: 'PARTIAL',
      cashPaid: '100',
      bankPaid: '50',
      items: [{ productId: riceId, quantity: '2' }],
    });
    expect(partialInv.creditDuePaise).toBe(15000n);

    const custLedger = await getPartyLedgerForShop({ shopId: shopAId, partyId: customerAId });
    expect(custLedger.party.currentBalancePaise).toBe('15000');
    expect(custLedger.accountingCheck.isBalanced).toBe(true);

    // Inter-state GSTIN 24 vs 27 -> IGST
    const igstInv = await postSalesInvoiceForShop({
      shopId: shopAId,
      actorUserId: ownerAId,
      customerId: interStateCustAId,
      invoiceDate: '2026-04-13',
      isTaxInclusive: false,
      paymentMethod: 'CREDIT',
      items: [{ productId: riceId, quantity: '1', unitPrice: '150.00' }],
    });
    expect(igstInv.isInterState).toBe(true);
    expect(igstInv.igstPaise).toBe(750n);
    expect(igstInv.cgstPaise).toBe(0n);

    // Day-wise summary groups 2026-04-12 (2 bills) and 2026-04-13 (1 bill)
    const list = await listSalesForShop({ shopId: shopAId, includeCostAndProfit: true });
    expect(list.dailySummary.find((d) => d.date === '2026-04-12')?.billCount).toBe(2);
    expect(list.dailySummary.find((d) => d.date === '2026-04-13')?.billCount).toBe(1);
  });

  it('handles partial and final sales returns with exact cost-basis restoration, GST/COGS reversal, and guards', async () => {
    const inv = await postSalesInvoiceForShop({
      shopId: shopAId,
      actorUserId: ownerAId,
      customerId: customerAId,
      invoiceDate: '2026-04-14',
      isTaxInclusive: false,
      paymentMethod: 'CREDIT',
      items: [{ productId: riceId, quantity: '3', unitPrice: '150.00' }],
    });
    const lineId = inv.items[0].id;
    const riceBeforeRet = await prisma.product.findUniqueOrThrow({ where: { id: riceId } });

    // Partial return: 1 kg
    const ret1 = await postSalesReturnForShop({
      shopId: shopAId,
      invoiceId: inv.id,
      actorUserId: ownerAId,
      settlementMethod: 'CREDIT_ADJUSTMENT',
      reason: 'Customer changed mind',
      idempotencyKey: 'idem-sr-1',
      items: [{ salesInvoiceItemId: lineId, quantity: '1' }],
    });
    expect(ret1.taxablePaise).toBe(15000n);
    expect(ret1.totalGstPaise).toBe(750n);
    expect(ret1.cogsRestoredPaise).toBe(12000n);

    // Duplicate return idempotency & over-return blocked
    await expect(
      postSalesReturnForShop({
        shopId: shopAId,
        invoiceId: inv.id,
        actorUserId: ownerAId,
        settlementMethod: 'CASH',
        reason: 'Dup',
        idempotencyKey: 'idem-sr-1',
        items: [{ salesInvoiceItemId: lineId, quantity: '1' }],
      })
    ).rejects.toThrow(SalesError);

    await expect(
      postSalesReturnForShop({
        shopId: shopAId,
        invoiceId: inv.id,
        actorUserId: ownerAId,
        settlementMethod: 'CASH',
        reason: 'Too many',
        items: [{ salesInvoiceItemId: lineId, quantity: '3' }],
      })
    ).rejects.toThrow(SalesError);

    // Return remaining 2 kg -> exact full line restored
    const ret2 = await postSalesReturnForShop({
      shopId: shopAId,
      invoiceId: inv.id,
      actorUserId: ownerAId,
      settlementMethod: 'CREDIT_ADJUSTMENT',
      reason: 'Rest returned',
      items: [{ salesInvoiceItemId: lineId, quantity: '2' }],
    });
    expect(ret1.cogsRestoredPaise + ret2.cogsRestoredPaise).toBe(inv.cogsPaise);
    expect(ret1.grandTotalPaise + ret2.grandTotalPaise).toBe(inv.grandTotalPaise);

    const riceAfterRet = await prisma.product.findUniqueOrThrow({ where: { id: riceId } });
    expect(riceAfterRet.currentStockMilli).toBe(riceBeforeRet.currentStockMilli + 3000n);
    expect(riceAfterRet.stockValuePaise).toBe(riceBeforeRet.stockValuePaise + inv.cogsPaise);

    const tb = await getTrialBalanceForShop(prisma, shopAId);
    expect(tb.isBalanced).toBe(true);
  });

  it('uses WEIGHTED_AVERAGE COGS and zero Output GST for COMPOSITION shops', async () => {
    // 20 boxes total: 10@100 + 10@140 (plus 12% GST capitalized = 112 + 156.80 = 268.80 / 2 = 134.40 avg!)
    const prodBefore = await prisma.product.findUniqueOrThrow({ where: { id: compProdId } });
    const inv = await postSalesInvoiceForShop({
      shopId: shopBId,
      actorUserId: ownerBId,
      isTaxInclusive: true,
      paymentMethod: 'UPI',
      items: [{ productId: compProdId, quantity: '5' }],
    });
    expect(inv.gstEnabled).toBe(false);
    expect(inv.totalGstPaise).toBe(0n);
    expect(inv.taxablePaise).toBe(90000n);
    expect(inv.cogsPaise).toBe((prodBefore.stockValuePaise * 5000n + 10000n) / 20000n);

    const tb = await getTrialBalanceForShop(prisma, shopBId);
    expect(tb.isBalanced).toBe(true);
    expect(tb.rows.find((r) => r.code === CANONICAL_COA_CODES.OUTPUT_GST)?.creditPaise).toBe(0n);
  });

  it('masks COGS/profit from CASHIER, blocks INVENTORY_STAFF, isolates barcodes and cross-shop invoices', async () => {
    const listA = await listSalesForShop({ shopId: shopAId, includeCostAndProfit: true });
    const sampleInvId = listA.invoices[0].id;

    // CASHIER: barcode lookup succeeds without purchasePrice; sales GET masks cogs/profit
    mockCookieToken = cashierAToken;
    const bcRes = await getBarcodeRoute(
      new Request('http://localhost/api/products/barcode/8909998887771'),
      { params: Promise.resolve({ code: '8909998887771' }) }
    );
    expect(bcRes.status).toBe(200);
    const bcJson = await bcRes.json();
    expect(bcJson.product.purchasePricePaise).toBeNull();

    const cashierSales = await getSalesRoute(new Request('http://localhost/api/sales'));
    expect(cashierSales.status).toBe(200);
    const cashierJson = await cashierSales.json();
    expect(cashierJson.summary.cogsPaise).toBeNull();
    expect(cashierJson.summary.grossProfitPaise).toBeNull();
    expect(cashierJson.invoices[0].cogsPaise).toBeNull();

    // INVENTORY_STAFF blocked (403)
    mockCookieToken = invAToken;
    expect((await getSalesRoute(new Request('http://localhost/api/sales'))).status).toBe(403);
    expect(
      (
        await postSalesRoute(
          new Request('http://localhost/api/sales', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: [{ productId: riceId, quantity: '1' }] }),
          })
        )
      ).status
    ).toBe(403);

    // Cross-tenant invoice & barcode blocked (404)
    mockCookieToken = ownerBToken;
    expect(
      (
        await getSaleByIdRoute(new Request(`http://localhost/api/sales/${sampleInvId}`), {
          params: Promise.resolve({ id: sampleInvId }),
        })
      ).status
    ).toBe(404);
    expect(
      (
        await getBarcodeRoute(
          new Request('http://localhost/api/products/barcode/8909998887771'),
          { params: Promise.resolve({ code: '8909998887771' }) }
        )
      ).status
    ).toBe(404);

    // Owner A sees profit & COGS
    mockCookieToken = ownerAToken;
    const ownerRes = await getSalesRoute(new Request('http://localhost/api/sales'));
    expect(ownerRes.status).toBe(200);
    const ownerJson = await ownerRes.json();
    expect(ownerJson.summary.cogsPaise).not.toBeNull();
    expect(ownerJson.summary.grossProfitPaise).not.toBeNull();
  });
});
