import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { createSessionToken, hashPassword, SESSION_COOKIE_NAME } from '@/lib/auth';
import { getTrialBalanceForShop, seedChartOfAccounts } from '@/lib/accounting';
import { recordStockOut } from '@/lib/inventory';
import { createProductForShop } from '@/lib/services/products';
import { createPartyForShop, getPartyLedgerForShop } from '@/lib/services/parties';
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

import { POST as assistantPostRoute } from '@/app/api/assistant/route';
import { POST as confirmDraftRoute } from '@/app/api/assistant/drafts/[id]/confirm/route';
import { POST as cancelDraftRoute } from '@/app/api/assistant/drafts/[id]/cancel/route';

async function sendQuery(token: string, message: string, language = 'hi') {
  mockCookieToken = token;
  const res = await assistantPostRoute(
    new Request('http://localhost/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, language, inputMode: 'VOICE' }),
    })
  );
  return { status: res.status, json: await res.json() };
}

async function confirmDraft(token: string, draftId: string) {
  mockCookieToken = token;
  const res = await confirmDraftRoute(
    new Request(`http://localhost/api/assistant/drafts/${draftId}/confirm`, { method: 'POST' }),
    { params: Promise.resolve({ id: draftId }) }
  );
  return { status: res.status, json: await res.json() };
}

async function cancelDraft(token: string, draftId: string) {
  mockCookieToken = token;
  const res = await cancelDraftRoute(
    new Request(`http://localhost/api/assistant/drafts/${draftId}/cancel`, { method: 'POST' }),
    { params: Promise.resolve({ id: draftId }) }
  );
  return { status: res.status, json: await res.json() };
}

