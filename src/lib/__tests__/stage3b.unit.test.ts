import { describe, expect, it } from 'vitest';
import { resolveSalePaymentSplit, SalesError } from '@/lib/services/sales';
import { createSaleSchema, createSalesReturnSchema } from '@/lib/validation';

describe('Milestone 3B Unit Tests — Sale Payment Splits & Validation', () => {
  it('resolves CASH, UPI, CARD, CREDIT, SPLIT, and PARTIAL payment splits safely', () => {
    expect(
      resolveSalePaymentSplit({ paymentMethod: 'CASH', grandTotalPaise: 50000n })
    ).toEqual({ cashPaidPaise: 50000n, bankPaidPaise: 0n, creditDuePaise: 0n });

    expect(
      resolveSalePaymentSplit({ paymentMethod: 'UPI', grandTotalPaise: 50000n })
    ).toEqual({ cashPaidPaise: 0n, bankPaidPaise: 50000n, creditDuePaise: 0n });

    expect(
      resolveSalePaymentSplit({
        paymentMethod: 'CREDIT',
        grandTotalPaise: 50000n,
        customerId: 'c1',
      })
    ).toEqual({ cashPaidPaise: 0n, bankPaidPaise: 0n, creditDuePaise: 50000n });

    // Credit without customer blocked
    expect(() =>
      resolveSalePaymentSplit({ paymentMethod: 'CREDIT', grandTotalPaise: 50000n })
    ).toThrow(SalesError);

    expect(
      resolveSalePaymentSplit({
        paymentMethod: 'SPLIT',
        grandTotalPaise: 50000n,
        cashPaidInput: '200',
        bankPaidInput: '300',
      })
    ).toEqual({ cashPaidPaise: 20000n, bankPaidPaise: 30000n, creditDuePaise: 0n });

    // Mismatched split blocked
    expect(() =>
      resolveSalePaymentSplit({
        paymentMethod: 'SPLIT',
        grandTotalPaise: 50000n,
        cashPaidInput: '200',
        bankPaidInput: '200',
      })
    ).toThrow(SalesError);

    expect(
      resolveSalePaymentSplit({
        paymentMethod: 'PARTIAL',
        grandTotalPaise: 50000n,
        customerId: 'c1',
        cashPaidInput: '150.50',
        bankPaidInput: '49.50',
      })
    ).toEqual({ cashPaidPaise: 15050n, bankPaidPaise: 4950n, creditDuePaise: 30000n });

    // Partial without customer or paying full amount blocked
    expect(() =>
      resolveSalePaymentSplit({
        paymentMethod: 'PARTIAL',
        grandTotalPaise: 50000n,
        cashPaidInput: '100',
      })
    ).toThrow(SalesError);
    expect(() =>
      resolveSalePaymentSplit({
        paymentMethod: 'PARTIAL',
        grandTotalPaise: 50000n,
        customerId: 'c1',
        cashPaidInput: '500',
      })
    ).toThrow(SalesError);
  });

  it('validates sales and sales return schemas strictly', () => {
    expect(
      createSaleSchema.safeParse({
        items: [{ productId: 'p1', quantity: '1.5', discountAmount: '5.00' }],
      }).success
    ).toBe(true);

    expect(
      createSaleSchema.safeParse({
        items: [{ productId: 'p1', quantity: '0' }],
      }).success
    ).toBe(false);

    expect(
      createSalesReturnSchema.safeParse({
        reason: 'Broken seal',
        items: [{ salesInvoiceItemId: 'i1', quantity: '1' }],
      }).success
    ).toBe(true);

    expect(
      createSalesReturnSchema.safeParse({
        reason: 'No',
        items: [{ salesInvoiceItemId: 'i1', quantity: '1' }],
      }).success
    ).toBe(false);
  });
});
