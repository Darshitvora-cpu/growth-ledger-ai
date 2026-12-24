import { prisma } from '@/lib/prisma';
import { recordAuditLog } from '@/lib/audit';
import { CANONICAL_COA_CODES, ensureAccountByCode, postBalancedJournal } from '@/lib/accounting';
import { getStockAlertStatus, qtyToMilli, rupeesToPaise } from '@/lib/format';
import { recordStockIn } from '@/lib/inventory';

export class ProductError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const DEFAULT_PRODUCT_CATEGORIES = [
  'General',
  'Grocery & Staples',
  'Snacks & Beverages',
  'Dairy & Bakery',
  'Personal Care',
  'Household',
  'Pharmacy',
  'Electronics',
  'Hardware',
];

export async function listCategoriesForShop(shopId: string) {
  const custom = await prisma.productCategory.findMany({
    where: { shopId },
    orderBy: { name: 'asc' },
  });
  const names = Array.from(new Set([...DEFAULT_PRODUCT_CATEGORIES, ...custom.map((c) => c.name)]));
  return { categories: names, customCategories: custom };
}

export async function createCategoryForShop(params: {
  shopId: string;
  actorUserId: string;
  name: string;
}) {
  const clean = params.name.trim();
  const exists = await prisma.productCategory.findUnique({
    where: { shopId_name: { shopId: params.shopId, name: clean } },
  });
  if (exists || DEFAULT_PRODUCT_CATEGORIES.some((c) => c.toLowerCase() === clean.toLowerCase())) {
    throw new ProductError(`Category "${clean}" already exists.`, 409);
  }

  const created = await prisma.productCategory.create({
    data: { shopId: params.shopId, name: clean },
  });

  await recordAuditLog({
    shopId: params.shopId,
    actorUserId: params.actorUserId,
    action: 'PRODUCT_CATEGORY_CREATED',
    entityType: 'ProductCategory',
    entityId: created.id,
    details: { name: created.name },
  });

  return created;
}

export async function listProductsForShop(params: {
  shopId: string;
  search?: string;
  category?: string;
  stockStatus?: string;
  includeCost: boolean;
}) {
  const q = params.search?.trim() ?? '';
  const cat = params.category?.trim() ?? '';

  const allActive = await prisma.product.findMany({
    where: {
      shopId: params.shopId,
      isActive: true,
      ...(cat && cat !== 'ALL' ? { categoryName: cat } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q } },
              { sku: { contains: q } },
              { barcode: { contains: q } },
              { hsnCode: { contains: q } },
            ],
          }
        : {}),
    },
    orderBy: { name: 'asc' },
  });

  let outOfStockCount = 0;
  let lowStockCount = 0;
  let totalOpeningStockValuePaise = 0n;

  const enriched = allActive.map((p) => {
    const alertStatus = getStockAlertStatus(p.currentStockMilli, p.minStockMilli);
    if (alertStatus === 'OUT_OF_STOCK') outOfStockCount += 1;
    else if (alertStatus === 'LOW_STOCK') lowStockCount += 1;

    totalOpeningStockValuePaise +=
      p.stockValuePaise > 0n
        ? p.stockValuePaise
        : (p.currentStockMilli * p.purchasePricePaise + 500n) / 1000n;

    return {
      id: p.id,
      shopId: p.shopId,
      categoryName: p.categoryName,
      name: p.name,
      sku: p.sku,
      barcode: p.barcode,
      unit: p.unit,
      purchasePricePaise: params.includeCost ? p.purchasePricePaise.toString() : null,
      sellingPricePaise: p.sellingPricePaise.toString(),
      gstRatePercent: p.gstRatePercent,
      hsnCode: p.hsnCode,
      taxInclusive: p.taxInclusive,
      openingStockMilli: p.openingStockMilli.toString(),
      currentStockMilli: p.currentStockMilli.toString(),
      minStockMilli: p.minStockMilli.toString(),
      alertStatus,
    };
  });

  const filtered =
    params.stockStatus && params.stockStatus !== 'ALL'
      ? enriched.filter((p) => p.alertStatus === params.stockStatus)
      : enriched;

  return {
    summary: {
      totalProducts: enriched.length,
      outOfStockCount,
      lowStockCount,
      estimatedStockValuePaise: params.includeCost ? totalOpeningStockValuePaise.toString() : null,
    },
    products: filtered,
  };
}

