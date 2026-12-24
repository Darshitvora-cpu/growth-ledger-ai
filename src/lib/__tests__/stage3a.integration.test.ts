import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { createSessionToken, hashPassword, SESSION_COOKIE_NAME } from '@/lib/auth';
import {
  CANONICAL_COA_CODES,
  getTrialBalanceForShop,
  seedChartOfAccounts,
} from '@/lib/accounting';
import { recordStockOut } from '@/lib/inventory';
import { createProductForShop } from '@/lib/services/products';
import { createPartyForShop, getPartyLedgerForShop } from '@/lib/services/parties';
import {
  listPurchasesForShop,
  postPurchaseBillForShop,
  postPurchaseReturnForShop,
  PurchaseError,
  updatePurchaseBillForShop,
} from '@/lib/services/purchases';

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

import { GET as getPurchasesRoute, POST as postPurchasesRoute } from '@/app/api/purchases/route';
import { GET as getPurchaseByIdRoute } from '@/app/api/purchases/[id]/route';
import { POST as postPurchaseReturnRoute } from '@/app/api/purchases/[id]/return/route';

describe('Milestone 3A Integration Tests — Purchases, ITC 1300, Lots, Returns, RBAC & Tenant Isolation', () => {
  const createdUserIds: string[] = [];
  const createdShopIds: string[] = [];

  let ownerAId = '';
  let ownerBId = '';
  let cashierAToken = '';
  let ownerAToken = '';
  let shopAId = ''; // REGULAR + FIFO
  let shopBId = ''; // COMPOSITION + WEIGHTED_AVERAGE
  let supplierAId = '';
  let interStateSupplierAId = '';
  let riceId = '';
  let oilId = '';
  let compProdId = '';

  beforeAll(async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const passHash = await hashPassword('M3APass@123');

    const ownerA = await prisma.user.create({
      data: {
        fullName: 'M3A Owner A',
        email: `m3a_a_${suffix}@test.local`,
        mobile: `91${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    const ownerB = await prisma.user.create({
      data: {
        fullName: 'M3A Owner B',
        email: `m3a_b_${suffix}@test.local`,
        mobile: `90${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    const cashierA = await prisma.user.create({
      data: {
        fullName: 'M3A Cashier A',
        email: `m3a_c_${suffix}@test.local`,
        mobile: `89${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    ownerAId = ownerA.id;
    ownerBId = ownerB.id;
    createdUserIds.push(ownerA.id, ownerB.id, cashierA.id);

    const shopA = await prisma.shop.create({
      data: {
        name: `M3A Regular FIFO ${suffix}`,
        state: 'Maharashtra',
        gstin: '27AABCS1429B1ZS',
        gstRegistrationType: 'REGULAR',
        costingMethod: 'FIFO',
        members: {
          create: [
            { userId: ownerA.id, role: 'OWNER' },
            { userId: cashierA.id, role: 'CASHIER' },
          ],
        },
      },
    });
    const shopB = await prisma.shop.create({
      data: {
        name: `M3A Comp WAVG ${suffix}`,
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
    cashierAToken = await createSessionToken({ userId: cashierA.id, activeShopId: shopAId });

    const supA = await createPartyForShop({
      shopId: shopAId,
      actorUserId: ownerA.id,
      partyType: 'SUPPLIER',
      name: 'Patil Wholesale',
      state: 'Maharashtra',
      gstin: '27XYZAB1234C1Z9',
      creditLimit: '0',
      paymentTermsDays: 30,
      openingBalanceAmount: '0',
      openingBalanceDirection: 'NONE',
    });
    supplierAId = supA.id;

    const supInter = await createPartyForShop({
      shopId: shopAId,
      actorUserId: ownerA.id,
      partyType: 'SUPPLIER',
      name: 'Surat Traders',
      state: 'Maharashtra', // intentionally mismatched name; GSTIN 24 must trigger IGST!
      gstin: '24AABCS1429B1ZS',
      creditLimit: '0',
      paymentTermsDays: 15,
      openingBalanceAmount: '0',
      openingBalanceDirection: 'NONE',
    });
    interStateSupplierAId = supInter.id;

    const rice = await createProductForShop({
      shopId: shopAId,
      actorUserId: ownerA.id,
      name: 'Kolam Rice 1kg',
      categoryName: 'Grocery & Staples',
      unit: 'kg',
      purchasePrice: '60.00',
      sellingPrice: '80.00',
      gstRatePercent: 5,
      taxInclusive: true,
      openingStock: '0',
      minStock: '5',
    });
    riceId = rice.id;

    const oil = await createProductForShop({
      shopId: shopAId,
      actorUserId: ownerA.id,
      name: 'Groundnut Oil 1L',
      categoryName: 'Grocery & Staples',
      unit: 'L',
      purchasePrice: '150.00',
      sellingPrice: '185.00',
      gstRatePercent: 18,
      taxInclusive: true,
      openingStock: '0',
      minStock: '2',
    });
    oilId = oil.id;

    const compProd = await createProductForShop({
      shopId: shopBId,
      actorUserId: ownerB.id,
      name: 'Comp Biscuit Box',
      categoryName: 'Snacks',
      unit: 'box',
      purchasePrice: '100.00',
      sellingPrice: '140.00',
      gstRatePercent: 12,
      taxInclusive: true,
      openingStock: '0',
      minStock: '1',
    });
    compProdId = compProd.id;
  });

  afterAll(async () => {
    mockCookieToken = undefined;
    if (createdShopIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { shopId: { in: createdShopIds } } });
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

  it('posts REGULAR intra-state purchase with freight allocation, ITC 1300, InventoryLot, and supplier payable 2001', async () => {
    const bill = await postPurchaseBillForShop({
      shopId: shopAId,
      actorUserId: ownerAId,
      supplierId: supplierAId,
      supplierInvoiceNo: 'PW-101',
      billDate: '2026-04-10',
      additionalCost: '200.00',
      paymentMethod: 'PARTIAL',
      cashPaid: '0',
      bankPaid: '500.00',
      idempotencyKey: 'idem-pw-101',
      items: [
        { productId: riceId, quantity: '10.5', unitCostExGst: '60.00', batchNumber: 'B1' },
        { productId: oilId, quantity: '4', unitCostExGst: '150.00', batchNumber: 'O1' },
      ],
    });

    // Rice: 10.5 * 60 = 630.00 (5% GST = 31.50 -> CGST 15.75, SGST 15.75)
    // Oil:  4 * 150 = 600.00 (18% GST = 108.00 -> CGST 54.00, SGST 54.00)
    // Taxable = 1230.00, GST = 139.50, Freight = 200.00, Grand Total = 1569.50
    // Bank paid = 500.00, Payable = 1069.50
    expect(bill.isInterState).toBe(false);
    expect(bill.itcRecoverable).toBe(true);
    expect(bill.taxablePaise).toBe(123000n);
    expect(bill.totalGstPaise).toBe(13950n);
    expect(bill.additionalCostPaise).toBe(20000n);
    expect(bill.grandTotalPaise).toBe(156950n);
    expect(bill.payableDuePaise).toBe(106950n);

    // Duplicate invoice and idempotency key rejected
    await expect(
      postPurchaseBillForShop({
        shopId: shopAId,
        actorUserId: ownerAId,
        supplierId: supplierAId,
        supplierInvoiceNo: 'PW-101',
        paymentMethod: 'CREDIT',
        items: [{ productId: riceId, quantity: '1', unitCostExGst: '60.00' }],
      })
    ).rejects.toThrow(PurchaseError);

    await expect(
      postPurchaseBillForShop({
        shopId: shopAId,
        actorUserId: ownerAId,
        supplierId: supplierAId,
        supplierInvoiceNo: 'PW-102',
        paymentMethod: 'CREDIT',
        idempotencyKey: 'idem-pw-101',
        items: [{ productId: riceId, quantity: '1', unitCostExGst: '60.00' }],
      })
    ).rejects.toThrow(PurchaseError);

    // Check supplier ledger & Trial Balance
    const supLedger = await getPartyLedgerForShop({ shopId: shopAId, partyId: supplierAId });
    expect(supLedger.party.currentBalancePaise).toBe('-106950');
    expect(supLedger.accountingCheck.isBalanced).toBe(true);

    const tb = await getTrialBalanceForShop(prisma, shopAId);
    expect(tb.isBalanced).toBe(true);
    expect(tb.rows.find((r) => r.code === CANONICAL_COA_CODES.INVENTORY)?.netBalancePaise).toBe(
      143000n
    );
    expect(tb.rows.find((r) => r.code === CANONICAL_COA_CODES.INPUT_GST)?.netBalancePaise).toBe(
      13950n
    );
  });

  it('uses GSTIN state codes for inter-state IGST and supports non-destructive edit + consumed-lot protection', async () => {
    const interBill = await postPurchaseBillForShop({
      shopId: shopAId,
      actorUserId: ownerAId,
      supplierId: interStateSupplierAId,
      supplierInvoiceNo: 'ST-201',
      paymentMethod: 'CREDIT',
      items: [{ productId: oilId, quantity: '2', unitCostExGst: '100.00' }],
    });
    expect(interBill.isInterState).toBe(true);
    expect(interBill.igstPaise).toBe(3600n);
    expect(interBill.cgstPaise).toBe(0n);

    // Safe non-destructive financial edit (reversal + repost)
    const editRes = await updatePurchaseBillForShop({
      shopId: shopAId,
      billId: interBill.id,
      actorUserId: ownerAId,
      reason: 'Wrong unit price',
      items: [{ productId: oilId, quantity: '2', unitCostExGst: '110.00' }],
    });
    expect(editRes.replaced).toBe(true);
    expect(editRes.reversedBillId).toBe(interBill.id);
    expect(editRes.bill.taxablePaise).toBe(22000n);
    expect(editRes.bill.igstPaise).toBe(3960n);

    // Partially consume oldest oil lot -> editing the PW-101 bill must now be blocked
    const firstBill = await prisma.purchaseBill.findFirstOrThrow({
      where: { shopId: shopAId, supplierInvoiceNo: 'PW-101', status: 'POSTED' },
    });
    await recordStockOut(prisma, {
      shopId: shopAId,
      productId: oilId,
      qtyMilli: 1000n,
      sourceType: 'SALE',
      actorUserId: ownerAId,
    });
    await expect(
      updatePurchaseBillForShop({
        shopId: shopAId,
        billId: firstBill.id,
        actorUserId: ownerAId,
        additionalCost: '50.00',
      })
    ).rejects.toThrow(PurchaseError);

    // Notes-only edit remains allowed
    const noteRes = await updatePurchaseBillForShop({
      shopId: shopAId,
      billId: firstBill.id,
      actorUserId: ownerAId,
      notes: 'Verified physical receipt',
    });
    expect(noteRes.replaced).toBe(false);
    expect(noteRes.bill.notes).toBe('Verified physical receipt');

    const tb = await getTrialBalanceForShop(prisma, shopAId);
    expect(tb.isBalanced).toBe(true);
  });

  it('handles partial and final purchase returns accurately with ITC reversal, AP update, and over-return guard', async () => {
    const bill = await postPurchaseBillForShop({
      shopId: shopAId,
      actorUserId: ownerAId,
      supplierId: supplierAId,
      supplierInvoiceNo: 'PW-RET-1',
      paymentMethod: 'CREDIT',
      items: [{ productId: riceId, quantity: '5', unitCostExGst: '100.00' }],
    });
    const billWithItems = await prisma.purchaseBill.findUniqueOrThrow({
      where: { id: bill.id },
      include: { items: true },
    });
    const lineId = billWithItems.items[0].id;

    // Partial return: 2 kg
    const ret1 = await postPurchaseReturnForShop({
      shopId: shopAId,
      billId: bill.id,
      actorUserId: ownerAId,
      settlementMethod: 'PAYABLE_ADJUSTMENT',
      reason: 'Wet sacks',
      items: [{ purchaseBillItemId: lineId, quantity: '2' }],
    });
    expect(ret1.taxablePaise).toBe(20000n);
    expect(ret1.itcReversedPaise).toBe(1000n);
    expect(ret1.grandTotalPaise).toBe(21000n);

    // Over-return rejected (only 3 kg returnable)
    await expect(
      postPurchaseReturnForShop({
        shopId: shopAId,
        billId: bill.id,
        actorUserId: ownerAId,
        settlementMethod: 'PAYABLE_ADJUSTMENT',
        reason: 'Too many',
        items: [{ purchaseBillItemId: lineId, quantity: '4' }],
      })
    ).rejects.toThrow(PurchaseError);

    // Return remaining 3 kg
    const ret2 = await postPurchaseReturnForShop({
      shopId: shopAId,
      billId: bill.id,
      actorUserId: ownerAId,
      settlementMethod: 'PAYABLE_ADJUSTMENT',
      reason: 'Rest rejected',
      items: [{ purchaseBillItemId: lineId, quantity: '3' }],
    });
    expect(ret2.taxablePaise).toBe(30000n);
    expect(ret2.itcReversedPaise).toBe(1500n);

    // Financial edit blocked after return exists
    await expect(
      updatePurchaseBillForShop({
        shopId: shopAId,
        billId: bill.id,
        actorUserId: ownerAId,
        additionalCost: '10.00',
      })
    ).rejects.toThrow(PurchaseError);

    const tb = await getTrialBalanceForShop(prisma, shopAId);
    expect(tb.isBalanced).toBe(true);
  });

  it('capitalizes GST for COMPOSITION shops and keeps WEIGHTED_AVERAGE GL balanced on returns', async () => {
    const b1 = await postPurchaseBillForShop({
      shopId: shopBId,
      actorUserId: ownerBId,
      supplierInvoiceNo: 'CMP-1',
      paymentMethod: 'CASH',
      items: [{ productId: compProdId, quantity: '10', unitCostExGst: '100.00' }],
    });
    // Non-regular: 12% GST (120.00) capitalized into Inventory 1200 (1120.00)
    expect(b1.itcRecoverable).toBe(false);
    expect(b1.items[0].capitalizedCostPaise).toBe(112000n);

    await postPurchaseBillForShop({
      shopId: shopBId,
      actorUserId: ownerBId,
      supplierInvoiceNo: 'CMP-2',
      paymentMethod: 'CASH',
      items: [{ productId: compProdId, quantity: '10', unitCostExGst: '120.00' }],
    });

    // Return 5 boxes from first bill (weighted avg differs from lot 1 -> variance posted to 5200)
    const ret = await postPurchaseReturnForShop({
      shopId: shopBId,
      billId: b1.id,
      actorUserId: ownerBId,
      settlementMethod: 'CASH',
      reason: 'Damaged boxes',
      items: [{ purchaseBillItemId: b1.items[0].id, quantity: '5' }],
    });
    expect(ret.itcReversedPaise).toBe(0n);

    const prodAfter = await prisma.product.findUniqueOrThrow({ where: { id: compProdId } });
    const tb = await getTrialBalanceForShop(prisma, shopBId);
    expect(tb.isBalanced).toBe(true);
    expect(tb.rows.find((r) => r.code === CANONICAL_COA_CODES.INVENTORY)?.netBalancePaise).toBe(
      prodAfter.stockValuePaise
    );
    expect(tb.rows.find((r) => r.code === CANONICAL_COA_CODES.INPUT_GST)?.netBalancePaise).toBe(0n);
  });

  it('enforces CASHIER RBAC (403) and strict cross-tenant isolation on purchase API routes', async () => {
    const billsA = await listPurchasesForShop({ shopId: shopAId });
    const sampleBillId = billsA.bills[0].id;

    // CASHIER blocked from GET/POST purchases and returns
    mockCookieToken = cashierAToken;
    expect((await getPurchasesRoute(new Request('http://localhost/api/purchases'))).status).toBe(403);
    expect(
      (
        await postPurchasesRoute(
          new Request('http://localhost/api/purchases', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              supplierInvoiceNo: 'HACK-1',
              items: [{ productId: riceId, quantity: '1', unitCostExGst: '10' }],
            }),
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await postPurchaseReturnRoute(
          new Request(`http://localhost/api/purchases/${sampleBillId}/return`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              reason: 'Hack return',
              items: [{ purchaseBillItemId: 'x', quantity: '1' }],
            }),
          }),
          { params: Promise.resolve({ id: sampleBillId }) }
        )
      ).status
    ).toBe(403);

    // Shop B owner cannot read Shop A bill
    const ownerBToken = await createSessionToken({ userId: ownerBId, activeShopId: shopBId });
    mockCookieToken = ownerBToken;
    expect(
      (
        await getPurchaseByIdRoute(
          new Request(`http://localhost/api/purchases/${sampleBillId}`),
          { params: Promise.resolve({ id: sampleBillId }) }
        )
      ).status
    ).toBe(404);

    // Shop A owner succeeds
    mockCookieToken = ownerAToken;
    expect((await getPurchasesRoute(new Request('http://localhost/api/purchases'))).status).toBe(200);
  });
});
