import type { DbClient } from './audit';
import { recordAuditLog } from './audit';
import { CANONICAL_COA_CODES, ensureAccountByCode, postBalancedJournal } from './accounting';
import { formatQty } from './format';

export class InventoryError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function computeLineCostPaise(qtyMilli: bigint, unitCostPaise: bigint): bigint {
  if (qtyMilli <= 0n || unitCostPaise <= 0n) return 0n;
  return (qtyMilli * unitCostPaise + 500n) / 1000n;
}

export function computeWeightedUnitCostPaise(
  stockValuePaise: bigint,
  currentStockMilli: bigint
): bigint {
  if (currentStockMilli <= 0n || stockValuePaise <= 0n) return 0n;
  return (stockValuePaise * 1000n + currentStockMilli / 2n) / currentStockMilli;
}

export interface StockInParams {
  shopId: string;
  productId: string;
  qtyMilli: bigint;
  unitCostPaise: bigint;
  sourceType: 'OPENING_STOCK' | 'PURCHASE' | 'ADJUSTMENT_IN' | 'SALES_RETURN';
  sourceId?: string;
  journalEntryId?: string;
  batchNumber?: string;
  expiryDate?: Date | null;
  receivedAt?: Date;
  note?: string;
  actorUserId: string;
}

/**
 * Record stock inward with a traceable InventoryLot and StockMovement.
 * Works uniformly for both FIFO and WEIGHTED_AVERAGE shop costing policies.
 */
export async function recordStockIn(db: DbClient, params: StockInParams) {
  if (params.qtyMilli <= 0n) {
    throw new InventoryError('Incoming stock quantity must be greater than zero.');
  }
  if (params.unitCostPaise < 0n) {
    throw new InventoryError('Unit cost cannot be negative.');
  }

  const product = await db.product.findFirst({
    where: { id: params.productId, shopId: params.shopId },
  });
  if (!product) {
    throw new InventoryError('Product not found for this shop.', 404);
  }

  const totalCostPaise = computeLineCostPaise(params.qtyMilli, params.unitCostPaise);
  const newQtyMilli = product.currentStockMilli + params.qtyMilli;
  const newValuePaise = product.stockValuePaise + totalCostPaise;

  const lot = await db.inventoryLot.create({
    data: {
      shopId: params.shopId,
      productId: product.id,
      sourceType: params.sourceType,
      sourceId: params.sourceId ?? null,
      batchNumber: params.batchNumber ?? null,
      expiryDate: params.expiryDate ?? null,
      unitCostPaise: params.unitCostPaise,
      initialQtyMilli: params.qtyMilli,
      remainingQtyMilli: params.qtyMilli,
      receivedAt: params.receivedAt ?? new Date(),
    },
  });

  await db.product.update({
    where: { id: product.id },
    data: {
      currentStockMilli: newQtyMilli,
      stockValuePaise: newValuePaise,
    },
  });

  const movement = await db.stockMovement.create({
    data: {
      shopId: params.shopId,
      productId: product.id,
      direction: 'IN',
      sourceType: params.sourceType,
      sourceId: params.sourceId ?? null,
      journalEntryId: params.journalEntryId ?? null,
      qtyMilli: params.qtyMilli,
      unitCostPaise: params.unitCostPaise,
      totalCostPaise,
      balanceQtyMilli: newQtyMilli,
      balanceValPaise: newValuePaise,
      note: params.note ?? null,
      lotBreakdownJson: JSON.stringify([
        {
          lotId: lot.id,
          qtyMilli: params.qtyMilli.toString(),
          unitCostPaise: params.unitCostPaise.toString(),
        },
      ]),
      createdByUserId: params.actorUserId,
    },
  });

  return {
    lot,
    movement,
    totalCostPaise,
    newQtyMilli,
    newValuePaise,
  };
}

export interface StockOutParams {
  shopId: string;
  productId: string;
  qtyMilli: bigint;
  sourceType: 'SALE' | 'PURCHASE_RETURN' | 'ADJUSTMENT_OUT';
  sourceId?: string;
  journalEntryId?: string;
  note?: string;
  actorUserId: string;
}

/**
 * Deduct stock according to the shop's costing policy (FIFO or WEIGHTED_AVERAGE).
 * Never allows negative stock and records lot-level traceability on every outward movement.
 */