export async function createProductForShop(params: {
  shopId: string;
  actorUserId: string;
  name: string;
  categoryName: string;
  sku?: string;
  barcode?: string;
  unit: string;
  purchasePrice: string | number;
  sellingPrice: string | number;
  gstRatePercent: number;
  hsnCode?: string;
  taxInclusive: boolean;
  openingStock: string | number;
  minStock: string | number;
}) {
  const purchasePricePaise = rupeesToPaise(params.purchasePrice);
  const sellingPricePaise = rupeesToPaise(params.sellingPrice);
  const openingStockMilli = qtyToMilli(params.openingStock);
  const minStockMilli = qtyToMilli(params.minStock);

  return prisma.$transaction(async (tx) => {
    const cleanBarcode = params.barcode?.trim() || null;
    if (cleanBarcode) {
      const dupBarcode = await tx.product.findFirst({
        where: { shopId: params.shopId, barcode: cleanBarcode, isActive: true },
        select: { id: true, name: true },
      });
      if (dupBarcode) {
        throw new ProductError(`Barcode "${cleanBarcode}" is already used by "${dupBarcode.name}".`, 409);
      }
    }

    let sku = params.sku?.trim().toUpperCase();
    if (!sku) {
      const count = await tx.product.count({ where: { shopId: params.shopId } });
      sku = `SKU-${String(count + 1).padStart(4, '0')}`;
    } else {
      const dupSku = await tx.product.findUnique({
        where: { shopId_sku: { shopId: params.shopId, sku } },
        select: { id: true },
      });
      if (dupSku) {
        throw new ProductError(`SKU "${sku}" already exists in this shop.`, 409);
      }
    }

    const catName = params.categoryName.trim() || 'General';
    const catRecord = await tx.productCategory.upsert({
      where: { shopId_name: { shopId: params.shopId, name: catName } },
      update: {},
      create: { shopId: params.shopId, name: catName },
    });

    const product = await tx.product.create({
      data: {
        shopId: params.shopId,
        categoryId: catRecord.id,
        categoryName: catName,
        name: params.name.trim(),
        sku,
        barcode: cleanBarcode,
        unit: params.unit,
        purchasePricePaise,
        sellingPricePaise,
        gstRatePercent: params.gstRatePercent,
        hsnCode: params.hsnCode?.trim() || null,
        taxInclusive: params.taxInclusive,
        openingStockMilli,
        currentStockMilli: 0n,
        stockValuePaise: 0n,
        minStockMilli,
      },
    });

    if (openingStockMilli > 0n) {
      const stockIn = await recordStockIn(tx, {
        shopId: params.shopId,
        productId: product.id,
        qtyMilli: openingStockMilli,
        unitCostPaise: purchasePricePaise,
        sourceType: 'OPENING_STOCK',
        sourceId: product.id,
        note: `Opening stock for ${product.name}`,
        actorUserId: params.actorUserId,
      });

      if (stockIn.totalCostPaise > 0n) {
        const [invAcc, capAcc] = await Promise.all([
          ensureAccountByCode(tx, params.shopId, CANONICAL_COA_CODES.INVENTORY),
          ensureAccountByCode(tx, params.shopId, CANONICAL_COA_CODES.OWNERS_CAPITAL),
        ]);
        const je = await postBalancedJournal(tx, {
          shopId: params.shopId,
          entryDate: new Date(),
          sourceType: 'OPENING_BALANCE',
          sourceId: stockIn.movement.id,
          description: `Opening stock: ${product.name}`,
          createdByUserId: params.actorUserId,
          lines: [
            {
              accountId: invAcc.id,
              debitPaise: stockIn.totalCostPaise,
              creditPaise: 0n,
              narration: `Opening inventory (${product.sku})`,
            },
            {
              accountId: capAcc.id,
              debitPaise: 0n,
              creditPaise: stockIn.totalCostPaise,
              narration: `Opening inventory equity (${product.sku})`,
            },
          ],
        });
        await tx.stockMovement.update({
          where: { id: stockIn.movement.id },
          data: { journalEntryId: je.id },
        });
      }
    }

    const hydrated = await tx.product.findUniqueOrThrow({ where: { id: product.id } });

    await recordAuditLog(
      {
        shopId: params.shopId,
        actorUserId: params.actorUserId,
        action: 'PRODUCT_CREATED',
        entityType: 'Product',
        entityId: hydrated.id,
        details: {
          sku: hydrated.sku,
          barcode: hydrated.barcode,
          name: hydrated.name,
          categoryName: hydrated.categoryName,
          gstRatePercent: hydrated.gstRatePercent,
          openingStockMilli: hydrated.openingStockMilli.toString(),
          stockValuePaise: hydrated.stockValuePaise.toString(),
        },
      },
      tx
    );

    return hydrated;
  });
}

