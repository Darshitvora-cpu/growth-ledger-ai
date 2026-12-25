import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { createSessionToken, SESSION_COOKIE_NAME } from '@/lib/auth';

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

import { POST as whatsappPreviewPost } from '@/app/api/whatsapp/preview/route';

async function callPreview(token: string, body: Record<string, unknown>) {
  mockCookieToken = token;
  return whatsappPreviewPost(
    new Request('http://localhost/api/whatsapp/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  );
}

describe('Stage 5A: WhatsApp Preview Integration Tests', () => {
  let shopAId = '';
  let shopBId = '';
  let ownerToken = '';
  let cashierToken = '';
  let invStaffToken = '';
  let otherOwnerToken = '';
  let customerId = '';
  let supplierId = '';
  let invoiceId = '';

  beforeAll(async () => {
    const shopA = await prisma.shop.create({
      data: { name: 'WA Test Shop A', state: 'Gujarat' },
    });
    const shopB = await prisma.shop.create({
      data: { name: 'WA Test Shop B', state: 'Maharashtra' },
    });
    shopAId = shopA.id;
    shopBId = shopB.id;

    const suffix = Date.now().toString().slice(-6);
    const ownerA = await prisma.user.create({
      data: {
        fullName: 'Owner A',
        mobile: `9801${suffix}`,
        email: `owner-wa-${Date.now()}@test.local`,
        passwordHash: 'x',
        memberships: { create: { shopId: shopA.id, role: 'OWNER' } },
      },
    });
    const cashier = await prisma.user.create({
      data: {
        fullName: 'Cashier A',
        mobile: `9802${suffix}`,
        email: `cashier-wa-${Date.now()}@test.local`,
        passwordHash: 'x',
        memberships: { create: { shopId: shopA.id, role: 'CASHIER' } },
      },
    });
    const invStaff = await prisma.user.create({
      data: {
        fullName: 'InvStaff A',
        mobile: `9803${suffix}`,
        email: `inv-wa-${Date.now()}@test.local`,
        passwordHash: 'x',
        memberships: { create: { shopId: shopA.id, role: 'INVENTORY_STAFF' } },
      },
    });
    const ownerB = await prisma.user.create({
      data: {
        fullName: 'Owner B',
        mobile: `9804${suffix}`,
        email: `ownerb-wa-${Date.now()}@test.local`,
        passwordHash: 'x',
        memberships: { create: { shopId: shopB.id, role: 'OWNER' } },
      },
    });

    ownerToken = await createSessionToken({
      userId: ownerA.id,
      activeShopId: shopA.id,
    });
    cashierToken = await createSessionToken({
      userId: cashier.id,
      activeShopId: shopA.id,
    });
    invStaffToken = await createSessionToken({
      userId: invStaff.id,
      activeShopId: shopA.id,
    });
    otherOwnerToken = await createSessionToken({
      userId: ownerB.id,
      activeShopId: shopB.id,
    });

    const customer = await prisma.party.create({
      data: {
        shopId: shopA.id,
        partyType: 'CUSTOMER',
        name: 'Amit Patel',
        mobile: '9876543210',
      },
    });
    customerId = customer.id;

    const supplier = await prisma.party.create({
      data: {
        shopId: shopA.id,
        partyType: 'SUPPLIER',
        name: 'Metro Traders',
        mobile: null,
      },
    });
    supplierId = supplier.id;

    const product = await prisma.product.create({
      data: {
        shopId: shopA.id,
        name: 'Sugar 1kg',
        sku: `SUG-${Date.now()}`,
        unit: 'pcs',
        purchasePricePaise: 3500n,
        sellingPricePaise: 4500n,
        gstRatePercent: 0,
        taxInclusive: true,
        currentStockMilli: 10000n,
      },
    });

    const invoice = await prisma.salesInvoice.create({
      data: {
        shopId: shopA.id,
        invoiceNumber: `INV-WA-${Date.now()}`,
        invoiceDate: new Date('2026-12-25T00:00:00.000Z'),
        customerId: customer.id,
        customerName: customer.name,
        customerMobile: customer.mobile,
        placeOfSupply: 'Gujarat',
        paymentMethod: 'CREDIT',
        discountPaise: 0n,
        taxablePaise: 9000n,
        cgstPaise: 0n,
        sgstPaise: 0n,
        igstPaise: 0n,
        totalGstPaise: 0n,
        grandTotalPaise: 9000n,
        creditDuePaise: 9000n,
        cogsPaise: 7000n,
        status: 'POSTED',
        createdByUserId: ownerA.id,
        items: {
          create: {
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            unit: product.unit,
            qtyMilli: 2000n,
            unitPricePaise: 4500n,
            discountPaise: 0n,
            taxablePaise: 9000n,
            gstRatePercent: 0,
            cgstPaise: 0n,
            sgstPaise: 0n,
            igstPaise: 0n,
            lineTotalPaise: 9000n,
            cogsPaise: 7000n,
          },
        },
      },
    });
    invoiceId = invoice.id;

    await prisma.partyLedgerEntry.createMany({
      data: [
        {
          shopId: shopA.id,
          partyId: customer.id,
          entryType: 'SALE',
          voucherNo: invoice.invoiceNumber,
          entryDate: new Date('2026-12-25T00:00:00.000Z'),
          description: 'Credit sale',
          partyAccountCode: '1100',
          offsetAccountCode: '4001',
          partyDebitPaise: 9000n,
          partyCreditPaise: 0n,
        },
        {
          shopId: shopA.id,
          partyId: supplier.id,
          entryType: 'PURCHASE',
          voucherNo: `PUR-WA-${Date.now()}`,
          entryDate: new Date('2026-12-25T00:00:00.000Z'),
          description: 'Credit purchase',
          partyAccountCode: '2100',
          offsetAccountCode: '1200',
          partyDebitPaise: 0n,
          partyCreditPaise: 5000n,
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.salesInvoiceItem.deleteMany({ where: { salesInvoice: { shopId: { in: [shopAId, shopBId] } } } });
    await prisma.salesInvoice.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
    await prisma.partyLedgerEntry.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
    await prisma.party.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
    await prisma.product.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
    await prisma.shopMember.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
    await prisma.shop.deleteMany({ where: { id: { in: [shopAId, shopBId] } } });
  });

  it('generates invoice, customer reminder, and supplier reminder previews without mutating DB', async () => {
    const journalCountBefore = await prisma.journalEntry.count();
    const ledgerCountBefore = await prisma.partyLedgerEntry.count();
    const invoiceCountBefore = await prisma.salesInvoice.count();

    // 1. Invoice preview
    const invRes = await callPreview(ownerToken, { kind: 'INVOICE', invoiceId });
    expect(invRes.status).toBe(200);
    const invBody = await invRes.json();
    expect(invBody.missingPhone).toBe(false);
    expect(invBody.recipientPhone).toBe('919876543210');
    expect(invBody.messageText).toContain('90.00');
    expect(invBody.url).toContain('https://wa.me/919876543210?text=');

    // 2. Customer reminder preview
    const custRes = await callPreview(ownerToken, {
      kind: 'CUSTOMER_REMINDER',
      partyId: customerId,
    });
    expect(custRes.status).toBe(200);
    const custBody = await custRes.json();
    expect(custBody.messageText).toContain('Amit Patel');
    expect(custBody.messageText).toContain('90.00');

    // 3. Supplier reminder preview (missing phone)
    const suppRes = await callPreview(ownerToken, {
      kind: 'SUPPLIER_REMINDER',
      partyId: supplierId,
    });
    expect(suppRes.status).toBe(200);
    const suppBody = await suppRes.json();
    expect(suppBody.missingPhone).toBe(true);
    expect(suppBody.url.startsWith('https://wa.me/?text=')).toBe(true);
    expect(suppBody.messageText).toContain('50.00');

    // 4. Cross-tenant isolation
    const crossRes = await callPreview(otherOwnerToken, { kind: 'INVOICE', invoiceId });
    expect(crossRes.status).toBe(404);

    // 5. RBAC
    const cashierRemRes = await callPreview(cashierToken, {
      kind: 'CUSTOMER_REMINDER',
      partyId: customerId,
    });
    expect(cashierRemRes.status).toBe(403);

    const invStaffRes = await callPreview(invStaffToken, { kind: 'INVOICE', invoiceId });
    expect(invStaffRes.status).toBe(403);

    // 6. Zero financial mutations
    expect(await prisma.journalEntry.count()).toBe(journalCountBefore);
    expect(await prisma.partyLedgerEntry.count()).toBe(ledgerCountBefore);
    expect(await prisma.salesInvoice.count()).toBe(invoiceCountBefore);
  });
});
