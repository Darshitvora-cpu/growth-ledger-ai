import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { hashPassword } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import {
  createCategoryForShop,
  createProductForShop,
  listCategoriesForShop,
  listProductsForShop,
  ProductError,
  updateProductForShop,
} from '@/lib/services/products';

describe('Milestone 2A Integration Tests — Product Catalogue & Multi-Tenant Isolation', () => {
  const createdUserIds: string[] = [];
  const createdShopIds: string[] = [];

  let userAId = '';
  let userBId = '';
  let shopAId = '';
  let shopBId = '';
  let maggiId = '';

  beforeAll(async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const passHash = await hashPassword('TestPass@123');

    const userA = await prisma.user.create({
      data: {
        fullName: 'Milestone2A Owner A',
        email: `m2a_owner_a_${suffix}@test.local`,
        mobile: `98${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    const userB = await prisma.user.create({
      data: {
        fullName: 'Milestone2A Owner B',
        email: `m2a_owner_b_${suffix}@test.local`,
        mobile: `97${String(Date.now()).slice(-8)}`,
        passwordHash: passHash,
      },
    });
    userAId = userA.id;
    userBId = userB.id;
    createdUserIds.push(userAId, userBId);

    const shopA = await prisma.shop.create({
      data: {
        name: `Test Shop A ${suffix}`,
        category: 'Grocery & Kirana',
        state: 'Maharashtra',
        costingMethod: 'FIFO',
        language: 'en',
        members: { create: { userId: userAId, role: 'OWNER' } },
      },
    });
    const shopB = await prisma.shop.create({
      data: {
        name: `Test Shop B ${suffix}`,
        category: 'Pharmacy',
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
      await prisma.stockMovement.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.inventoryLot.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.journalLine.deleteMany({
        where: { journalEntry: { shopId: { in: createdShopIds } } },
      });
      await prisma.journalEntry.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.account.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.product.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.productCategory.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.shopMember.deleteMany({ where: { shopId: { in: createdShopIds } } });
      await prisma.shop.deleteMany({ where: { id: { in: createdShopIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it('creates custom categories and prevents duplicate category names', async () => {
    const created = await createCategoryForShop({
      shopId: shopAId,
      actorUserId: userAId,
      name: 'Pooja Items',
    });
    expect(created.name).toBe('Pooja Items');

    const listed = await listCategoriesForShop(shopAId);
    expect(listed.categories).toContain('Pooja Items');
    expect(listed.categories).toContain('Grocery & Staples');

    await expect(
      createCategoryForShop({
        shopId: shopAId,
        actorUserId: userAId,
        name: 'Pooja Items',
      })
    ).rejects.toThrow(ProductError);
  });

  it('creates products with auto SKU, paise/milli persistence, stock alerts, and audit log', async () => {
    const maggi = await createProductForShop({
      shopId: shopAId,
      actorUserId: userAId,
      name: 'Maggi 70g',
      categoryName: 'Snacks & Beverages',
      barcode: '8901058000111',
      unit: 'pkt',
      purchasePrice: '11.50',
      sellingPrice: '14.00',
      gstRatePercent: 12,
      hsnCode: '1902',
      taxInclusive: true,
      openingStock: '3',
      minStock: '5',
    });
    maggiId = maggi.id;
    expect(maggi.sku).toBe('SKU-0001');
    expect(maggi.purchasePricePaise).toBe(1150n);
    expect(maggi.sellingPricePaise).toBe(1400n);
    expect(maggi.currentStockMilli).toBe(3000n);

    const oil = await createProductForShop({
      shopId: shopAId,
      actorUserId: userAId,
      name: 'Sunflower Oil 1L',
      categoryName: 'Grocery & Staples',
      sku: 'OIL-1L',
      barcode: '8901058000222',
      unit: 'L',
      purchasePrice: '130',
      sellingPrice: '155',
      gstRatePercent: 5,
      hsnCode: '1512',
      taxInclusive: true,
      openingStock: '0',
      minStock: '4',
    });
    expect(oil.sku).toBe('OIL-1L');

    const audit = await prisma.auditLog.findFirst({
      where: { shopId: shopAId, entityId: maggi.id, action: 'PRODUCT_CREATED' },
    });
    expect(audit).not.toBeNull();
  });

  it('blocks duplicate SKU/barcode in the same shop but isolates across shops', async () => {
    await expect(
      createProductForShop({
        shopId: shopAId,
        actorUserId: userAId,
        name: 'Duplicate Barcode',
        categoryName: 'General',
        barcode: '8901058000111',
        unit: 'pcs',
        purchasePrice: '10',
        sellingPrice: '12',
        gstRatePercent: 5,
        taxInclusive: true,
        openingStock: '1',
        minStock: '1',
      })
    ).rejects.toThrow(ProductError);

    await expect(
      createProductForShop({
        shopId: shopAId,
        actorUserId: userAId,
        name: 'Duplicate SKU',
        categoryName: 'General',
        sku: 'oil-1l',
        unit: 'pcs',
        purchasePrice: '10',
        sellingPrice: '12',
        gstRatePercent: 5,
        taxInclusive: true,
        openingStock: '1',
        minStock: '1',
      })
    ).rejects.toThrow(ProductError);

    // Shop B can use the exact same barcode & SKU safely without seeing Shop A products
    const shopBItem = await createProductForShop({
      shopId: shopBId,
      actorUserId: userBId,
      name: 'Shop B Oil',
      categoryName: 'General',
      sku: 'OIL-1L',
      barcode: '8901058000111',
      unit: 'L',
      purchasePrice: '140',
      sellingPrice: '160',
      gstRatePercent: 5,
      taxInclusive: true,
      openingStock: '10',
      minStock: '2',
    });
    expect(shopBItem.shopId).toBe(shopBId);

    const shopBList = await listProductsForShop({
      shopId: shopBId,
      includeCost: true,
    });
    expect(shopBList.summary.totalProducts).toBe(1);
    expect(shopBList.products.map((p) => p.name)).toEqual(['Shop B Oil']);
  });

  it('supports search, category & stock alert filters, and masks cost for Cashier', async () => {
    const ownerView = await listProductsForShop({
      shopId: shopAId,
      includeCost: hasPermission('OWNER', 'PRODUCT_COST_READ'),
    });
    expect(ownerView.summary.totalProducts).toBe(2);
    expect(ownerView.summary.lowStockCount).toBe(1);
    expect(ownerView.summary.outOfStockCount).toBe(1);
    expect(ownerView.summary.estimatedStockValuePaise).toBe('3450');

    const cashierView = await listProductsForShop({
      shopId: shopAId,
      includeCost: hasPermission('CASHIER', 'PRODUCT_COST_READ'),
    });
    expect(cashierView.summary.estimatedStockValuePaise).toBeNull();
    expect(cashierView.products[0].purchasePricePaise).toBeNull();

    const byBarcode = await listProductsForShop({
      shopId: shopAId,
      search: '8901058000111',
      includeCost: true,
    });
    expect(byBarcode.products).toHaveLength(1);
    expect(byBarcode.products[0].name).toBe('Maggi 70g');

    const outOfStockOnly = await listProductsForShop({
      shopId: shopAId,
      stockStatus: 'OUT_OF_STOCK',
      includeCost: true,
    });
    expect(outOfStockOnly.products).toHaveLength(1);
    expect(outOfStockOnly.products[0].name).toBe('Sunflower Oil 1L');
  });

  it('updates products cleanly and blocks cross-shop updates', async () => {
    const updated = await updateProductForShop({
      shopId: shopAId,
      productId: maggiId,
      actorUserId: userAId,
      data: { sellingPrice: '15.00', minStock: '2' },
    });
    expect(updated.sellingPricePaise).toBe(1500n);
    expect(updated.minStockMilli).toBe(2000n);

    await expect(
      updateProductForShop({
        shopId: shopBId,
        productId: maggiId,
        actorUserId: userBId,
        data: { sellingPrice: '99.00' },
      })
    ).rejects.toThrow(ProductError);
  });
});