export async function recordStockOut(db: DbClient, params: StockOutParams) {
  if (params.qtyMilli <= 0n) {
    throw new InventoryError('Outgoing stock quantity must be greater than zero.');
  }

  const shop = await db.shop.findUnique({
    where: { id: params.shopId },
    select: { id: true, costingMethod: true },
  });
  if (!shop) {
    throw new InventoryError('Shop not found.', 404);
  }

  const product = await db.product.findFirst({
    where: { id: params.productId, shopId: params.shopId },
  });
  if (!product) {
    throw new InventoryError('Product not found for this shop.', 404);
  }

  if (params.qtyMilli > product.currentStockMilli) {
    throw new InventoryError(
      `Insufficient stock for ${product.name}. Available: ${formatQty(
        product.currentStockMilli,
        product.unit
      )}, requested: ${formatQty(params.qtyMilli, product.unit)}.`
    );
  }

  const lots = await db.inventoryLot.findMany({
    where: {
      shopId: params.shopId,
      productId: product.id,
      remainingQtyMilli: { gt: 0n },
    },
    orderBy: [{ receivedAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });

  let remainingToDeduct = params.qtyMilli;
  let fifoCostPaise = 0n;
  const lotBreakdown: Array<{ lotId: string; qtyMilli: string; unitCostPaise: string }> = [];

  for (const lot of lots) {
    if (remainingToDeduct <= 0n) break;
    const takeMilli =
      lot.remainingQtyMilli >= remainingToDeduct ? remainingToDeduct : lot.remainingQtyMilli;

    fifoCostPaise += computeLineCostPaise(takeMilli, lot.unitCostPaise);
    remainingToDeduct -= takeMilli;

    await db.inventoryLot.update({
      where: { id: lot.id },
      data: { remainingQtyMilli: lot.remainingQtyMilli - takeMilli },
    });

    lotBreakdown.push({
      lotId: lot.id,
      qtyMilli: takeMilli.toString(),
      unitCostPaise: lot.unitCostPaise.toString(),
    });
  }

  if (remainingToDeduct > 0n) {
    throw new InventoryError(
      `Inventory lot mismatch for ${product.name}: missing ${formatQty(
        remainingToDeduct,
        product.unit
      )} in stock lots.`
    );
  }

  let totalCostPaise: bigint;
  if (params.qtyMilli === product.currentStockMilli) {
    totalCostPaise = product.stockValuePaise;
  } else if (shop.costingMethod === 'WEIGHTED_AVERAGE') {
    totalCostPaise =
      (params.qtyMilli * product.stockValuePaise + product.currentStockMilli / 2n) /
      product.currentStockMilli;
  } else {
    totalCostPaise = fifoCostPaise;
  }

  const unitCostPaise = computeWeightedUnitCostPaise(totalCostPaise, params.qtyMilli);
  const newQtyMilli = product.currentStockMilli - params.qtyMilli;
  const newValuePaise =
    product.stockValuePaise >= totalCostPaise ? product.stockValuePaise - totalCostPaise : 0n;

  await db.product.update({
    where: { id: product.id },
    data: {
      currentStockMilli: newQtyMilli,
      stockValuePaise: newValuePaise,
    },
  });

  const movement = await db.stockMovement.create({
    data: {
      shopId: params.shopId,
      productId: product.id,
      direction: 'OUT',
      sourceType: params.sourceType,
      sourceId: params.sourceId ?? null,
      journalEntryId: params.journalEntryId ?? null,
      qtyMilli: params.qtyMilli,
      unitCostPaise,
      totalCostPaise,
      balanceQtyMilli: newQtyMilli,
      balanceValPaise: newValuePaise,
      note: params.note ?? null,
      lotBreakdownJson: JSON.stringify(lotBreakdown),
      createdByUserId: params.actorUserId,
    },
  });

  return {
    movement,
    totalCostPaise,
    unitCostPaise,
    newQtyMilli,
    newValuePaise,
    costingMethod: shop.costingMethod,
    lotBreakdown,
  };
}

/**
 * Post a traceable stock adjustment paired with a balanced GL entry (1200 <-> 5200).
 */
export async function postStockAdjustment(
  db: DbClient,
  params: {
    shopId: string;
    productId: string;
    direction: 'IN' | 'OUT';
    qtyMilli: bigint;
    unitCostPaise?: bigint;
    reason: string;
    actorUserId: string;
  }
) {
  const reason = params.reason.trim();
  if (reason.length < 3) {
    throw new InventoryError('Please enter a reason for this stock adjustment.');
  }

  const inventoryAcc = await ensureAccountByCode(db, params.shopId, CANONICAL_COA_CODES.INVENTORY);
  const adjAcc = await ensureAccountByCode(
    db,
    params.shopId,
    CANONICAL_COA_CODES.INVENTORY_ADJUSTMENT
  );

  if (params.direction === 'IN') {
    const unitCostPaise = params.unitCostPaise ?? 0n;
    if (unitCostPaise < 0n) {
      throw new InventoryError('Adjustment unit cost cannot be negative.');
    }

    const res = await recordStockIn(db, {
      shopId: params.shopId,
      productId: params.productId,
      qtyMilli: params.qtyMilli,
      unitCostPaise,
      sourceType: 'ADJUSTMENT_IN',
      note: reason,
      actorUserId: params.actorUserId,
    });

    let journalEntryId: string | null = null;
    if (res.totalCostPaise > 0n) {
      const je = await postBalancedJournal(db, {
        shopId: params.shopId,
        entryDate: new Date(),
        sourceType: 'ADJUSTMENT',
        sourceId: res.movement.id,
        description: `Stock adjustment IN: ${reason}`,
        createdByUserId: params.actorUserId,
        lines: [
          {
            accountId: inventoryAcc.id,
            debitPaise: res.totalCostPaise,
            creditPaise: 0n,
            narration: 'Inventory increase',
          },
          {
            accountId: adjAcc.id,
            debitPaise: 0n,
            creditPaise: res.totalCostPaise,
            narration: reason,
          },
        ],
      });
      journalEntryId = je.id;
      await db.stockMovement.update({
        where: { id: res.movement.id },
        data: { journalEntryId },
      });
    }

    await recordAuditLog(
      {
        shopId: params.shopId,
        actorUserId: params.actorUserId,
        action: 'STOCK_ADJUSTED_IN',
        entityType: 'StockMovement',
        entityId: res.movement.id,
        details: {
          productId: params.productId,
          qtyMilli: params.qtyMilli.toString(),
          totalCostPaise: res.totalCostPaise.toString(),
          reason,
          journalEntryId,
        },
      },
      db
    );

    return { ...res, journalEntryId };
  }

  const res = await recordStockOut(db, {
    shopId: params.shopId,
    productId: params.productId,
    qtyMilli: params.qtyMilli,
    sourceType: 'ADJUSTMENT_OUT',
    note: reason,
    actorUserId: params.actorUserId,
  });

  let journalEntryId: string | null = null;
  if (res.totalCostPaise > 0n) {
    const je = await postBalancedJournal(db, {
      shopId: params.shopId,
      entryDate: new Date(),
      sourceType: 'ADJUSTMENT',
      sourceId: res.movement.id,
      description: `Stock adjustment OUT: ${reason}`,
      createdByUserId: params.actorUserId,
      lines: [
        {
          accountId: adjAcc.id,
          debitPaise: res.totalCostPaise,
          creditPaise: 0n,
          narration: reason,
        },
        {
          accountId: inventoryAcc.id,
          debitPaise: 0n,
          creditPaise: res.totalCostPaise,
          narration: 'Inventory shrinkage/adjustment',
        },
      ],
    });
    journalEntryId = je.id;
    await db.stockMovement.update({
      where: { id: res.movement.id },
      data: { journalEntryId },
    });
  }

  await recordAuditLog(
    {
      shopId: params.shopId,
      actorUserId: params.actorUserId,
      action: 'STOCK_ADJUSTED_OUT',
      entityType: 'StockMovement',
      entityId: res.movement.id,
      details: {
        productId: params.productId,
        qtyMilli: params.qtyMilli.toString(),
        totalCostPaise: res.totalCostPaise.toString(),
        reason,
        journalEntryId,
      },
    },
    db
  );

  return { ...res, journalEntryId };
}
