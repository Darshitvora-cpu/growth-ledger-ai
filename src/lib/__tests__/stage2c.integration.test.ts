import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { hashPassword } from '@/lib/auth';
import {
  AccountingError,
  CANONICAL_COA_CODES,
  ensureAccountByCode,
  getTrialBalanceForShop,
  postBalancedJournal,
  reverseJournalEntry,
  seedChartOfAccounts,
} from '@/lib/accounting';
import {
  InventoryError,
  postStockAdjustment,
  recordStockIn,
  recordStockOut,
} from '@/lib/inventory';
import { createProductForShop } from '@/lib/services/products';
import { createPartyForShop, updatePartyForShop } from '@/lib/services/parties';

describe('Milestone 2C Integration Tests — GL, CoA, Reversals, FIFO & Weighted Average', () => {
  const createdUserIds: string[] = [];
  const createdShopIds: string[] = [];

  let userAId = '';
  let userBId = '';
  let fifoShopId = '';
  let wavgShopId = '';

  beforeAll(async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const passHash = await hashPassword('M2CPass@123');

    const userA = await prisma.user.create({
      data: {
        fullName: 'M2C Owner A',
        email: `m2c_a_${suffix}@test.local`,
        mobile: `93${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    const userB = await prisma.user.create({
      data: {
        fullName: 'M2C Owner B',
        email: `m2c_b_${suffix}@test.local`,
        mobile: `92${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    userAId = userA.id;
    userBId = userB.id;
    createdUserIds.push(userAId, userBId);

    const fifoShop = await prisma.shop.create({
      data: {
        name: `M2C FIFO Shop ${suffix}`,
        state: 'Maharashtra',
        gstRegistrationType: 'REGULAR',
        costingMethod: 'FIFO',
        members: { create: { userId: userAId, role: 'OWNER' } },
      },
    });
    const wavgShop = await prisma.shop.create({
      data: {
        name: `M2C WAVG Shop ${suffix}`,
        state: 'Gujarat',
        gstRegistrationType: 'COMPOSITION',
        costingMethod: 'WEIGHTED_AVERAGE',
        members: { create: { userId: userBId, role: 'OWNER' } },
      },
    });
    fifoShopId = fifoShop.id;
    wavgShopId = wavgShop.id;
    createdShopIds.push(fifoShopId, wavgShopId);

    await seedChartOfAccounts(prisma, fifoShopId);
    await seedChartOfAccounts(prisma, wavgShopId);
  });

  afterAll(async () => {
    if (createdShopIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { shopId: { in: createdShopIds } } });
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

  it('seeds 17 accounts, blocks cross-shop account posting, and enforces reversal immutability', async () => {
    expect(await prisma.account.count({ where: { shopId: fifoShopId } })).toBe(17);

    const cashA = await ensureAccountByCode(prisma, fifoShopId, CANONICAL_COA_CODES.CASH);
    const capA = await ensureAccountByCode(prisma, fifoShopId, CANONICAL_COA_CODES.OWNERS_CAPITAL);
    const cashB = await ensureAccountByCode(prisma, wavgShopId, CANONICAL_COA_CODES.CASH);

    // Cross-tenant account must be rejected
    await expect(
      postBalancedJournal(prisma, {
        shopId: fifoShopId,
        entryDate: new Date(),
        sourceType: 'ADJUSTMENT',
        description: 'Cross-tenant attempt',
        createdByUserId: userAId,
        lines: [
          { accountId: cashB.id, debitPaise: 5000n, creditPaise: 0n },
          { accountId: capA.id, debitPaise: 0n, creditPaise: 5000n },
        ],
      })
    ).rejects.toThrow(AccountingError);

    const posted = await postBalancedJournal(prisma, {
      shopId: fifoShopId,
      entryDate: new Date(),
      sourceType: 'OPENING_BALANCE',
      description: 'Cash capital introduction',
      createdByUserId: userAId,
      lines: [
        { accountId: cashA.id, debitPaise: 100000n, creditPaise: 0n },
        { accountId: capA.id, debitPaise: 0n, creditPaise: 100000n },
      ],
    });

    const rev = await reverseJournalEntry(prisma, {
      shopId: fifoShopId,
      journalEntryId: posted.id,
      actorUserId: userAId,
      reason: 'Entered in error',
    });
    expect(rev.reversal.reversedEntryId).toBe(posted.id);

    // Cannot reverse twice or reverse a reversal
    await expect(
      reverseJournalEntry(prisma, {
        shopId: fifoShopId,
        journalEntryId: posted.id,
        actorUserId: userAId,
        reason: 'Double reverse',
      })
    ).rejects.toThrow(AccountingError);
    await expect(
      reverseJournalEntry(prisma, {
        shopId: fifoShopId,
        journalEntryId: rev.reversal.id,
        actorUserId: userAId,
        reason: 'Reverse reversal',
      })
    ).rejects.toThrow(AccountingError);

    const tb = await getTrialBalanceForShop(prisma, fifoShopId);
    expect(tb.isBalanced).toBe(true);
    expect(tb.rows.find((r) => r.code === '1001')?.netBalancePaise).toBe(0n);
  });

  it('tracks FIFO lots accurately, rejects negative stock, and backs stock adjustments with GL entries', async () => {
    const prod = await createProductForShop({
      shopId: fifoShopId,
      actorUserId: userAId,
      name: 'Basmati Rice 1kg',
      categoryName: 'Grocery & Staples',
      unit: 'kg',
      purchasePrice: '100.00',
      sellingPrice: '130.00',
      gstRatePercent: 5,
      taxInclusive: true,
      openingStock: '10',
      minStock: '2',
    });
    expect(prod.stockValuePaise).toBe(100000n); // 10 * ₹100

    // Add second lot at ₹120/kg
    await recordStockIn(prisma, {
      shopId: fifoShopId,
      productId: prod.id,
      qtyMilli: 10000n,
      unitCostPaise: 12000n,
      sourceType: 'PURCHASE',
      actorUserId: userAId,
    });

    // Deduct 12 kg under FIFO -> 10 * ₹100 + 2 * ₹120 = ₹1,240.00
    const outRes = await recordStockOut(prisma, {
      shopId: fifoShopId,
      productId: prod.id,
      qtyMilli: 12000n,
      sourceType: 'SALE',
      actorUserId: userAId,
    });
    expect(outRes.costingMethod).toBe('FIFO');
    expect(outRes.totalCostPaise).toBe(124000n);
    expect(outRes.newQtyMilli).toBe(8000n);
    expect(outRes.newValuePaise).toBe(96000n);

    // Negative stock blocked
    await expect(
      recordStockOut(prisma, {
        shopId: fifoShopId,
        productId: prod.id,
        qtyMilli: 9000n,
        sourceType: 'SALE',
        actorUserId: userAId,
      })
    ).rejects.toThrow(InventoryError);

    // Shrinkage adjustment posts balanced GL entry (5200 DR / 1200 CR)
    const adj = await postStockAdjustment(prisma, {
      shopId: fifoShopId,
      productId: prod.id,
      direction: 'OUT',
      qtyMilli: 2000n,
      reason: 'Damaged bags',
      actorUserId: userAId,
    });
    expect(adj.totalCostPaise).toBe(24000n);
    expect(adj.journalEntryId).not.toBeNull();

    const tb = await getTrialBalanceForShop(prisma, fifoShopId);
    expect(tb.isBalanced).toBe(true);
  });

  it('computes WEIGHTED_AVERAGE costing and clears residual value on full stock depletion', async () => {
    const prod = await createProductForShop({
      shopId: wavgShopId,
      actorUserId: userBId,
      name: 'Sugar 1kg',
      categoryName: 'Grocery & Staples',
      unit: 'kg',
      purchasePrice: '40.00',
      sellingPrice: '50.00',
      gstRatePercent: 0,
      taxInclusive: true,
      openingStock: '10',
      minStock: '2',
    });

    await recordStockIn(prisma, {
      shopId: wavgShopId,
      productId: prod.id,
      qtyMilli: 10000n,
      unitCostPaise: 5000n,
      sourceType: 'PURCHASE',
      actorUserId: userBId,
    });

    // Avg = (40000 + 50000) / 20 = ₹45.00/kg -> 5 kg = ₹225.00
    const out1 = await recordStockOut(prisma, {
      shopId: wavgShopId,
      productId: prod.id,
      qtyMilli: 5000n,
      sourceType: 'SALE',
      actorUserId: userBId,
    });
    expect(out1.costingMethod).toBe('WEIGHTED_AVERAGE');
    expect(out1.totalCostPaise).toBe(22500n);

    // Deplete remaining 15 kg -> value clears cleanly to 0n
    const outAll = await recordStockOut(prisma, {
      shopId: wavgShopId,
      productId: prod.id,
      qtyMilli: 15000n,
      sourceType: 'SALE',
      actorUserId: userBId,
    });
    expect(outAll.newQtyMilli).toBe(0n);
    expect(outAll.newValuePaise).toBe(0n);
  });

  it('links Party opening balance and reversal entries directly to canonical GL journals (1100/2001/3001)', async () => {
    const party = await createPartyForShop({
      shopId: fifoShopId,
      actorUserId: userAId,
      partyType: 'CUSTOMER',
      name: 'Canonical GL Customer',
      creditLimit: '0',
      paymentTermsDays: 0,
      openingBalanceAmount: '5000.00',
      openingBalanceDirection: 'RECEIVABLE',
      openingBalanceDate: '2026-04-01',
    });

    await updatePartyForShop({
      shopId: fifoShopId,
      partyId: party.id,
      actorUserId: userAId,
      data: { openingBalanceAmount: '3000.00', openingBalanceDirection: 'RECEIVABLE' },
    });

    const entries = await prisma.partyLedgerEntry.findMany({
      where: { shopId: fifoShopId, partyId: party.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(entries).toHaveLength(3);
    expect(entries.every((e) => Boolean(e.journalEntryId))).toBe(true);
    expect(entries[0].partyAccountCode).toBe('1100');
    expect(entries[0].offsetAccountCode).toBe('3001');

    const tb = await getTrialBalanceForShop(prisma, fifoShopId);
    expect(tb.isBalanced).toBe(true);
    expect(tb.rows.find((r) => r.code === '1100')?.netBalancePaise).toBe(300000n);
  });
});
