import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { createSessionToken, hashPassword, SESSION_COOKIE_NAME } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import {
  createPartyForShop,
  getPartyLedgerForShop,
  listPartiesForShop,
  PartyError,
  updatePartyForShop,
} from '@/lib/services/parties';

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

import { POST as createPartyRoute } from '@/app/api/parties/route';
import { PATCH as updatePartyRoute } from '@/app/api/parties/[id]/route';

describe('Milestone 2B Integration Tests — Customers, Suppliers, Opening Balances & Ledgers', () => {
  const createdUserIds: string[] = [];
  const createdShopIds: string[] = [];

  let userAId = '';
  let userBId = '';
  let shopAId = '';
  let shopBId = '';
  let customerId = '';
  let supplierId = '';

  beforeAll(async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const passHash = await hashPassword('TestPass@123');

    const userA = await prisma.user.create({
      data: {
        fullName: 'M2B Owner A',
        email: `m2b_owner_a_${suffix}@test.local`,
        mobile: `96${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    const userB = await prisma.user.create({
      data: {
        fullName: 'M2B Owner B',
        email: `m2b_owner_b_${suffix}@test.local`,
        mobile: `95${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    userAId = userA.id;
    userBId = userB.id;
    createdUserIds.push(userAId, userBId);

    const shopA = await prisma.shop.create({
      data: {
        name: `M2B Shop A ${suffix}`,
        category: 'Grocery & Kirana',
        state: 'Maharashtra',
        costingMethod: 'FIFO',
        language: 'en',
        members: { create: { userId: userAId, role: 'OWNER' } },
      },
    });
    const shopB = await prisma.shop.create({
      data: {
        name: `M2B Shop B ${suffix}`,
        category: 'Hardware',
        state: 'Gujarat',
        costingMethod: 'WEIGHTED_AVERAGE',
        language: 'gu',
        members: { create: { userId: userBId, role: 'OWNER' } },
      },
    });
    shopAId = shopA.id;
    shopBId = shopB.id;
    createdShopIds.push(shopAId, shopBId);
  });

  afterAll(async () => {
    if (createdShopIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.partyLedgerEntry.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.journalLine.deleteMany({
        where: { journalEntry: { shopId: { in: createdShopIds } } },
      });
      await prisma.journalEntry.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.account.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.party.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.shopMember.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.shop.deleteMany({ where: { id: { in: createdShopIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it('creates customer & supplier with balanced opening receivable/payable entries and audit logs', async () => {
    const cust = await createPartyForShop({
      shopId: shopAId,
      actorUserId: userAId,
      partyType: 'CUSTOMER',
      name: 'Ramesh Kirana',
      businessName: 'Ramesh Mart',
      mobile: '+91 98220 11111',
      email: 'ramesh@mart.in',
      state: 'Maharashtra',
      gstin: '27ABCDE1234F1Z5',
      creditLimit: '25000',
      paymentTermsDays: 15,
      openingBalanceAmount: '2500.00',
      openingBalanceDirection: 'RECEIVABLE',
      openingBalanceDate: '2026-04-01',
    });
    customerId = cust.id;
    expect(cust.currentBalancePaise).toBe(250000n);
    expect(cust.mobile).toBe('9822011111');

    const supp = await createPartyForShop({
      shopId: shopAId,
      actorUserId: userAId,
      partyType: 'SUPPLIER',
      name: 'Suresh Agency',
      businessName: 'Suresh Wholesale LLP',
      mobile: '9822022222',
      gstin: '27AABCS1234D1Z9',
      creditLimit: '0',
      paymentTermsDays: 30,
      openingBalanceAmount: '4000.00',
      openingBalanceDirection: 'PAYABLE',
      openingBalanceDate: '2026-04-01',
    });
    supplierId = supp.id;
    expect(supp.currentBalancePaise).toBe(-400000n);

    const custLedger = await getPartyLedgerForShop({ shopId: shopAId, partyId: customerId });
    expect(custLedger.accountingCheck.isBalanced).toBe(true);
    expect(custLedger.entries).toHaveLength(1);
    expect(custLedger.entries[0].partyAccountCode).toBe('1100');
    expect(custLedger.entries[0].offsetAccountCode).toBe('3001');
    expect(custLedger.entries[0].partyDebitPaise).toBe('250000');

    const suppLedger = await getPartyLedgerForShop({ shopId: shopAId, partyId: supplierId });
    expect(suppLedger.accountingCheck.isBalanced).toBe(true);
    expect(suppLedger.entries[0].partyAccountCode).toBe('2001');
    expect(suppLedger.entries[0].offsetAccountCode).toBe('3001');
    expect(suppLedger.entries[0].partyCreditPaise).toBe('400000');

    const audit = await prisma.auditLog.findFirst({
      where: { shopId: shopAId, entityId: customerId, action: 'PARTY_CREATED' },
    });
    expect(audit).not.toBeNull();
  });

  it('prevents duplicate GSTIN/same-person records without blocking distinct people sharing a mobile', async () => {
    await expect(
      createPartyForShop({
        shopId: shopAId,
        actorUserId: userAId,
        partyType: 'CUSTOMER',
        name: 'Duplicate GSTIN Firm',
        gstin: '27ABCDE1234F1Z5',
        creditLimit: '0',
        paymentTermsDays: 0,
        openingBalanceAmount: '0',
        openingBalanceDirection: 'NONE',
      })
    ).rejects.toThrow(PartyError);

    await expect(
      createPartyForShop({
        shopId: shopAId,
        actorUserId: userAId,
        partyType: 'CUSTOMER',
        name: 'Ramesh Kirana',
        mobile: '9822011111',
        creditLimit: '0',
        paymentTermsDays: 0,
        openingBalanceAmount: '0',
        openingBalanceDirection: 'NONE',
      })
    ).rejects.toThrow(PartyError);

    // Different person sharing household mobile 9822011111 must be allowed cleanly
    const distinctPerson = await createPartyForShop({
      shopId: shopAId,
      actorUserId: userAId,
      partyType: 'CUSTOMER',
      name: 'Priya Sharma',
      mobile: '9822011111',
      creditLimit: '0',
      paymentTermsDays: 0,
      openingBalanceAmount: '0',
      openingBalanceDirection: 'NONE',
    });
    expect(distinctPerson.name).toBe('Priya Sharma');
  });

  it('updates contact details without duplicating opening balance, and uses reversal on opening adjustment', async () => {
    // Contact-only edit must NOT add ledger entries
    await updatePartyForShop({
      shopId: shopAId,
      partyId: customerId,
      actorUserId: userAId,
      data: { address: 'MG Road, Pune' },
    });
    const afterProfileEdit = await getPartyLedgerForShop({ shopId: shopAId, partyId: customerId });
    expect(afterProfileEdit.entries).toHaveLength(1);

    // Opening balance adjustment must reverse the old entry and post a new balanced entry
    await updatePartyForShop({
      shopId: shopAId,
      partyId: customerId,
      actorUserId: userAId,
      data: {
        openingBalanceAmount: '3200.00',
        openingBalanceDirection: 'RECEIVABLE',
        openingBalanceDate: '2026-04-02',
      },
    });
    const afterObEdit = await getPartyLedgerForShop({ shopId: shopAId, partyId: customerId });
    expect(afterObEdit.entries).toHaveLength(3);
    expect(afterObEdit.entries[0].isReversed).toBe(true);
    expect(afterObEdit.entries[1].entryType).toBe('OPENING_REVERSAL');
    expect(afterObEdit.entries[2].entryType).toBe('OPENING_BALANCE');
    expect(afterObEdit.party.currentBalancePaise).toBe('320000');
    expect(afterObEdit.accountingCheck.isBalanced).toBe(true);

    const activeOpeningRows = await prisma.partyLedgerEntry.count({
      where: { partyId: customerId, isOpening: true, isReversed: false },
    });
    expect(activeOpeningRows).toBe(1);
  });

  it('supports search, type/balance filters, role masking, and strict tenant isolation', async () => {
    const ownerList = await listPartiesForShop({
      shopId: shopAId,
      includeLedgerSummary: hasPermission('OWNER', 'PARTY_LEDGER_READ'),
    });
    expect(ownerList.summary.totalContacts).toBe(3);
    expect(ownerList.summary.totalReceivablePaise).toBe('320000');
    expect(ownerList.summary.totalPayablePaise).toBe('400000');

    const byBiz = await listPartiesForShop({
      shopId: shopAId,
      search: 'Suresh Wholesale',
      includeLedgerSummary: true,
    });
    expect(byBiz.parties).toHaveLength(1);
    expect(byBiz.parties[0].name).toBe('Suresh Agency');

    const receivablesOnly = await listPartiesForShop({
      shopId: shopAId,
      balanceFilter: 'RECEIVABLE',
      includeLedgerSummary: true,
    });
    expect(receivablesOnly.parties.map((p) => p.name)).toEqual(['Ramesh Kirana']);

    const cashierView = await listPartiesForShop({
      shopId: shopAId,
      includeLedgerSummary: hasPermission('CASHIER', 'PARTY_LEDGER_READ'),
    });
    expect(cashierView.summary.totalReceivablePaise).toBeNull();
    expect(cashierView.parties[0].currentBalancePaise).toBeNull();

    // Shop B can reuse Shop A's GSTIN/mobile cleanly and cannot access Shop A contacts or ledgers
    const shopBCustomer = await createPartyForShop({
      shopId: shopBId,
      actorUserId: userBId,
      partyType: 'CUSTOMER',
      name: 'Shop B Trader',
      mobile: '9822011111',
      gstin: '27ABCDE1234F1Z5',
      creditLimit: '0',
      paymentTermsDays: 0,
      openingBalanceAmount: '500',
      openingBalanceDirection: 'RECEIVABLE',
    });
    expect(shopBCustomer.shopId).toBe(shopBId);

    const shopBList = await listPartiesForShop({
      shopId: shopBId,
      includeLedgerSummary: true,
    });
    expect(shopBList.summary.totalContacts).toBe(1);

    await expect(
      getPartyLedgerForShop({ shopId: shopBId, partyId: customerId })
    ).rejects.toThrow(PartyError);
    await expect(
      updatePartyForShop({
        shopId: shopBId,
        partyId: customerId,
        actorUserId: userBId,
        data: { name: 'Cross Shop Hijack' },
      })
    ).rejects.toThrow(PartyError);
  });

  it('handles partial opening-balance updates safely via reversal without silent drops', async () => {
    // Amount-only update preserves existing RECEIVABLE direction
    const afterAmtOnly = await updatePartyForShop({
      shopId: shopAId,
      partyId: customerId,
      actorUserId: userAId,
      data: { openingBalanceAmount: '1500.25' },
    });
    expect(afterAmtOnly.openingBalancePaise).toBe(150025n);
    expect(afterAmtOnly.currentBalancePaise).toBe(150025n);

    // Direction-only update flips RECEIVABLE -> PAYABLE with balanced reversal
    const afterDirOnly = await updatePartyForShop({
      shopId: shopAId,
      partyId: customerId,
      actorUserId: userAId,
      data: { openingBalanceDirection: 'PAYABLE' },
    });
    expect(afterDirOnly.openingBalancePaise).toBe(-150025n);
    expect(afterDirOnly.currentBalancePaise).toBe(-150025n);

    const ledger = await getPartyLedgerForShop({ shopId: shopAId, partyId: customerId });
    expect(ledger.accountingCheck.isBalanced).toBe(true);
    expect(ledger.entries.filter((e) => !e.isReversed && e.entryType === 'OPENING_BALANCE')).toHaveLength(1);

    // Setting positive amount on a zero-balance party without direction must throw 400
    const zeroParty = await createPartyForShop({
      shopId: shopAId,
      actorUserId: userAId,
      partyType: 'CUSTOMER',
      name: 'Zero Bal Contact',
      creditLimit: '0',
      paymentTermsDays: 0,
      openingBalanceAmount: '0',
      openingBalanceDirection: 'NONE',
    });
    await expect(
      updatePartyForShop({
        shopId: shopAId,
        partyId: zeroParty.id,
        actorUserId: userAId,
        data: { openingBalanceAmount: '250.00' },
      })
    ).rejects.toThrow(PartyError);
  });

  it('blocks INVENTORY_STAFF from writing or reading opening balance/credit limit via API routes', async () => {
    const passHash = await hashPassword('InvPass@123');
    const invUser = await prisma.user.create({
      data: {
        fullName: 'M2B Inv Staff',
        email: `m2b_inv_${Date.now()}@test.local`,
        mobile: `94${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    createdUserIds.push(invUser.id);
    await prisma.shopMember.create({
      data: { shopId: shopAId, userId: invUser.id, role: 'INVENTORY_STAFF', isActive: true },
    });

    mockCookieToken = await createSessionToken({ userId: invUser.id, activeShopId: shopAId });
    try {
      // Blocked: non-zero opening balance on POST
      const blockedPost = await createPartyRoute(
        new Request('http://localhost/api/parties', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            partyType: 'SUPPLIER',
            name: 'Unauthorized OB Supplier',
            openingBalanceAmount: '5000',
            openingBalanceDirection: 'PAYABLE',
          }),
        })
      );
      expect(blockedPost.status).toBe(403);

      // Allowed: basic supplier creation without ledger fields; balance fields masked to null
      const allowedPost = await createPartyRoute(
        new Request('http://localhost/api/parties', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            partyType: 'SUPPLIER',
            name: 'Basic Supplier',
          }),
        })
      );
      expect(allowedPost.status).toBe(201);
      const createdJson = await allowedPost.json();
      expect(createdJson.party.openingBalancePaise).toBeNull();
      expect(createdJson.party.currentBalancePaise).toBeNull();
      expect(createdJson.party.creditLimitPaise).toBeNull();

      // Blocked: modifying opening balance or credit limit on PATCH
      const blockedPatch = await updatePartyRoute(
        new Request(`http://localhost/api/parties/${createdJson.party.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ creditLimit: '10000' }),
        }),
        { params: Promise.resolve({ id: createdJson.party.id }) }
      );
      expect(blockedPatch.status).toBe(403);

      // Allowed: updating address only; balance fields remain masked to null
      const allowedPatch = await updatePartyRoute(
        new Request(`http://localhost/api/parties/${createdJson.party.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ address: 'Market Yard' }),
        }),
        { params: Promise.resolve({ id: createdJson.party.id }) }
      );
      expect(allowedPatch.status).toBe(200);
      const patchJson = await allowedPatch.json();
      expect(patchJson.party.openingBalancePaise).toBeNull();
      expect(patchJson.party.currentBalancePaise).toBeNull();
    } finally {
      mockCookieToken = undefined;
    }
  });
});