describe('Milestone 4 Integration Tests — AI Voice Assistant End-to-End, Safety, RBAC & Accounting Accuracy', () => {
  const createdUserIds: string[] = [];
  const createdShopIds: string[] = [];

  let ownerAId = '';
  let ownerAToken = '';
  let ownerBToken = '';
  let cashierAToken = '';
  let shopAId = '';
  let shopBId = '';
  let maggiId = '';
  let amitId = '';

  beforeAll(async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const passHash = await hashPassword('M4Pass@123');

    const ownerA = await prisma.user.create({
      data: {
        fullName: 'M4 Owner A',
        email: `m4_a_${suffix}@test.local`,
        mobile: `79${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    const ownerB = await prisma.user.create({
      data: {
        fullName: 'M4 Owner B',
        email: `m4_b_${suffix}@test.local`,
        mobile: `78${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    const cashierA = await prisma.user.create({
      data: {
        fullName: 'M4 Cashier A',
        email: `m4_c_${suffix}@test.local`,
        mobile: `77${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    ownerAId = ownerA.id;
    createdUserIds.push(ownerA.id, ownerB.id, cashierA.id);

    const shopA = await prisma.shop.create({
      data: {
        name: `M4 Shop A ${suffix}`,
        state: 'Maharashtra',
        gstin: '27AABCS1429B1ZS',
        gstRegistrationType: 'REGULAR',
        costingMethod: 'FIFO',
        language: 'hi',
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
        name: `M4 Shop B ${suffix}`,
        state: 'Gujarat',
        costingMethod: 'FIFO',
        language: 'gu',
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

    // Maggi: 25 pkt @ ₹10 cost, ₹15 selling (tax-inclusive 0% for crisp math check)
    const maggi = await createProductForShop({
      shopId: shopAId,
      actorUserId: ownerA.id,
      name: 'Maggi',
      categoryName: 'Snacks',
      unit: 'pkt',
      purchasePrice: '10.00',
      sellingPrice: '15.00',
      gstRatePercent: 0,
      taxInclusive: true,
      openingStock: '25',
      minStock: '5',
    });
    maggiId = maggi.id;

    // Out-of-stock item
    await createProductForShop({
      shopId: shopAId,
      actorUserId: ownerA.id,
      name: 'Tata Salt 1kg',
      categoryName: 'Grocery',
      unit: 'pkt',
      purchasePrice: '20.00',
      sellingPrice: '28.00',
      gstRatePercent: 0,
      taxInclusive: true,
      openingStock: '0',
      minStock: '5',
    });

    // Customer Amit (owes ₹5,000 opening)
    const amit = await createPartyForShop({
      shopId: shopAId,
      actorUserId: ownerA.id,
      partyType: 'CUSTOMER',
      name: 'Amit Patel',
      state: 'Maharashtra',
      creditLimit: '0',
      paymentTermsDays: 15,
      openingBalanceAmount: '5000.00',
      openingBalanceDirection: 'RECEIVABLE',
    });
    amitId = amit.id;

    // Supplier Ramesh
    await createPartyForShop({
      shopId: shopAId,
      actorUserId: ownerA.id,
      partyType: 'SUPPLIER',
      name: 'Ramesh Traders',
      state: 'Maharashtra',
      creditLimit: '0',
      paymentTermsDays: 30,
      openingBalanceAmount: '0',
      openingBalanceDirection: 'NONE',
    });
  });

  afterAll(async () => {
    mockCookieToken = undefined;
    if (createdShopIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.assistantDraft.deleteMany({ where: { shopId: { in: createdShopIds } } });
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

  it('executes full preview -> confirm -> commit workflow for sales, expense, and receipt with exact GL results', async () => {
    // 1. Sale: "Aaj 10 packet Maggi bechi." (NO DB write until confirmed!)
    const salePreview = await sendQuery(ownerAToken, 'Aaj 10 packet Maggi bechi.');
    expect(salePreview.status).toBe(200);
    expect(salePreview.json.mode).toBe('PREVIEW');
    expect(salePreview.json.requiresConfirmation).toBe(true);
    expect(await prisma.salesInvoice.count({ where: { shopId: shopAId } })).toBe(0);

    const saleConfirm = await confirmDraft(ownerAToken, salePreview.json.draft.id);
    expect(saleConfirm.status).toBe(201);
    expect(saleConfirm.json.message).toContain('INV-00001');
    // Double confirm blocked (409)
    expect((await confirmDraft(ownerAToken, salePreview.json.draft.id)).status).toBe(409);

    // 2. Expense: "Aaj ₹500 electricity bill pay kiya."
    const expPreview = await sendQuery(ownerAToken, 'Aaj ₹500 electricity bill pay kiya.');
    expect(expPreview.status).toBe(200);
    expect(expPreview.json.agentId).toBe('BIZ-08');
    expect((await confirmDraft(ownerAToken, expPreview.json.draft.id)).status).toBe(201);

    // 3. Receipt: "Amit se ₹2,000 payment receive hua."
    const payPreview = await sendQuery(ownerAToken, 'Amit se ₹2,000 payment receive hua.');
    expect(payPreview.status).toBe(200);
    expect(payPreview.json.agentId).toBe('BIZ-10');
    expect((await confirmDraft(ownerAToken, payPreview.json.draft.id)).status).toBe(201);

    const amitLedger = await getPartyLedgerForShop({ shopId: shopAId, partyId: amitId });
    expect(amitLedger.party.currentBalancePaise).toBe('300000'); // 5000 - 2000 = ₹3,000

    // 4. Stock & Out-of-stock queries
    const stockQ = await sendQuery(ownerAToken, 'Maggi ka kitna stock bacha hai?');
    expect(stockQ.status).toBe(200);
    expect(stockQ.json.answer).toContain('15 pkt');

    const oosQ = await sendQuery(ownerAToken, 'Kaunse products out of stock hain?');
    expect(oosQ.status).toBe(200);
    expect(oosQ.json.answer).toContain('Tata Salt 1kg');

    // 5. Daily profit matches deterministic reports service exactly (Revenue ₹150, COGS ₹100, GP ₹50, Exp ₹500 -> NP -₹450)
    const profitQ = await sendQuery(ownerAToken, 'Mera aaj ka gross profit aur net profit kitna hai?');
    expect(profitQ.status).toBe(200);
    const directReport = await getFinancialReportsForShop({ shopId: shopAId, period: 'daily' });
    expect(directReport.profitAndLoss.grossProfitPaise).toBe('5000');
    expect(directReport.profitAndLoss.netProfitPaise).toBe('-45000');
    expect(profitQ.json.answer).toContain('₹50.00');
    expect(profitQ.json.answer).toContain('-₹450.00');

    // 6. Purchase missing fields clarification
    const purchClarify = await sendQuery(ownerAToken, 'Ramesh se 20 box purchase kiye.');
    expect(purchClarify.status).toBe(200);
    expect(purchClarify.json.mode).toBe('CLARIFY');
    expect(purchClarify.json.requiresConfirmation).toBe(false);
    expect(purchClarify.json.missingFields.length).toBeGreaterThanOrEqual(2);

    const tb = await getTrialBalanceForShop(prisma, shopAId);
    expect(tb.isBalanced).toBe(true);
  });

  it('handles cancellation, backend failure on confirm without fake success, RBAC denials, and tenant isolation', async () => {
    // Cancel flow: create draft -> cancel -> confirm fails with 409
    const draftToCancel = await sendQuery(ownerAToken, 'Sell 1 Maggi cash');
    expect(draftToCancel.status).toBe(200);
    expect((await cancelDraft(ownerAToken, draftToCancel.json.draft.id)).status).toBe(200);
    expect((await confirmDraft(ownerAToken, draftToCancel.json.draft.id)).status).toBe(409);

    // Cross-tenant isolation: Shop B cannot confirm or cancel Shop A draft (404)
    const ownerADraft = await sendQuery(ownerAToken, 'Sell 2 Maggi cash');
    expect((await confirmDraft(ownerBToken, ownerADraft.json.draft.id)).status).toBe(404);
    expect((await cancelDraft(ownerBToken, ownerADraft.json.draft.id)).status).toBe(404);

    // DB/service failure safety: deplete stock after preview -> confirm rejects & draft stays PENDING (not CONFIRMED)
    const bigSale = await sendQuery(ownerAToken, 'Sell 15 Maggi cash');
    expect(bigSale.status).toBe(200);
    await recordStockOut(prisma, {
      shopId: shopAId,
      productId: maggiId,
      qtyMilli: 14000n,
      sourceType: 'ADJUSTMENT_OUT',
      note: 'Simulate race stockout',
      actorUserId: ownerAId,
    });
    const failedConfirm = await confirmDraft(ownerAToken, bigSale.json.draft.id);
    expect(failedConfirm.status).toBe(400);
    const dbDraft = await prisma.assistantDraft.findUniqueOrThrow({
      where: { id: bigSale.json.draft.id },
    });
    expect(dbDraft.status).toBe('PENDING');

    // RBAC: CASHIER blocked from profit, expense, purchase, payment with ZERO ₹ leak
    for (const msg of [
      'Mera aaj ka gross profit aur net profit kitna hai?',
      'Aaj ₹500 electricity bill pay kiya.',
      'Ramesh se 20 box purchase kiye.',
      'Amit se ₹2,000 payment receive hua.',
    ]) {
      const denied = await sendQuery(cashierAToken, msg);
      expect(denied.status).toBe(403);
      expect(denied.json.mode).toBe('DENIED');
      expect(JSON.stringify(denied.json)).not.toContain('₹');
    }

    // CASHIER cannot confirm Owner's expense draft even with its ID
    const expDraft = await sendQuery(ownerAToken, 'Aaj ₹100 rent pay kiya');
    expect((await confirmDraft(cashierAToken, expDraft.json.draft.id)).status).toBe(403);

    // CASHIER CAN check stock count
    const cashierStock = await sendQuery(cashierAToken, 'Maggi ka kitna stock bacha hai?');
    expect(cashierStock.status).toBe(200);
    expect(cashierStock.json.answer).toContain('1 pkt');
  });
});