export async function updateProductForShop(params: {
  shopId: string;
  productId: string;
  actorUserId: string;
  data: {
    name?: string;
    categoryName?: string;
    barcode?: string;
    unit?: string;
    purchasePrice?: string | number;
    sellingPrice?: string | number;
    gstRatePercent?: number;
    hsnCode?: string;
    taxInclusive?: boolean;
    minStock?: string | number;
    isActive?: boolean;
  };
}) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.product.findFirst({
      where: { id: params.productId, shopId: params.shopId },
    });
    if (!existing) {
      throw new ProductError('Product not found in this shop.', 404);
    }

    const cleanBarcode =
      params.data.barcode !== undefined ? params.data.barcode.trim() || null : undefined;
    if (cleanBarcode && cleanBarcode !== existing.barcode) {
      const dupBarcode = await tx.product.findFirst({
        where: {
          shopId: params.shopId,
          barcode: cleanBarcode,
          isActive: true,
          id: { not: existing.id },
        },
      });
      if (dupBarcode) {
        throw new ProductError(`Barcode "${cleanBarcode}" is already assigned to "${dupBarcode.name}".`, 409);
      }
    }

    let categoryId = existing.categoryId;
    let categoryName = existing.categoryName;
    if (params.data.categoryName !== undefined) {
      categoryName = params.data.categoryName.trim() || 'General';
      const cat = await tx.productCategory.upsert({
        where: { shopId_name: { shopId: params.shopId, name: categoryName } },
        update: {},
        create: { shopId: params.shopId, name: categoryName },
      });
      categoryId = cat.id;
    }

    const updated = await tx.product.update({
      where: { id: existing.id },
      data: {
        ...(params.data.name !== undefined ? { name: params.data.name.trim() } : {}),
        categoryId,
        categoryName,
        ...(cleanBarcode !== undefined ? { barcode: cleanBarcode } : {}),
        ...(params.data.unit !== undefined ? { unit: params.data.unit } : {}),
        ...(params.data.purchasePrice !== undefined
          ? { purchasePricePaise: rupeesToPaise(params.data.purchasePrice) }
          : {}),
        ...(params.data.sellingPrice !== undefined
          ? { sellingPricePaise: rupeesToPaise(params.data.sellingPrice) }
          : {}),
        ...(params.data.gstRatePercent !== undefined
          ? { gstRatePercent: params.data.gstRatePercent }
          : {}),
        ...(params.data.hsnCode !== undefined
          ? { hsnCode: params.data.hsnCode.trim() || null }
          : {}),
        ...(params.data.taxInclusive !== undefined ? { taxInclusive: params.data.taxInclusive } : {}),
        ...(params.data.minStock !== undefined
          ? { minStockMilli: qtyToMilli(params.data.minStock) }
          : {}),
        ...(params.data.isActive !== undefined ? { isActive: params.data.isActive } : {}),
      },
    });

    await recordAuditLog(
      {
        shopId: params.shopId,
        actorUserId: params.actorUserId,
        action: 'PRODUCT_UPDATED',
        entityType: 'Product',
        entityId: updated.id,
        details: { sku: updated.sku, name: updated.name },
      },
      tx
    );

    return updated;
  });
}
