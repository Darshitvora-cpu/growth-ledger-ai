import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { createSessionToken, SESSION_COOKIE_NAME } from '@/lib/auth';
import { ensureAccountByCode, postBalancedJournal, seedChartOfAccounts } from '@/lib/accounting';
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

import { GET as reportsGet } from '@/app/api/reports/route';

describe('Stage 5E: Custom Date Range Reports Integration Tests', () => {
  let shopId = '';
  let ownerToken = '';
  let cashierToken = '';

  beforeAll(async () => {
    const shop = await prisma.shop.create({ data: { name: 'Report Date Shop', state: 'Gujarat' } });
    shopId = shop.id;
    await seedChartOfAccounts(prisma, shop.id);

    const suffix = Date.now().toString().slice(-6);
    const owner = await prisma.user.create({
      data: {
        fullName: 'Owner 5E',
        mobile: `9601${suffix}`,
        email: `owner-5e-${Date.now()}@test.local`,
        passwordHash: 'x',
        memberships: { create: { shopId: shop.id, role: 'OWNER' } },
      },
    });
    const cashier = await prisma.user.create({
      data: {
        fullName: 'Cashier 5E',
        mobile: `9602${suffix}`,
        email: `cashier-5e-${Date.now()}@test.local`,
        passwordHash: 'x',
        memberships: { create: { shopId: shop.id, role: 'CASHIER' } },
      },
    });

    ownerToken = await createSessionToken({ userId: owner.id, activeShopId: shop.id });
    cashierToken = await createSessionToken({ userId: cashier.id, activeShopId: shop.id });

    const cashAcc = await ensureAccountByCode(prisma, shop.id, '1001');
    const salesAcc = await ensureAccountByCode(prisma, shop.id, '4001');

    await postBalancedJournal(prisma, {
      shopId: shop.id,
      entryDate: new Date('2026-12-10T00:00:00.000Z'),
      sourceType: 'SALE',
      sourceId: `sale-5e-1-${suffix}`,
      description: 'Sale on Dec 10',
      createdByUserId: owner.id,
      lines: [
        { accountId: cashAcc.id, debitPaise: 10000n, creditPaise: 0n },
        { accountId: salesAcc.id, debitPaise: 0n, creditPaise: 10000n },
      ],
    });
    await postBalancedJournal(prisma, {
      shopId: shop.id,
      entryDate: new Date('2026-12-20T00:00:00.000Z'),
      sourceType: 'SALE',
      sourceId: `sale-5e-2-${suffix}`,
      description: 'Sale on Dec 20',
      createdByUserId: owner.id,
      lines: [
        { accountId: cashAcc.id, debitPaise: 25000n, creditPaise: 0n },
        { accountId: salesAcc.id, debitPaise: 0n, creditPaise: 25000n },
      ],
    });
  });

  afterAll(async () => {
    await prisma.journalLine.deleteMany({ where: { journalEntry: { shopId } } });
    await prisma.journalEntry.deleteMany({ where: { shopId } });
    await prisma.account.deleteMany({ where: { shopId } });
    await prisma.shopMember.deleteMany({ where: { shopId } });
    await prisma.shop.deleteMany({ where: { id: shopId } });
  });

  it('filters custom date ranges accurately, handles empty ranges, and enforces RBAC', async () => {
    // 1. RBAC: CASHIER cannot view reports
    mockCookieToken = cashierToken;
    const rbacRes = await reportsGet(
      new Request('http://localhost/api/reports?period=custom&from=2026-12-01&to=2026-12-31')
    );
    expect(rbacRes.status).toBe(403);

    // 2. Custom range covering only 2026-12-10
    mockCookieToken = ownerToken;
    const r1 = await reportsGet(
      new Request('http://localhost/api/reports?period=custom&from=2026-12-10&to=2026-12-10')
    );
    expect(r1.status).toBe(200);
    const b1 = await r1.json();
    expect(b1.range.from).toBe('2026-12-10');
    expect(b1.range.to).toBe('2026-12-10');
    expect(b1.profitAndLoss.netSalesPaise).toBe('10000');

    // 3. Empty range (no transactions)
    const emptyReport = await getFinancialReportsForShop({
      shopId,
      period: 'custom',
      from: '2026-01-01',
      to: '2026-01-05',
    });
    expect(emptyReport.profitAndLoss.netSalesPaise).toBe('0');
    expect(emptyReport.purchaseSummary.netPurchasesPaise).toBe('0');
  });
});
