import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { AuthError, createSessionToken, hashPassword, requireShopContext, verifyPassword } from '@/lib/auth';

const userIds: string[] = [];
const shopIds: string[] = [];

describe('Stage 1 Integration: Auth, Shop Isolation, RBAC & Audit Logs', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    if (shopIds.length) await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
    if (userIds.length) {
      await prisma.auditLog.deleteMany({ where: { actorUserId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.$disconnect();
  });

  it('isolates shop data, logs cross-shop access denials, and blocks unauthorized cashier actions', async () => {
    const suffix = Date.now().toString();
    const pw = await hashPassword('ShopPass123');
    expect(await verifyPassword('ShopPass123', pw)).toBe(true);

    const ownerA = await prisma.user.create({
      data: { fullName: 'Owner A', mobile: `+9198001${suffix.slice(-5)}`, email: `a-${suffix}@ai.in`, passwordHash: pw },
    });
    const ownerB = await prisma.user.create({
      data: { fullName: 'Owner B', mobile: `+9198002${suffix.slice(-5)}`, email: `b-${suffix}@ai.in`, passwordHash: pw },
    });
    const cashierA = await prisma.user.create({
      data: { fullName: 'Cashier A', mobile: `+9198003${suffix.slice(-5)}`, email: `c-${suffix}@ai.in`, passwordHash: pw },
    });
    userIds.push(ownerA.id, ownerB.id, cashierA.id);

    const shopA = await prisma.shop.create({ data: { name: 'Shop A', state: 'Maharashtra' } });
    const shopB = await prisma.shop.create({ data: { name: 'Shop B', state: 'Gujarat' } });
    shopIds.push(shopA.id, shopB.id);

    await prisma.shopMember.createMany({
      data: [
        { shopId: shopA.id, userId: ownerA.id, role: 'OWNER' },
        { shopId: shopB.id, userId: ownerB.id, role: 'OWNER' },
        { shopId: shopA.id, userId: cashierA.id, role: 'CASHIER' },
      ],
    });

    // Cross-shop access must fail with 403 and log ACCESS_DENIED_CROSS_SHOP
    await expect(
      requireShopContext({
        requestedShopId: shopB.id,
        requiredPermission: 'SHOP_READ',
        tokenPayload: { userId: ownerA.id, activeShopId: shopA.id },
      })
    ).rejects.toThrow(AuthError);

    const denied = await prisma.auditLog.findFirst({
      where: { actorUserId: ownerA.id, action: 'ACCESS_DENIED_CROSS_SHOP', entityId: shopB.id },
    });
    expect(denied).not.toBeNull();

    // Cashier cannot view profit or add staff
    const tok = await createSessionToken({ userId: cashierA.id, activeShopId: shopA.id });
    expect(tok.length).toBeGreaterThan(20);

    await expect(
      requireShopContext({
        requestedShopId: shopA.id,
        requiredPermission: 'REPORTS_PROFIT_READ',
        tokenPayload: { userId: cashierA.id, activeShopId: shopA.id },
      })
    ).rejects.toThrow(AuthError);

    await expect(
      requireShopContext({
        requestedShopId: shopA.id,
        requiredPermission: 'STAFF_MANAGE',
        tokenPayload: { userId: cashierA.id, activeShopId: shopA.id },
      })
    ).rejects.toThrow(AuthError);

    await expect(
      requireShopContext({
        requestedShopId: shopA.id,
        requiredPermission: 'AUDIT_READ',
        tokenPayload: { userId: cashierA.id, activeShopId: shopA.id },
      })
    ).rejects.toThrow(AuthError);

    const permDenied = await prisma.auditLog.findFirst({
      where: { actorUserId: cashierA.id, action: 'ACCESS_DENIED_PERMISSION', entityId: 'STAFF_MANAGE' },
    });
    expect(permDenied).not.toBeNull();
  });
});
