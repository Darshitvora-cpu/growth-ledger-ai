import { describe, expect, it } from 'vitest';
import {
  formatINR,
  formatQty,
  getStockAlertStatus,
  qtyToMilli,
  rupeesToPaise,
} from '@/lib/format';
import { hasPermission } from '@/lib/permissions';
import { createProductCategorySchema, createProductSchema } from '@/lib/validation';

describe('Milestone 2A Unit Tests — Formatting, Validation & Permissions', () => {
  it('converts rupee strings cleanly to paise BigInt and formats INR', () => {
    expect(rupeesToPaise('14.50')).toBe(1450n);
    expect(rupeesToPaise('₹1,250.5')).toBe(125050n);
    expect(rupeesToPaise(100)).toBe(10000n);
    expect(formatINR(125050n)).toBe('₹1,250.50');
    expect(() => rupeesToPaise('-10')).toThrow();
  });

  it('converts quantities cleanly to milli-units and formats stock alerts', () => {
    expect(qtyToMilli('2.5')).toBe(2500n);
    expect(qtyToMilli(10)).toBe(10000n);
    expect(formatQty(2500n, 'kg')).toBe('2.5 kg');
    expect(getStockAlertStatus(0n, 5000n)).toBe('OUT_OF_STOCK');
    expect(getStockAlertStatus(5000n, 5000n)).toBe('LOW_STOCK');
    expect(getStockAlertStatus(6000n, 5000n)).toBe('IN_STOCK');
  });

  it('validates GST slabs, HSN codes, selling price, and categories', () => {
    const valid = createProductSchema.safeParse({
      name: 'Tata Salt 1kg',
      categoryName: 'Grocery & Staples',
      unit: 'pkt',
      purchasePrice: '21.50',
      sellingPrice: '28',
      gstRatePercent: 0,
      hsnCode: '2501',
      taxInclusive: true,
      openingStock: '25',
      minStock: '5',
    });
    expect(valid.success).toBe(true);

    const badGst = createProductSchema.safeParse({
      name: 'Invalid GST Item',
      sellingPrice: '10',
      gstRatePercent: 14,
    });
    expect(badGst.success).toBe(false);

    const zeroPrice = createProductSchema.safeParse({
      name: 'Free Item',
      sellingPrice: '0',
      gstRatePercent: 5,
    });
    expect(zeroPrice.success).toBe(false);

    expect(createProductCategorySchema.safeParse({ name: 'Pooja Items' }).success).toBe(true);
    expect(createProductCategorySchema.safeParse({ name: 'A' }).success).toBe(false);
  });

  it('enforces role boundaries for product costs and management', () => {
    expect(hasPermission('CASHIER', 'PRODUCT_READ')).toBe(true);
    expect(hasPermission('CASHIER', 'PRODUCT_COST_READ')).toBe(false);
    expect(hasPermission('CASHIER', 'PRODUCT_MANAGE')).toBe(false);

    expect(hasPermission('INVENTORY_STAFF', 'PRODUCT_MANAGE')).toBe(true);
    expect(hasPermission('INVENTORY_STAFF', 'PRODUCT_COST_READ')).toBe(true);

    expect(hasPermission('ACCOUNTANT', 'PRODUCT_COST_READ')).toBe(true);
    expect(hasPermission('ACCOUNTANT', 'PRODUCT_MANAGE')).toBe(false);
  });
});
