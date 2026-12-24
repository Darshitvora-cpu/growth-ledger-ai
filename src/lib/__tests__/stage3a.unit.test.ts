import { describe, expect, it } from 'vitest';
import {
  allocateProportionally,
  PurchaseError,
  resolvePurchasePaymentSplit,
} from '@/lib/services/purchases';
import { createPurchaseReturnSchema, createPurchaseSchema } from '@/lib/validation';

describe('Milestone 3A Unit Tests — Landed Cost Allocation, Payment Splits & Validation', () => {
  it('allocates additional landed costs proportionally with exact paise conservation', () => {
    const shares = allocateProportionally(100n, [100n, 100n, 100n]);
    expect(shares).toEqual([33n, 33n, 34n]);
    expect(shares.reduce((a, b) => a + b, 0n)).toBe(100n);

    expect(allocateProportionally(0n, [500n, 500n])).toEqual([0n, 0n]);
    expect(allocateProportionally(250n, [1000n, 0n])).toEqual([250n, 0n]);
  });

  it('resolves CASH, BANK, CREDIT, and PARTIAL splits and rejects overpayment', () => {
    expect(
      resolvePurchasePaymentSplit({ paymentMethod: 'CASH', grandTotalPaise: 50000n })
    ).toEqual({ cashPaidPaise: 50000n, bankPaidPaise: 0n, payableDuePaise: 0n });

    expect(
      resolvePurchasePaymentSplit({ paymentMethod: 'BANK', grandTotalPaise: 50000n })
    ).toEqual({ cashPaidPaise: 0n, bankPaidPaise: 50000n, payableDuePaise: 0n });

    expect(
      resolvePurchasePaymentSplit({ paymentMethod: 'CREDIT', grandTotalPaise: 50000n })
    ).toEqual({ cashPaidPaise: 0n, bankPaidPaise: 0n, payableDuePaise: 50000n });

    expect(
      resolvePurchasePaymentSplit({
        paymentMethod: 'PARTIAL',
        grandTotalPaise: 50000n,
        cashPaidInput: '100',
        bankPaidInput: '150.50',
      })
    ).toEqual({ cashPaidPaise: 10000n, bankPaidPaise: 15050n, payableDuePaise: 24950n });

    expect(() =>
      resolvePurchasePaymentSplit({
        paymentMethod: 'PARTIAL',
        grandTotalPaise: 10000n,
        cashPaidInput: '60',
        bankPaidInput: '50',
      })
    ).toThrow(PurchaseError);
  });

  it('validates purchase and return schemas strictly', () => {
    expect(
      createPurchaseSchema.safeParse({
        supplierInvoiceNo: 'INV-001',
        items: [{ productId: 'p1', quantity: '2.5', unitCostExGst: '120.50' }],
      }).success
    ).toBe(true);

    expect(
      createPurchaseSchema.safeParse({
        supplierInvoiceNo: '',
        items: [{ productId: 'p1', quantity: '1', unitCostExGst: '100' }],
      }).success
    ).toBe(false);

    expect(
      createPurchaseSchema.safeParse({
        supplierInvoiceNo: 'INV-002',
        items: [{ productId: 'p1', quantity: '0', unitCostExGst: '100' }],
      }).success
    ).toBe(false);

    expect(
      createPurchaseReturnSchema.safeParse({
        reason: 'Damaged box',
        items: [{ purchaseBillItemId: 'bi1', quantity: '1.25' }],
      }).success
    ).toBe(true);

    expect(
      createPurchaseReturnSchema.safeParse({
        reason: 'x',
        items: [{ purchaseBillItemId: 'bi1', quantity: '1' }],
      }).success
    ).toBe(false);
  });
});
