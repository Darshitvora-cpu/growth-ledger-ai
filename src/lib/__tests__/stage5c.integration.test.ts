import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { createSessionToken, SESSION_COOKIE_NAME } from '@/lib/auth';
import { seedChartOfAccounts } from '@/lib/accounting';
import { getSalesInvoiceOpenBalances, getPurchaseBillOpenBalances } from '@/lib/services/payments';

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

import { POST as allocatePost } from '@/app/api/payments/[id]/allocate/route';
import { POST as reverseAllocPost } from '@/app/api/payments/allocations/[allocationId]/reverse/route';

async function callAllocate(token: string, paymentId: string, body: Record<string, unknown>) {
  mockCookieToken = token;
  return allocatePost(
    new Request(`http://localhost/api/payments/${paymentId}/allocate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: paymentId }) }
  );
}

async function callReverseAlloc(token: string, allocationId: string, reason: string) {
  mockCookieToken = token;
  return reverseAllocPost(
    new Request(`http://localhost/api/payments/allocations/${allocationId}/reverse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    }),
    { params: Promise.resolve({ allocationId }) }
  );
}

describe('Stage 5C: Advance Allocation & Reversal Integration Tests', () => {
  let shopAId = '';
  let shopBId = '';
  let ownerToken = '';
  let invStaffToken = '';
  let otherOwnerToken = '';
  let customerId = '';
  let supplierId = '';
  let inv1Id = '';
  let inv2Id = '';
  let bill1Id = '';
  let custAdvanceId = '';
  let suppAdvanceId = '';

  beforeAll(async () => {
    const shopA = await prisma.shop.create({ data: { name: 'Adv Shop A', state: 'Gujarat' } });
    const shopB = await prisma.shop.create({ data: { name: 'Adv Shop B', state: 'Maharashtra' } });
    shopAId = shopA.id;
    shopBId = shopB.id;
    await seedChartOfAccounts(prisma, shopA.id);

    const suffix = Date.now().toString().slice(-6);
    const ownerA = await prisma.user.create({
      data: {
        fullName: 'Owner A',
        mobile: `9701${suffix}`,
        email: `owner-5c-${Date.now()}@test.local`,
        passwordHash: 'x',
        memberships: { create: { shopId: shopA.id, role: 'OWNER' } },
      },
    });
    const invStaff = await prisma.user.create({
      data: {
        fullName: 'Inv A',
        mobile: `9702${suffix}`,
        email: `inv-5c-${Date.now()}@test.local`,
        passwordHash: 'x',
        memberships: { create: { shopId: shopA.id, role: 'INVENTORY_STAFF' } },
      },
    });
    const ownerB = await prisma.user.create({
      data: {
        fullName: 'Owner B',
        mobile: `9703${suffix}`,
        email: `ownerb-5c-${Date.now()}@test.local`,
        passwordHash: 'x',
        memberships: { create: { shopId: shopB.id, role: 'OWNER' } },
      },
    });

    ownerToken = await createSessionToken({ userId: ownerA.id, activeShopId: shopA.id });
    invStaffToken = await createSessionToken({ userId: invStaff.id, activeShopId: shopA.id });
    otherOwnerToken = await createSessionToken({ userId: ownerB.id, activeShopId: shopB.id });

    const customer = await prisma.party.create({
      data: { shopId: shopA.id, partyType: 'CUSTOMER', name: 'Ramesh Bhai', mobile: '9876543210' },
    });
    customerId = customer.id;

    const supplier = await prisma.party.create({
      data: { shopId: shopA.id, partyType: 'SUPPLIER', name: 'Metro Supply', mobile: '9123456789' },
    });
    supplierId = supplier.id;

    const inv1 = await prisma.salesInvoice.create({
      data: {
        shopId: shopA.id,
        invoiceNumber: `INV-5C-1-${suffix}`,
        invoiceDate: new Date('2026-12-25T00:00:00.000Z'),
        customerId: customer.id,
        customerName: customer.name,
        placeOfSupply: 'Gujarat',
        paymentMethod: 'CREDIT',
        discountPaise: 0n,
        taxablePaise: 10000n,
        cgstPaise: 0n,
        sgstPaise: 0n,
        igstPaise: 0n,
        totalGstPaise: 0n,
        grandTotalPaise: 10000n,
        creditDuePaise: 10000n,
        cogsPaise: 7000n,
        status: 'POSTED',
        createdByUserId: ownerA.id,
      },
    });
    inv1Id = inv1.id;

    const inv2 = await prisma.salesInvoice.create({
      data: {
        shopId: shopA.id,
        invoiceNumber: `INV-5C-2-${suffix}`,
        invoiceDate: new Date('2026-12-25T00:00:00.000Z'),
        customerId: customer.id,
        customerName: customer.name,
        placeOfSupply: 'Gujarat',
        paymentMethod: 'CREDIT',
        discountPaise: 0n,
        taxablePaise: 15000n,
        cgstPaise: 0n,
        sgstPaise: 0n,
        igstPaise: 0n,
        totalGstPaise: 0n,
        grandTotalPaise: 15000n,
        creditDuePaise: 15000n,
        cogsPaise: 10000n,
        status: 'POSTED',
        createdByUserId: ownerA.id,
      },
    });
    inv2Id = inv2.id;

    const bill1 = await prisma.purchaseBill.create({
      data: {
        shopId: shopA.id,
        billNumber: `BILL-5C-1-${suffix}`,
        supplierInvoiceNo: `SUPP-5C-${suffix}`,
        placeOfSupply: 'Gujarat',
        billDate: new Date('2026-12-25T00:00:00.000Z'),
        supplierId: supplier.id,
        supplierName: supplier.name,
        paymentMethod: 'CREDIT',
        taxablePaise: 20000n,
        cgstPaise: 0n,
        sgstPaise: 0n,
        igstPaise: 0n,
        totalGstPaise: 0n,
        grandTotalPaise: 20000n,
        payableDuePaise: 20000n,
        status: 'POSTED',
        createdByUserId: ownerA.id,
      },
    });
    bill1Id = bill1.id;

    const custAdv = await prisma.partyPayment.create({
      data: {
        shopId: shopA.id,
        voucherNumber: `REC-5C-${suffix}`,
        paymentDate: new Date('2026-12-25T00:00:00.000Z'),
        partyId: customer.id,
        partyName: customer.name,
        partyType: 'CUSTOMER',
        direction: 'RECEIPT',
        paymentMethod: 'CASH',
        amountPaise: 20000n,
        unallocatedPaise: 20000n,
        status: 'POSTED',
        createdByUserId: ownerA.id,
      },
    });
    custAdvanceId = custAdv.id;

    const suppAdv = await prisma.partyPayment.create({
      data: {
        shopId: shopA.id,
        voucherNumber: `PAY-5C-${suffix}`,
        paymentDate: new Date('2026-12-25T00:00:00.000Z'),
        partyId: supplier.id,
        partyName: supplier.name,
        partyType: 'SUPPLIER',
        direction: 'PAYMENT',
        paymentMethod: 'BANK',
        amountPaise: 12000n,
        unallocatedPaise: 12000n,
        status: 'POSTED',
        createdByUserId: ownerA.id,
      },
    });
    suppAdvanceId = suppAdv.id;
  });

  afterAll(async () => {
    await prisma.paymentAllocation.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
    await prisma.partyPayment.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
    await prisma.partyLedgerEntry.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
    await prisma.salesInvoice.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
    await prisma.purchaseBill.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
    await prisma.party.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
    await prisma.journalLine.deleteMany({ where: { journalEntry: { shopId: { in: [shopAId, shopBId] } } } });
    await prisma.journalEntry.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
    await prisma.auditLog.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
    await prisma.account.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
    await prisma.shopMember.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
    await prisma.shop.deleteMany({ where: { id: { in: [shopAId, shopBId] } } });
  });

  it('allocates customer & supplier advances across invoices without new cash/GL entries, guards errors, and reverses safely', async () => {
    const journalCountBefore = await prisma.journalEntry.count();

    // 1. RBAC & Cross-tenant guards
    const rbacRes = await callAllocate(invStaffToken, custAdvanceId, {
      allocations: [{ salesInvoiceId: inv1Id, amount: '50' }],
    });
    expect(rbacRes.status).toBe(403);

    const crossRes = await callAllocate(otherOwnerToken, custAdvanceId, {
      allocations: [{ salesInvoiceId: inv1Id, amount: '50' }],
    });
    expect(crossRes.status).toBe(404);

    // 2. Over-allocation guard (> advance or > invoice open balance)
    const overRes = await callAllocate(ownerToken, custAdvanceId, {
      allocations: [{ salesInvoiceId: inv1Id, amount: '150' }],
    });
    expect(overRes.status).toBe(400);

    // 3. Partial allocation across 2 customer invoices (₹100 to inv1, ₹50 to inv2 -> ₹50 remaining)
    const allocRes = await callAllocate(ownerToken, custAdvanceId, {
      idempotencyKey: 'idem-cust-1',
      allocations: [
        { salesInvoiceId: inv1Id, amount: '100' },
        { salesInvoiceId: inv2Id, amount: '50' },
      ],
    });
    expect(allocRes.status).toBe(200);
    const allocBody = await allocRes.json();
    expect(allocBody.allocatedPaise).toBe('15000');
    expect(allocBody.remainingUnallocatedPaise).toBe('5000');
    expect(allocBody.idempotentReplay).toBe(false);

    // 4. Duplicate idempotencyKey replay
    const replayRes = await callAllocate(ownerToken, custAdvanceId, {
      idempotencyKey: 'idem-cust-1',
      allocations: [{ salesInvoiceId: inv1Id, amount: '100' }],
    });
    expect(replayRes.status).toBe(200);
    const replayBody = await replayRes.json();
    expect(replayBody.idempotentReplay).toBe(true);

    // 5. Supplier advance allocation (₹120 to bill1 -> ₹0 remaining, ₹80 open on bill1)
    const suppRes = await callAllocate(ownerToken, suppAdvanceId, {
      allocations: [{ purchaseBillId: bill1Id, amount: '120' }],
    });
    expect(suppRes.status).toBe(200);
    const suppBody = await suppRes.json();
    expect(suppBody.remainingUnallocatedPaise).toBe('0');

    const billOpen = await getPurchaseBillOpenBalances(prisma, shopAId, [bill1Id]);
    expect(billOpen.get(bill1Id)).toBe(8000n);

    // 6. Reverse one customer allocation (inv2 ₹50) -> restores advance to ₹100 (10000 paise)
    const allocRow = await prisma.paymentAllocation.findFirstOrThrow({
      where: { shopId: shopAId, paymentId: custAdvanceId, salesInvoiceId: inv2Id },
    });
    const rbacRevRes = await callReverseAlloc(invStaffToken, allocRow.id, 'Unauthorized');
    expect(rbacRevRes.status).toBe(403);

    const revRes = await callReverseAlloc(ownerToken, allocRow.id, 'Allocated to wrong invoice');
    expect(revRes.status).toBe(200);
    const revBody = await revRes.json();
    expect(revBody.restoredPaise).toBe('5000');
    expect(revBody.remainingUnallocatedPaise).toBe('10000');

    // Duplicate reversal attempt returns 404
    const dupRevRes = await callReverseAlloc(ownerToken, allocRow.id, 'Duplicate');
    expect(dupRevRes.status).toBe(404);

    const invOpen = await getSalesInvoiceOpenBalances(prisma, shopAId, [inv1Id, inv2Id]);
    expect(invOpen.get(inv1Id)).toBe(0n);
    expect(invOpen.get(inv2Id)).toBe(15000n);

    // 7. Zero new JournalEntry rows created during advance allocation/reversal
    expect(await prisma.journalEntry.count()).toBe(journalCountBefore);
  }, 20000);
});
